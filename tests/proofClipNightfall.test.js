/**
 * Nightfall Ward 7 proof clip — plan-structure tests.
 * Offline and deterministic: no ffmpeg, no providers, no network.
 * Asserts the reproducible proof script exists and its plan is a ~2 minute,
 * honestly-labelled, caption-based proof (no voice narration claim).
 */

import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { BRAND, PROOF_PLAN, SCENES, TITLE } from "../scripts/proof_clip_nightfall.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("proof script exists in scripts/", () => {
  assert.equal(existsSync(path.join(repoRoot, "scripts", "proof_clip_nightfall.mjs")), true);
});

test("plan is a ~2 minute 720p proof under the public brand", () => {
  assert.equal(BRAND, "Midnight Horror Studios");
  assert.equal(TITLE, "Nightfall Ward 7");
  assert.equal(PROOF_PLAN.width, 1280);
  assert.equal(PROOF_PLAN.height, 720);
  assert.equal(PROOF_PLAN.sceneCount, SCENES.length);
  assert.equal(PROOF_PLAN.totalSeconds, SCENES.length * PROOF_PLAN.sceneSeconds);
  assert.ok(PROOF_PLAN.totalSeconds >= 110 && PROOF_PLAN.totalSeconds <= 130);
});

test("proof honestly declares no voice narration", () => {
  assert.equal(PROOF_PLAN.voiceNarration, false);
  assert.match(PROOF_PLAN.narrationSubstitute, /captions/);
});

test("every scene has heading, motif and a Hinglish caption", () => {
  for (const scene of SCENES) {
    assert.ok(scene.heading.length > 0);
    assert.ok(scene.motif.length > 0);
    assert.ok(scene.caption.length >= 30);
    assert.match(scene.c0, /^0x[0-9a-f]{6}$/);
    assert.match(scene.c1, /^0x[0-9a-f]{6}$/);
  }
  const allText = SCENES.map((s) => `${s.heading} ${s.motif} ${s.caption}`).join(" ");
  assert.match(allText, /Ward 7/);
  assert.match(allText, /Meera/);
});
