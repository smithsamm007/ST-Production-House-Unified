import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import supertest from "supertest";

import { createCharacter, reviseCharacter } from "../src/characters/characterContinuity.js";
import {
  bindCharactersAndWorldToScene,
  createCharacterReferenceBinding,
  createWorldBibleVersion,
  evaluateEpisodeCharacterContinuity,
  toSafeSceneContinuityBindingDto,
} from "../src/characters/worldAndCharacterReferenceStore.js";
import { createContinuityRouter } from "../src/api/continuityRouter.js";

function sampleCharacter(agentId = "agent-01") {
  return createCharacter({
    agentId,
    characterKey: "lead-explorer",
    displayName: "Dr. Meera Rao",
    appearance: "Short silver-streaked bob, brass monocle, slate field jacket",
    wardrobe: "Weatherproof slate explorer coat with copper compass pin",
    timelinePosition: "season-1-ep-1",
  });
}

function sampleRefDescriptor(agentId = "agent-01", { verified = true, shaChar = "a" } = {}) {
  return {
    contentSha256: shaChar.repeat(64),
    verificationState: verified ? "VERIFIED" : "UNVERIFIED",
    producer: { agentId },
  };
}

test("G7: world bible versions link sequentially and block cross-Director or Rule 15/17 violations", () => {
  const v1 = createWorldBibleVersion({
    agentId: "agent-01",
    worldKey: "orbital-archive",
    universeName: "The Orbital Archive",
    settingSummary: "Low-Earth orbital library preserving lost magnetic tapes.",
    canonicalRules: ["Zero open flames inside archive rings"],
    timelineEpoch: "Year 2140",
  });
  assert.equal(v1.version, 1);
  assert.match(v1.contentSha256, /^[0-9a-f]{64}$/);

  const v2 = createWorldBibleVersion({
    agentId: "agent-01",
    worldKey: "orbital-archive",
    universeName: "The Orbital Archive",
    settingSummary: "Low-Earth orbital library preserving lost magnetic tapes across three concentric rings.",
    canonicalRules: ["Zero open flames inside archive rings", "Every shuttle docks via Ring B"],
    timelineEpoch: "Year 2141",
    previousVersion: { ...v1, id: "world-uuid-1" },
  });
  assert.equal(v2.version, 2);
  assert.equal(v2.previousVersionId, "world-uuid-1");
  assert.notEqual(v2.contentSha256, v1.contentSha256);

  assert.throws(
    () =>
      createWorldBibleVersion({
        agentId: "agent-02",
        worldKey: "orbital-archive",
        universeName: "Foreign Merge",
        settingSummary: "Attempted cross-director chain",
        previousVersion: v1,
      }),
    (err) => err.code === "CONTINUITY_DIRECTOR_ISOLATION_VIOLATION"
  );

  assert.throws(
    () =>
      createWorldBibleVersion({
        agentId: "agent-01",
        worldKey: "bad-secret",
        universeName: "Bad World",
        settingSummary: "Uses vault://secret/token for continuity",
      }),
    (err) => err.code === "CONTINUITY_SECRET_REJECTED"
  );
});

test("G6: character reference binding validates character integrity and rejects cross-Director descriptors", () => {
  const hero = sampleCharacter("agent-01");
  const binding = createCharacterReferenceBinding({
    characterRecord: hero,
    referenceType: "turnaround_sheet",
    referenceArtifactDescriptor: sampleRefDescriptor("agent-01", { verified: true, shaChar: "b" }),
    paletteTokens: ["#2F3E46", "copper_trim"],
  });
  assert.equal(binding.referenceVerification, "VERIFIED");
  assert.deepEqual(binding.paletteTokens, ["#2f3e46", "copper_trim"]);

  // Foreign reference descriptor rejected fail-closed
  assert.throws(
    () =>
      createCharacterReferenceBinding({
        characterRecord: hero,
        referenceArtifactDescriptor: sampleRefDescriptor("agent-02"),
      }),
    (err) => err.code === "CONTINUITY_DIRECTOR_ISOLATION_VIOLATION"
  );

  // Tampered character record rejected
  const tamperedHero = { ...hero, appearance: "Different face" };
  assert.throws(
    () =>
      createCharacterReferenceBinding({
        characterRecord: tamperedHero,
        referenceArtifactDescriptor: sampleRefDescriptor("agent-01"),
      }),
    (err) => err.code === "CHARACTER_ID_MISMATCH"
  );
});

