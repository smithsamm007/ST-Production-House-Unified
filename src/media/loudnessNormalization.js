/**
 * Loudness delivery helpers for real rendered audio (Issue #264 follow-up).
 *
 * WHY THIS EXISTS (measured, not theoretical):
 *   Run 43301281602 rendered a real 1800 s episode and the completeness gate
 *   rejected it with `QC_AUDIO_CLIPPING_DETECTED`:
 *
 *     integratedLufs -15.47, truePeakDbtp 0.14, clippingCount 1
 *
 *   The delivered MP4 audio was normalized speech re-encoded to AAC 128k. Two
 *   separate defects produced that measurement:
 *
 *   1. The pass was SINGLE-PASS `loudnorm` (dynamic mode). Single-pass dynamic
 *      normalization misses its own targets — the file landed at -15.47 LUFS
 *      against a -14.0 target — and it only bounds the peak of the signal it
 *      processed, not of the lossy re-encode that follows.
 *   2. The delivery peak target was the same value as the QC limit (-1.0 dBTP),
 *      leaving ZERO headroom for AAC intersample overshoot, so the encoded
 *      file measured +0.14 dBTP.
 *
 *   The fix is a two-pass LINEAR pass that measures first, and a delivery peak
 *   target with real headroom below the published QC contract. The QC contract
 *   itself is NOT relaxed: `QC_MAX_TRUE_PEAK_DBTP` stays at -1.0 dBTP and the
 *   gate keeps rejecting anything above it.
 *
 * NOTE on `loudnorm`'s JSON: `input_i` / `input_tp` describe the FILE being
 * measured, while `output_i` / `output_tp` describe loudnorm's own internal
 * normalization to its default -24 LUFS target. Only the `input_*` values are
 * a property of the delivered file, which is why a delivered file measuring
 * `input_tp = 0.14` alongside `output_tp = -8.39` is genuinely clipped.
 *
 * THIRD DEFECT (measured, runs 44066920506 / 44068972407 / 44070882783):
 * console output from those runs shows the corrective stage lowering the
 * `loudnorm` ceiling round after round while the delivered integrated loudness
 * fell with it — -15.91, then -20.30, -20.63, -21.03 LUFS against a -14.0
 * target — until the run failed with `REHEARSAL_DELIVERY_PEAK_UNREACHABLE`.
 *
 *   `loudnorm`'s target gain and its true-peak ceiling are one control: a
 *   linear pass that cannot reach the loudness target inside the ceiling falls
 *   back to dynamic mode and lands wherever the limiting leaves it. Lowering
 *   the ceiling to fix an AAC peak overshoot therefore also lowered loudness,
 *   and no later round could recover it.
 *
 *   The delivery chain is now two independent controls, in order:
 *     1. one measured gain step to the loudness target
 *        (`volume=<target - measured>dB`), then
 *     2. an oversampled true-peak limiter that shaves only the peaks that gain
 *        exposed (`alimiter`, 4x oversampled, back to 48 kHz).
 *   Limiting a few dB of peaks leaves integrated loudness essentially
 *   unchanged, so the stepped ceiling now moves the peak down while loudness
 *   stays on target. The QC contract is still not relaxed.
 */

import { QC_LOUDNESS_TOLERANCE_LUFS } from "./episodeCompleteness.js";

/**
 * The ±LU window the completeness gate enforces around the delivery target,
 * re-exported FROM the gate so this module can never drift from the contract it
 * is measured against. It is not a second, looser bound.
 */
export { QC_LOUDNESS_TOLERANCE_LUFS };

export const DELIVERY_TARGET_LUFS = -14.0;

/**
 * The published QC contract: a delivered file must not exceed this true peak.
 * This is the value the completeness gate enforces and it must not be relaxed
 * to make a render pass.
 */
export const QC_MAX_TRUE_PEAK_DBTP = -1.0;

/**
 * The peak the delivery pass aims for, leaving headroom for lossy (AAC) encode
 * overshoot so the encoded deliverable stays inside the QC contract.
 */
export const DELIVERY_TRUE_PEAK_HEADROOM_DBTP = -2.5;

/**
 * Bounded post-encode corrective pass cap and minimum clamped headroom ceiling.
 * Prevents unbounded remux loops while compensating for rare AAC transient
 * overshoot beyond DELIVERY_TRUE_PEAK_HEADROOM_DBTP.
 */
export const MAX_CORRECTIVE_NORMALIZATION_ATTEMPTS = 3;
export const MIN_CORRECTIVE_HEADROOM_DBTP = -5.5;
export const CORRECTIVE_HEADROOM_STEP_DB = 1.0;

