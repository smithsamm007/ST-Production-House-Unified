/**
 * Focused regression test for the rehearsed-delivery loudness contract
 * (Issue #264 follow-up, failure observed in run 43301281602).
 *
 * It pins the two facts that failure exposed:
 *
 *   1. The completeness gate is fed the measurement of the DELIVERED file.
 *      The real run reported true peak +0.14 dBTP on `episode.mp4` while the
 *      intermediate normalized WAV was still inside its own target; a gate
 *      fed either the raw synthesis or the normalized WAV would have reported
 *      a pass for bytes that were never delivered.
 *   2. The delivery pass leaves headroom below the published QC limit, and it is
 *      driven by real measurements, so an AAC encode cannot push the deliverable
 *      back over the contract.
 *
 *   3. Loudness and peak are independent controls (a measured gain step, then an
 *      oversampled true-peak limiter). Runs 44066920506 / 44068972407 /
 *      44070882783 show why: stepping the `loudnorm` ceiling down to fix an AAC
 *      overshoot also pulled the delivered loudness from -15.91 to -21.03 LUFS,
 *      and no round could recover it.
 *
 * These are pure-logic assertions (no ffmpeg required); the real-encoder proof
 * is the Rehearsal Evidence workflow re-run that must retain an artifact.
 */

import test from "node:test";
import assert from "node:assert/strict";

import {
  DELIVERY_TARGET_LUFS,
  DELIVERY_TRUE_PEAK_HEADROOM_DBTP,
  QC_LOUDNESS_TOLERANCE_LUFS,
  QC_MAX_TRUE_PEAK_DBTP,
  buildDeliveryGainLimiterFilter,
  integratedLoudnessMissed,
  planDeliveryGainDb,
  requiresCorrectiveNormalization,
  selectGateLoudness,
  verifyAndCorrectDeliveredAudio,
} from "../src/media/loudnessNormalization.js";

const measuredInput = Object.freeze({
  integratedLufs: -18.62,
  truePeakDbtp: 0.14,
  loudnessRangeLu: 1,
  thresholdLufs: -29.11,
});

test("the delivery peak target leaves real headroom below the QC contract", () => {
  assert.equal(QC_MAX_TRUE_PEAK_DBTP, -1.0);
  assert.ok(
    DELIVERY_TRUE_PEAK_HEADROOM_DBTP < QC_MAX_TRUE_PEAK_DBTP,
    `delivery target ${DELIVERY_TRUE_PEAK_HEADROOM_DBTP} dBTP must sit below the QC limit ${QC_MAX_TRUE_PEAK_DBTP} dBTP`,
  );
  assert.equal(DELIVERY_TARGET_LUFS, -14.0);
});

test("the delivery chain is a measured gain step followed by an independent true-peak limiter", () => {
  const filter = buildDeliveryGainLimiterFilter({ measured: measuredInput });
  // -14.0 - (-18.62) = 4.62 dB of measured gain, then peak-only limiting.
  assert.match(filter, /^volume=4\.62dB,/);
  assert.match(filter, /aresample=192000/);
  assert.match(
    filter,
    new RegExp(`alimiter=limit=${DELIVERY_TRUE_PEAK_HEADROOM_DBTP}dB:level=0`),
  );
  assert.match(filter, /aresample=48000$/);
  assert.doesNotMatch(
    filter,
    /loudnorm/,
    "loudnorm couples its gain and its peak ceiling, which is what dragged delivered loudness down",
  );
});

test("the planned gain is the measured loudness error and the ceiling cannot move it", () => {
  assert.equal(planDeliveryGainDb({ measured: measuredInput }), 4.62);
  // The exact delivered measurement of run 44066920506.
  assert.equal(planDeliveryGainDb({ measured: { integratedLufs: -21.03 } }), 7.03);
  assert.equal(planDeliveryGainDb({ measured: { integratedLufs: -14 } }), 0);

  const atBase = buildDeliveryGainLimiterFilter({ measured: measuredInput, maxTruePeak: -2.5 });
  const atStep = buildDeliveryGainLimiterFilter({ measured: measuredInput, maxTruePeak: -3.5 });
  assert.match(atBase, /^volume=4\.62dB/);
  assert.match(atStep, /^volume=4\.62dB/, "stepping the peak ceiling must not change the loudness gain");
  assert.match(atStep, /alimiter=limit=-3\.5dB/);
});

test("the delivery chain refuses an incomplete measurement instead of guessing", () => {
  assert.throws(
    () => buildDeliveryGainLimiterFilter({ measured: {} }),
    (error) => error.code === "LOUDNESS_MEASUREMENT_INVALID",
  );
  assert.throws(
    () => buildDeliveryGainLimiterFilter({}),
    (error) => error.code === "LOUDNESS_MEASUREMENT_REQUIRED",
  );
  assert.throws(
    () => buildDeliveryGainLimiterFilter({ measured: measuredInput, maxTruePeak: Number.NaN }),
    (error) => error.code === "LOUDNESS_TARGET_INVALID",
  );
});

test("a delivered file above the QC true peak is flagged for correction, one inside it is not", () => {
  // The exact measured values from the failed real run.
  assert.equal(requiresCorrectiveNormalization({ truePeakDbtp: 0.14 }), true);
  assert.equal(requiresCorrectiveNormalization({ truePeakDbtp: -1.0 }), false);
  assert.equal(requiresCorrectiveNormalization({ truePeakDbtp: -2.48 }), false);
  assert.throws(
    () => requiresCorrectiveNormalization({}),
    (error) => error.code === "LOUDNESS_MEASUREMENT_INVALID",
  );
});