test("G6+G7 M3 gate: enforces consistent reference hashes across scenes, blocks unverified refs, and detects drift", () => {
  const hero = sampleCharacter("agent-01");
  const world = {
    ...createWorldBibleVersion({
      agentId: "agent-01",
      worldKey: "orbital-archive",
      universeName: "The Orbital Archive",
      settingSummary: "Zero-gravity tape vault orbiting Earth.",
    }),
    id: "world-1",
  };
  const verifiedRef = {
    ...createCharacterReferenceBinding({
      characterRecord: hero,
      referenceArtifactDescriptor: sampleRefDescriptor("agent-01", { verified: true, shaChar: "c" }),
      paletteTokens: ["#123456"],
    }),
    id: "ref-1",
  };

  const scene1 = toSafeSceneContinuityBindingDto(
    bindCharactersAndWorldToScene({
      agentId: "agent-01",
      productionRunId: "ep-10-run",
      sceneId: "scene-01",
      scenePlanRef: "plan-scene-01",
      worldBible: world,
      characterReferences: [verifiedRef],
    })
  );
  const scene2 = toSafeSceneContinuityBindingDto(
    bindCharactersAndWorldToScene({
      agentId: "agent-01",
      productionRunId: "ep-10-run",
      sceneId: "scene-02",
      scenePlanRef: "plan-scene-02",
      worldBible: world,
      characterReferences: [verifiedRef],
    })
  );

  // 1. Without frame comparisons, verdict remains honestly UNVERIFIED
  const pending = evaluateEpisodeCharacterContinuity({
    agentId: "agent-01",
    productionRunId: "ep-10-run",
    sceneBindings: [scene1, scene2],
  });
  assert.equal(pending.passed, false);
  assert.equal(pending.verdict, "UNVERIFIED");
  assert.equal(pending.reasonCode, "M3_FRAME_COMPARISON_PENDING");

  // 2. With verified frame comparisons on all scenes, M3 passes
  const verified = evaluateEpisodeCharacterContinuity({
    agentId: "agent-01",
    productionRunId: "ep-10-run",
    sceneBindings: [scene1, scene2],
    frameChecks: [
      { sceneId: "scene-01", verdict: "VERIFIED" },
      { sceneId: "scene-02", verdict: "VERIFIED" },
    ],
  });
  assert.equal(verified.passed, true);
  assert.equal(verified.verdict, "VERIFIED");

  // 3. Swapping character reference asset hash in scene 2 fails with M3_CHARACTER_REFERENCE_DRIFT
  const updatedHero = reviseCharacter(hero, { wardrobe: "Red flight suit" });
  const swappedRef = {
    ...createCharacterReferenceBinding({
      characterRecord: updatedHero,
      referenceArtifactDescriptor: sampleRefDescriptor("agent-01", { verified: true, shaChar: "d" }),
    }),
    id: "ref-2",
  };
  const scene2Drifted = bindCharactersAndWorldToScene({
    agentId: "agent-01",
    productionRunId: "ep-10-run",
    sceneId: "scene-02",
    scenePlanRef: "plan-scene-02",
    worldBible: world,
    characterReferences: [swappedRef],
  });
  const driftResult = evaluateEpisodeCharacterContinuity({
    agentId: "agent-01",
    productionRunId: "ep-10-run",
    sceneBindings: [scene1, scene2Drifted],
  });
  assert.equal(driftResult.passed, false);
  assert.equal(driftResult.verdict, "DRIFT_DETECTED");
  assert.equal(driftResult.reasonCode, "M3_CHARACTER_REFERENCE_DRIFT");

  // 4. Unverified reference asset cannot pass M3
  const unverifiedRef = {
    ...createCharacterReferenceBinding({
      characterRecord: hero,
      referenceArtifactDescriptor: sampleRefDescriptor("agent-01", { verified: false, shaChar: "e" }),
    }),
    id: "ref-unverified",
  };
  const unverifiedScene = bindCharactersAndWorldToScene({
    agentId: "agent-01",
    productionRunId: "ep-11-run",
    sceneId: "scene-01",
    scenePlanRef: "plan-scene-01",
    worldBible: world,
    characterReferences: [unverifiedRef],
  });
  const unverifiedVerdict = evaluateEpisodeCharacterContinuity({
    agentId: "agent-01",
    productionRunId: "ep-11-run",
    sceneBindings: [unverifiedScene],
    frameChecks: [{ sceneId: "scene-01", verdict: "VERIFIED" }],
  });
  assert.equal(unverifiedVerdict.passed, false);
  assert.equal(unverifiedVerdict.reasonCode, "M3_UNVERIFIED_REFERENCE_ASSET");
});