/**
 * The true-peak limiter runs 4x oversampled so it bounds inter-sample peaks,
 * and returns to the delivery sample rate. Both are honest measurement
 * parameters, not tuning knobs: the limiter's ceiling is the delivery headroom
 * target and nothing about the QC contract depends on the oversample rate.
 */
export const DELIVERY_LIMITER_OVERSAMPLE_HZ = 192000;
export const DELIVERY_SAMPLE_RATE_HZ = 48000;
export const DELIVERY_LIMITER_ATTACK_MS = 5;
export const DELIVERY_LIMITER_RELEASE_MS = 50;

function loudnessError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function requireFinite(value, field) {
  if (!Number.isFinite(value)) {
    throw loudnessError(
      "LOUDNESS_MEASUREMENT_INVALID",
      `loudnorm measurement field ${field} is not finite`,
    );
  }
  return value;
}

/**
 * The gain step to the delivery loudness target, from the file's own measured
 * integrated loudness. Rounded to 0.01 dB so the filter string is stable and
 * the same measurement always produces the same command.
 */
export function planDeliveryGainDb({
  targetLufs = DELIVERY_TARGET_LUFS,
  measured,
} = {}) {
  if (!measured || typeof measured !== "object") {
    throw loudnessError("LOUDNESS_MEASUREMENT_REQUIRED", "a measured loudness object is required to plan the delivery gain");
  }
  if (!Number.isFinite(targetLufs)) {
    throw loudnessError("LOUDNESS_TARGET_INVALID", "the loudness target must be finite");
  }
  const integratedLufs = requireFinite(measured.integratedLufs, "integratedLufs");
  return Number((targetLufs - integratedLufs).toFixed(2));
}

/**
 * Build the delivery chain: a measured gain step to the loudness target followed
 * by an oversampled true-peak limiter at the headroom ceiling.
 *
 * WHY NOT `loudnorm` WITH `linear=true` AND `TP=<ceiling>`: loudnorm has a
 * single control for gain and peak. When the linear gain needed to reach the
 * loudness target would exceed the ceiling it falls back to dynamic mode and the
 * delivered loudness drops to wherever limiting leaves it. Stepping the ceiling
 * down to fix an AAC overshoot then dragged loudness down with it (runs
 * 44066920506 / 44068972407 / 44070882783). Gain and peak are separate
 * controls here, so the ceiling can move without moving integrated loudness.
 */
export function buildDeliveryGainLimiterFilter({
  targetLufs = DELIVERY_TARGET_LUFS,
  maxTruePeak = DELIVERY_TRUE_PEAK_HEADROOM_DBTP,
  sampleRate = DELIVERY_SAMPLE_RATE_HZ,
  measured,
} = {}) {
  if (!Number.isFinite(maxTruePeak)) {
    throw loudnessError("LOUDNESS_TARGET_INVALID", "the true-peak ceiling must be finite");
  }
  if (!Number.isFinite(sampleRate) || sampleRate <= 0) {
    throw loudnessError("LOUDNESS_TARGET_INVALID", "the delivery sample rate must be a positive number");
  }
  const gainDb = planDeliveryGainDb({ targetLufs, measured });
  return [
    `volume=${gainDb}dB`,
    `aresample=${DELIVERY_LIMITER_OVERSAMPLE_HZ}`,
    `alimiter=limit=${maxTruePeak}dB:level=0:attack=${DELIVERY_LIMITER_ATTACK_MS}:release=${DELIVERY_LIMITER_RELEASE_MS}`,
    `aresample=${sampleRate}`,
  ].join(",");
}

/**
 * Whether a delivered (already encoded) file still breaches the QC true-peak
 * contract and therefore needs corrective re-normalization.
 */
export function requiresCorrectiveNormalization(
  loudness,
  maxTruePeakDbtp = QC_MAX_TRUE_PEAK_DBTP,
) {
  if (!loudness || typeof loudness !== "object") {
    throw loudnessError("LOUDNESS_MEASUREMENT_REQUIRED", "a measured loudness object is required");
  }
  const truePeakDbtp = requireFinite(loudness.truePeakDbtp, "truePeakDbtp");
  return truePeakDbtp > maxTruePeakDbtp;
}

/**
 * Whether the delivered file's integrated loudness missed the delivery target
 * by more than the QC gate's own tolerance (±2.0 LU).
 *
 * WHY: cloud run `44066920506` delivered a peak-compliant file at −21.06 LUFS
 * (target −14.0). Nothing in the corrective stage objected — the peak predicate
 * was satisfied — so the run reported a generic `QC_LOUDNESS_OUT_OF_RANGE` from
 * the completeness gate long after the only stage able to correct it had
 * finished. This predicate lets that stage fail closed with a specific code.
 * It does NOT relax the gate: the tolerance is imported from the gate itself.
 */