test("the corrective loudness predicate uses the gate's own tolerance, not a looser one", () => {
  // The tolerance is the gate's, imported rather than re-declared.
  assert.equal(QC_LOUDNESS_TOLERANCE_LUFS, 2.0);

  // Inside the window passes, including the boundary itself (the gate fails
  // only strictly outside target ± tolerance).
  assert.equal(integratedLoudnessMissed({ integratedLufs: -14.0 }), false);
  assert.equal(integratedLoudnessMissed({ integratedLufs: -15.47 }), false);
  assert.equal(integratedLoudnessMissed({ integratedLufs: -12.0 }), false);
  assert.equal(integratedLoudnessMissed({ integratedLufs: -11.9 }), true);

  // The exact delivered measurement of cloud run 44066920506: peak-compliant
  // at -2.5 dBTP, but 7.06 LU below the -14.0 LUFS target.
  assert.equal(integratedLoudnessMissed({ integratedLufs: -21.06 }), true);

  assert.throws(
    () => integratedLoudnessMissed({}),
    (error) => error.code === "LOUDNESS_MEASUREMENT_INVALID",
  );
  assert.throws(
    () => integratedLoudnessMissed({ integratedLufs: -14 }, -14, -1),
    (error) => error.code === "LOUDNESS_TARGET_INVALID",
  );
});

test("a peak-compliant delivery that missed its loudness target fails closed with the measured LUFS", () => {
  assert.throws(
    () =>
      verifyAndCorrectDeliveredAudio({
        filePath: "/tmp/episode.mp4",
        probeFile: () => ({ success: true }),
        measureLoudness: () => ({ integratedLufs: -21.06, truePeakDbtp: -2.5 }),
        hashFile: () => "f".repeat(64),
      }),
    (error) =>
      error.code === "REHEARSAL_CORRECTIVE_LOUDNESS_MISSED" &&
      error.message.includes("-21.06") &&
      error.message.includes("-14"),
  );
});

test("a peak-compliant delivery that missed the loudness target is corrected, not just reported", () => {
  // The measured state at the start of run 44066920506's failed corrective
  // stage: peak compliant at -2.5 dBTP, 7.03 LU below the delivery target.
  let measured = { integratedLufs: -21.03, truePeakDbtp: -2.5 };
  const reasons = [];
  let corrections = 0;

  const result = verifyAndCorrectDeliveredAudio({
    filePath: "/tmp/episode.mp4",
    probeFile: () => ({ success: true }),
    measureLoudness: () => measured,
    hashFile: () => "c".repeat(64),
    onCorrectionAttempt: (info) => reasons.push(info.reason),
    applyCorrection: () => {
      corrections += 1;
      measured = { integratedLufs: -14.2, truePeakDbtp: -2.6 };
    },
  });

  assert.deepEqual(reasons, ["loudness"]);
  assert.equal(corrections, 1);
  assert.equal(result.correctivePassApplied, true);
  assert.equal(result.loudness.integratedLufs, -14.2);
});

test("a correction that never converges fails closed after the bounded attempts", () => {
  let corrections = 0;
  assert.throws(
    () =>
      verifyAndCorrectDeliveredAudio({
        filePath: "/tmp/episode.mp4",
        probeFile: () => ({ success: true }),
        measureLoudness: () => ({ integratedLufs: -14.1, truePeakDbtp: 0.14 }),
        hashFile: () => "d".repeat(64),
        applyCorrection: () => {
          corrections += 1;
        },
      }),
    (error) => error.code === "REHEARSAL_CORRECTIVE_LIMIT_EXCEEDED",
  );
  assert.equal(corrections, 3, "the corrective loop must stay bounded");
});

test("a delivered file inside the loudness window passes with its own measurement", () => {
  const result = verifyAndCorrectDeliveredAudio({
    filePath: "/tmp/episode.mp4",
    probeFile: () => ({ success: true }),
    measureLoudness: () => ({ integratedLufs: -14.2, truePeakDbtp: -2.48 }),
    hashFile: () => "f".repeat(64),
  });
  assert.equal(result.loudness.integratedLufs, -14.2);
  assert.equal(result.correctivePassApplied, false);
  assert.deepEqual([...result.correctivePasses], []);
  assert.equal(result.outputSha256, "f".repeat(64));
});

test("the completeness gate receives the delivered file measurement, never a pre-normalization one", () => {
  const assembled = { integratedLufs: -15.47, truePeakDbtp: 0.14, clippingCount: 1 };
  const rawSpeech = { integratedLufs: -18.62, truePeakDbtp: 0.14, clippingCount: 1 };
  const normalizedSpeech = { integratedLufs: -14.02, truePeakDbtp: -2.51, clippingCount: 0 };

  const gateLoudness = selectGateLoudness({ assembled, rawSpeech, normalizedSpeech });
  assert.equal(gateLoudness, assembled, "the gate must receive the assembled/delivered measurement object");
  assert.equal(gateLoudness.truePeakDbtp, assembled.truePeakDbtp);
  assert.notEqual(gateLoudness, normalizedSpeech);
  assert.notEqual(gateLoudness, rawSpeech);
});

test("a missing delivered measurement fails closed rather than falling back to a pre-normalization value", () => {
  assert.throws(
    () =>
      selectGateLoudness({
        normalizedSpeech: { integratedLufs: -14.02, truePeakDbtp: -2.51 },
        rawSpeech: { integratedLufs: -18.62, truePeakDbtp: 0.14 },
      }),
    (error) => error.code === "REHEARSAL_DELIVERED_LOUDNESS_REQUIRED",
  );
});
