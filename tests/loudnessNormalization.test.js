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
 *   2. The delivery pass leaves headroom below the published QC limit, and it
 *      is a two-pass linear pass driven by real measurements, so an AAC encode
 *      cannot push the deliverable back over the contract.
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
  buildMeasuredNormalizationFilter,
  integratedLoudnessMissed,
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

test("the applying pass is two-pass, linear and driven by the real measurement", () => {
  const filter = buildMeasuredNormalizationFilter({ measured: measuredInput });
  assert.match(filter, /^loudnorm=/);
  assert.match(filter, new RegExp(`TP=${DELIVERY_TRUE_PEAK_HEADROOM_DBTP}`));
  assert.match(filter, /I=-14/);
  assert.match(filter, /measured_I=-18\.62/);
  assert.match(filter, /measured_TP=0\.14/);
  assert.match(filter, /measured_LRA=1/);
  assert.match(filter, /measured_thresh=-29\.11/);
  assert.match(filter, /linear=true/);
});

test("the applying pass refuses an incomplete measurement instead of guessing", () => {
  assert.throws(
    () => buildMeasuredNormalizationFilter({ measured: { integratedLufs: -18.62 } }),
    (error) => error.code === "LOUDNESS_MEASUREMENT_INVALID",
  );
  assert.throws(
    () => buildMeasuredNormalizationFilter({}),
    (error) => error.code === "LOUDNESS_MEASUREMENT_REQUIRED",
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