export function integratedLoudnessMissed(
  loudness,
  targetLufs = DELIVERY_TARGET_LUFS,
  toleranceLufs = QC_LOUDNESS_TOLERANCE_LUFS,
) {
  if (!loudness || typeof loudness !== "object") {
    throw loudnessError("LOUDNESS_MEASUREMENT_REQUIRED", "a measured loudness object is required");
  }
  if (!Number.isFinite(targetLufs) || !Number.isFinite(toleranceLufs) || toleranceLufs < 0) {
    throw loudnessError(
      "LOUDNESS_TARGET_INVALID",
      "target loudness must be finite and the tolerance finite and non-negative",
    );
  }
  const integratedLufs = requireFinite(loudness.integratedLufs, "integratedLufs");
  return Math.abs(integratedLufs - targetLufs) > toleranceLufs;
}

/**
 * Compute the bounded true-peak target for corrective attempt `attempt` (1-based).
 * Attempt 1 uses `baseHeadroomDbtp` (-2.5 dBTP); subsequent attempts step down
 * by 1.0 dB (clamped to MIN_CORRECTIVE_HEADROOM_DBTP) if AAC encoding still
 * overshoots the QC contract.
 */
export function planCorrectiveHeadroomTarget({
  attempt = 1,
  baseHeadroomDbtp = DELIVERY_TRUE_PEAK_HEADROOM_DBTP,
} = {}) {
  if (!Number.isInteger(attempt) || attempt < 1 || attempt > MAX_CORRECTIVE_NORMALIZATION_ATTEMPTS) {
    throw loudnessError(
      "LOUDNESS_TARGET_INVALID",
      `corrective attempt must be an integer between 1 and ${MAX_CORRECTIVE_NORMALIZATION_ATTEMPTS}`,
    );
  }
  if (!Number.isFinite(baseHeadroomDbtp)) {
    throw loudnessError("LOUDNESS_TARGET_INVALID", "base headroom target must be finite");
  }
  const stepped = baseHeadroomDbtp - (attempt - 1) * CORRECTIVE_HEADROOM_STEP_DB;
  return Math.max(MIN_CORRECTIVE_HEADROOM_DBTP, Number(stepped.toFixed(2)));
}

/**
 * Finalize a rendered media file by enforcing post-encode AAC true-peak
 * compliance BEFORE capturing the authoritative final inspection and SHA-256.
 *
 * Guarantees the same final-file identity flows through corrective operations,
 * FFprobe re-inspection, audio/video QC, and evidence manifest generation:
 * any corrective remux invalidates prior inspection state and forces a fresh
 * FFprobe + loudness + hash measurement on the remuxed file. Fails closed with
 * `REHEARSAL_CORRECTIVE_LIMIT_EXCEEDED` if the file still exceeds the QC
 * true-peak contract after `maxAttempts` bounded passes, and with
 * `REHEARSAL_CORRECTIVE_LOUDNESS_MISSED` when the delivered file's integrated
 * loudness sits outside the gate's own ±2.0 LU window around `targetLufs`.
 *
 * A delivered file is corrected when EITHER predicate fails: with gain and peak
 * as separate controls, a peak-compliant file that landed at -21 LUFS is
 * fixable by the same pass (raise the measured gain, limit the peaks) instead of
 * being reported as unreachable.
 */