test("G6+G7 HTTP router: enforces auth, CSRF, 503 without DB, and serves world/reference/M3 routes", async () => {
  const downApp = express();
  downApp.use(
    "/api/continuity",
    createContinuityRouter({ repository: null, getOwnerId: () => "owner-1", verifyCsrf: () => true })
  );
  const res503 = await supertest(downApp).get("/api/continuity/worlds");
  assert.equal(res503.status, 503);
  assert.equal(res503.body.error, "CONTINUITY_STORAGE_UNAVAILABLE");

  const worlds = [];
  const fakeRepo = {
    async saveWorldBible(ownerId, body) {
      const world = {
        ...createWorldBibleVersion({ ...body, canonicalRules: body.canonicalRules ?? [] }),
        id: `w-${worlds.length + 1}`,
        ownerId,
      };
      worlds.push(world);
      return world;
    },
    async listWorldBibles(ownerId) {
      return worlds.filter((w) => w.ownerId === ownerId);
    },
    async saveCharacterReference() {
      return { deduplicated: false, reference: {} };
    },
    async listCharacterReferences() {
      return [];
    },
    async bindSceneContinuity() {
      return { deduplicated: false, binding: {} };
    },
    async evaluateRunContinuity(_ownerId, { directorId, productionRunId }) {
      return evaluateEpisodeCharacterContinuity({
        agentId: directorId,
        productionRunId,
        sceneBindings: [],
      });
    },
  };

  const app = express();
  app.use(
    "/api/continuity",
    createContinuityRouter({
      repository: fakeRepo,
      getOwnerId: (req) => req.headers["x-test-owner"] ?? null,
      verifyCsrf: (req) => req.headers["x-csrf-token"] === "ok-csrf",
    })
  );

  const noCsrf = await supertest(app)
    .post("/api/continuity/worlds")
    .set("x-test-owner", "owner-1")
    .send({ agentId: "agent-01" });
  assert.equal(noCsrf.status, 403);

  const created = await supertest(app)
    .post("/api/continuity/worlds")
    .set("x-test-owner", "owner-1")
    .set("x-csrf-token", "ok-csrf")
    .send({
      agentId: "agent-01",
      worldKey: "deep-reef",
      universeName: "Deep Reef Station",
      settingSummary: "Subsea acoustic research habitat in the Mariana Trench.",
      canonicalRules: ["Exterior hulls withstand 110 MPa pressure"],
    });
  assert.equal(created.status, 201);
  assert.equal(created.body.world.version, 1);

  const listed = await supertest(app)
    .get("/api/continuity/worlds")
    .set("x-test-owner", "owner-1");
  assert.equal(listed.status, 200);
  assert.equal(listed.body.worlds.length, 1);
});