export function verifyAndCorrectDeliveredAudio({
  filePath,
  targetLufs = DELIVERY_TARGET_LUFS,
  maxTruePeakDbtp = QC_MAX_TRUE_PEAK_DBTP,
  baseHeadroomDbtp = DELIVERY_TRUE_PEAK_HEADROOM_DBTP,
  maxAttempts = MAX_CORRECTIVE_NORMALIZATION_ATTEMPTS,
  probeFile,
  measureLoudness,
  applyCorrection,
  hashFile = null,
  onCorrectionAttempt = null,
} = {}) {
  if (typeof probeFile !== "function" || typeof measureLoudness !== "function") {
    throw loudnessError("LOUDNESS_MEASUREMENT_REQUIRED", "probeFile and measureLoudness functions are required");
  }
  if (!Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > MAX_CORRECTIVE_NORMALIZATION_ATTEMPTS) {
    throw loudnessError(
      "LOUDNESS_TARGET_INVALID",
      `maxAttempts must be between 1 and ${MAX_CORRECTIVE_NORMALIZATION_ATTEMPTS}`,
    );
  }

  let inspection = probeFile(filePath);
  let loudness = measureLoudness(filePath);
  let outputSha256 = typeof hashFile === "function" ? hashFile(filePath) : (inspection?.contentSha256 ?? null);
  const correctivePasses = [];

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const peakBreached = requiresCorrectiveNormalization(loudness, maxTruePeakDbtp);
    const loudnessMissed = integratedLoudnessMissed(loudness, targetLufs);
    if (!peakBreached && !loudnessMissed) {
      break;
    }
    if (typeof applyCorrection !== "function") {
      if (peakBreached) {
        throw loudnessError(
          "REHEARSAL_CORRECTIVE_LIMIT_EXCEEDED",
          `Delivered file ${filePath} measured ${loudness.truePeakDbtp} dBTP > ${maxTruePeakDbtp} dBTP and no corrective handler is configured`,
        );
      }
      throw loudnessError(
        "REHEARSAL_CORRECTIVE_LOUDNESS_MISSED",
        `Delivered file ${filePath} measured ${loudness.integratedLufs} LUFS against a ${targetLufs} LUFS target (allowed ±${QC_LOUDNESS_TOLERANCE_LUFS} LU) and no corrective handler is configured`,
      );
    }
    const headroomDbtp = planCorrectiveHeadroomTarget({ attempt, baseHeadroomDbtp });
    if (typeof onCorrectionAttempt === "function") {
      onCorrectionAttempt({
        attempt,
        maxAttempts,
        reason: peakBreached && loudnessMissed ? "peak_and_loudness" : peakBreached ? "peak" : "loudness",
        measuredTruePeakDbtp: loudness.truePeakDbtp,
        measuredIntegratedLufs: loudness.integratedLufs,
        qcMaxTruePeakDbtp: maxTruePeakDbtp,
        deliveryTargetDbtp: headroomDbtp,
      });
    }
    const passInfo = applyCorrection({
      videoPath: filePath,
      targetLufs,
      maxTruePeak: headroomDbtp,
      attempt,
      previousLoudness: loudness,
    });
    // Mandatory post-remux re-probe of the exact delivered file identity.
    inspection = probeFile(filePath);
    loudness = measureLoudness(filePath);
    outputSha256 = typeof hashFile === "function" ? hashFile(filePath) : (inspection?.contentSha256 ?? null);
    correctivePasses.push({
      attempt,
      headroomDbtp,
      postRemuxTruePeakDbtp: loudness.truePeakDbtp,
      postRemuxIntegratedLufs: loudness.integratedLufs,
      outputSha256,
      passInfo: passInfo ?? null,
    });
  }

  if (requiresCorrectiveNormalization(loudness, maxTruePeakDbtp)) {
    throw loudnessError(
      "REHEARSAL_CORRECTIVE_LIMIT_EXCEEDED",
      `Delivered file ${filePath} still exceeds QC true peak (${loudness.truePeakDbtp} dBTP > ${maxTruePeakDbtp} dBTP) after ${correctivePasses.length} bounded corrective passes`,
    );
  }

  // Delivered loudness is judged with the SAME tolerance the completeness gate
  // applies: a peak-compliant but mis-normalized file fails here, with the
  // measured LUFS, instead of surfacing later as a generic gate rejection.
  if (integratedLoudnessMissed(loudness, targetLufs)) {
    throw loudnessError(
      "REHEARSAL_CORRECTIVE_LOUDNESS_MISSED",
      `Delivered file ${filePath} measured ${loudness.integratedLufs} LUFS against a ${targetLufs} LUFS target (allowed ±${QC_LOUDNESS_TOLERANCE_LUFS} LU)${correctivePasses.length > 0 ? ` after ${correctivePasses.length} bounded corrective passes` : ""}`,
    );
  }

  return Object.freeze({
    filePath,
    inspection,
    loudness,
    outputSha256,
    correctivePassApplied: correctivePasses.length > 0,
    correctivePasses: Object.freeze(correctivePasses),
  });
}

/**
 * The loudness object the completeness gate is allowed to see: the measurement
 * of the DELIVERED file. The intermediate measurements (raw synthesis and the
 * normalized WAV) are evidence, never gate input — a gate fed either of those
 * would report a pass for bytes that were never delivered.
 */
export function selectGateLoudness({ assembled, rawSpeech, normalizedSpeech } = {}) {
  void rawSpeech;
  void normalizedSpeech;
  if (
    !assembled ||
    typeof assembled !== "object" ||
    !Number.isFinite(assembled.integratedLufs) ||
    !Number.isFinite(assembled.truePeakDbtp)
  ) {
    throw loudnessError(
      "REHEARSAL_DELIVERED_LOUDNESS_REQUIRED",
      "the completeness gate must receive the measurement of the delivered file, not a pre-normalization measurement",
    );
  }
  return assembled;
}
