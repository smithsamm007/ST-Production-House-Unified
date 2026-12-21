/**
 * Localization Sibling Packages (G9 / §6.1), Pipeline Continuity & Audio Bridge (G6/G7/G8),
 * and Acceptance & Sustainable Capacity Evaluator (G14/G15) tests.
 */

process.env.STPH_DEMO_STORAGE = "1";
process.env.RATE_LIMIT_PER_MINUTE = "5000";
process.env.AUTH_RATE_LIMIT_PER_MINUTE = "5000";

const test = (await import("node:test")).default;
const assert = (await import("node:assert/strict")).default;
const supertest = (await import("supertest")).default;

const { createCharacter } = await import("../src/characters/characterContinuity.js");
const {
  createCharacterReferenceBinding,
  createWorldBibleVersion,
} = await import("../src/characters/worldAndCharacterReferenceStore.js");
const { declareAudioAsset } = await import("../src/media/audioAssetRegistry.js");
const {
  buildContinuityAnchoredSceneSpec,
  buildLicensedAudioMixTracks,
} = await import("../src/media/pipelineContinuityAndAudioBridge.js");
const { createAssemblyPlan } = await import("../src/media/assemblyPlan.js");
const { evaluateAcceptanceAndCapacity } = await import(
  "../src/analytics/acceptanceEvaluator.js"
);
const { default: app, configureRuntime, finalizeRuntimeStartup } = await import(
  "../src/catalog/server.js"
);

await configureRuntime();
await finalizeRuntimeStartup();

async function loginDemoOwner() {
  const loginRes = await supertest(app)
    .post("/api/auth/login")
    .send({
      email: "owner@stproduction.demo",
      password: process.env.STPH_DEMO_OWNER_PASSWORD || "demo-production-house-2026",
    })
    .expect(200);

  return {
    bearerToken: /session_token=([^;]+)/.exec(loginRes.headers["set-cookie"]?.[0] ?? "")?.[1] ?? "",
    csrfToken: loginRes.body.csrfToken,
  };
}

test("G9 Localization endpoints enforce canonical languages, sibling isolation, and fail-closed verification", async () => {
  const { bearerToken, csrfToken } = await loginDemoOwner();

  // Reject Hinglish / mixed language labels
  const ambig = await supertest(app)
    .post("/api/localization/packages")
    .set("Authorization", `Bearer ${bearerToken}`)
    .set("X-CSRF-Token", csrfToken)
    .send({
      directorId: "agent-01",
      sourceReleaseId: "rel-ep-01",
      sourceLanguage: "en",
      targetLanguage: "Hinglish",
      localizedTitle: "Episode 1 Mix",
    })
    .expect(400);
  assert.equal(ambig.body.error, "LOCALIZATION_LANGUAGE_AMBIGUOUS");

  // Reject targetLanguage === sourceLanguage
  const sameLang = await supertest(app)
    .post("/api/localization/packages")
    .set("Authorization", `Bearer ${bearerToken}`)
    .set("X-CSRF-Token", csrfToken)
    .send({
      directorId: "agent-01",
      sourceReleaseId: "rel-ep-01",
      sourceLanguage: "en",
      targetLanguage: "en",
      localizedTitle: "Duplicate English",
    })
    .expect(400);
  assert.equal(sameLang.body.error, "LOCALIZATION_SAME_LANGUAGE_REJECTED");

  // Reject verified packaging when dubbing/script adaptation are not verified -> 409
  const prereqFail = await supertest(app)
    .post("/api/localization/packages")
    .set("Authorization", `Bearer ${bearerToken}`)
    .set("X-CSRF-Token", csrfToken)
    .send({
      directorId: "agent-01",
      sourceReleaseId: "rel-ep-01",
      sourceLanguage: "en",
      targetLanguage: "hi",
      localizedTitle: "Episode 1 Hindi Dub",
      scriptAdaptationStatus: "verified",
      dubbingStatus: "planned",
      packagingStatus: "verified",
    })
    .expect(409);
  assert.equal(prereqFail.body.error, "LOCALIZATION_PACKAGING_PREREQUISITE_FAILED");

  // Valid sibling package
  const okRes = await supertest(app)
    .post("/api/localization/packages")
    .set("Authorization", `Bearer ${bearerToken}`)
    .set("X-CSRF-Token", csrfToken)
    .send({
      directorId: "agent-01",
      sourceReleaseId: "rel-ep-01",
      sourceLanguage: "en",
      targetLanguage: "hi",
      localizedTitle: "Episode 1 Hindi Edition",
      subtitleFormat: "srt",
      scriptAdaptationStatus: "verified",
      dubbingStatus: "verified",
      packagingStatus: "verified",
    })
    .expect(201);
  assert.equal(okRes.body.package.overwritesSourceArtifact, false);
  assert.equal(okRes.body.package.targetLanguage, "hi");
  assert.match(okRes.body.package.packageSha256, /^[a-f0-9]{64}$/);
});

test("G6/G7/G8 Pipeline Continuity & Audio Bridge feeds verified scene bindings and ducked licensed audio into assemblyPlan", () => {
  const worldBible = createWorldBibleVersion({
    agentId: "agent-01",
    worldKey: "orbital-station",
    universeName: "Aegis Orbital Chronicle",
    settingSummary: "Low-earth research habitat with cobalt-lit corridors.",
    canonicalRules: ["Keep helm stripe amber"],
  });

  const characterRecord = createCharacter({
    agentId: "agent-01",
    characterKey: "lead-pilot",
    displayName: "Pilot Mira",
    appearance: "Short silver hair, amber visor",
    wardrobe: "Cobalt flight jacket",
  });

  const digestA = "a".repeat(64);
  const digestB = "b".repeat(64);
  const refVerified = createCharacterReferenceBinding({
    characterRecord,
    referenceType: "turnaround_sheet",
    referenceArtifactDescriptor: {
      producer: { agentId: "agent-01" },
      contentSha256: digestA,
      verificationState: "VERIFIED",
    },
    paletteTokens: ["#1e3a8a", "#f59e0b"],
  });

  const scene1 = buildContinuityAnchoredSceneSpec({
    agentId: "agent-01",
    productionRunId: "run-ep01",
    sceneId: "sc-01",
    scenePlanRef: "plan-run-ep01-sc-01",
    worldBible,
    characterReferences: [refVerified],
    frameChecks: [{ sceneId: "sc-01", verdict: "VERIFIED" }],
  });
  assert.equal(scene1.m3Evaluation.passed, true);
  assert.equal(scene1.m3Evaluation.verdict, "VERIFIED");

  const refDrifted = createCharacterReferenceBinding({
    characterRecord,
    referenceType: "turnaround_sheet",
    referenceArtifactDescriptor: {
      producer: { agentId: "agent-01" },
      contentSha256: digestB,
      verificationState: "VERIFIED",
    },
  });
  const scene2Drifted = buildContinuityAnchoredSceneSpec({
    agentId: "agent-01",
    productionRunId: "run-ep01",
    sceneId: "sc-02",
    scenePlanRef: "plan-run-ep01-sc-02",
    worldBible,
    characterReferences: [refDrifted],
    priorSceneBindings: [scene1.binding],
  });
  assert.equal(scene2Drifted.m3Evaluation.passed, false);
  assert.equal(scene2Drifted.m3Evaluation.verdict, "DRIFT_DETECTED");

  const badAudioAsset = declareAudioAsset({
    agentId: "agent-01",
    assetKey: "bgm-unlicensed",
    kind: "bgm",
    sourceProviderId: "local-open-source",
    sourceDescription: "Unverified third-party background score",
    licenseState: "undocumented",
  });

  // Fail closed on undocumented music license (Rule 12)
  assert.throws(
    () =>
      buildLicensedAudioMixTracks({
        agentId: "agent-01",
        productionRunId: "run-ep01",
        tracks: [
          {
            role: "bgm",
            renderedArtifactRef: `sha256:${"e".repeat(64)}`,
            asset: badAudioAsset,
          },
        ],
      }),
    /AUDIO_LICENSE_NOT_DOCUMENTED/
  );

  const voiceAsset = declareAudioAsset({
    agentId: "agent-01",
    assetKey: "narrator-voice-01",
    kind: "ambient",
    sourceProviderId: "internal-tts",
    sourceDescription: "Self-generated voice narration stem",
    licenseState: "license_documented_owner_owned",
  });
  const bgmAsset = declareAudioAsset({
    agentId: "agent-01",
    assetKey: "orbital-theme-01",
    kind: "bgm",
    sourceProviderId: "internal-synth",
    sourceDescription: "Original studio synth theme score",
    licenseState: "license_documented_owner_owned",
  });

  // Licensed audio builds assemblyPlan audioMix with automatic BGM ducking over voice
  const licensed = buildLicensedAudioMixTracks({
    agentId: "agent-01",
    productionRunId: "run-ep01",
    tracks: [
      {
        role: "voice",
        renderedArtifactRef: `sha256:${"1".repeat(64)}`,
        asset: voiceAsset,
      },
      {
        role: "bgm",
        renderedArtifactRef: `sha256:${"2".repeat(64)}`,
        asset: bgmAsset,
      },
    ],
  });
  assert.equal(licensed.audioMix[0].ducking, false);
  assert.equal(licensed.audioMix[1].ducking, true);

  const plan = createAssemblyPlan({
    agentId: "agent-01",
    productionRunId: "run-ep01",
    outputTarget: "main_longform",
    aspectRatio: "16:9",
    segments: [
      {
        kind: "video_clip",
        artifactRef: `sha256:${"3".repeat(64)}`,
        durationSeconds: 30,
        transitionIn: "cut",
      },
    ],
    audioMix: licensed.audioMix,
    subtitleTrack: { artifactRef: `sha256:${"4".repeat(64)}`, format: "srt" },
  });
  assert.equal(plan.audioMix.length, 2);
  assert.equal(plan.audioMix[1].ducking, true);
});

test("G14/G15 Acceptance evaluator stays honest on demo storage / missing heartbeats and exposes HTTP GET /api/dashboard/acceptance", async () => {
  const demoEval = evaluateAcceptanceAndCapacity({
    storageMode: "demo",
    isDemoStorage: true,
    agentsCount: 50,
    sharedPools: [{ platform: "youtube", daily_limit_units: 10000, reserved_headroom_units: 2000 }],
  });
  assert.equal(demoEval.runtimeTruth.durableCloudOperational, false);
  assert.equal(demoEval.acceptanceConditions.find((c) => c.id === "A1").status, "NOT_MET");
  assert.equal(demoEval.maximumSustainableVolume.youtubeUploadsPerDayCeiling, 5);

  const shortWatchdog = evaluateAcceptanceAndCapacity({
    storageMode: "postgres",
    isDemoStorage: false,
    watchdogHeartbeats: [
      { checked_at: "2026-12-01T00:00:00.000Z" },
      { checked_at: "2026-12-01T06:00:00.000Z" },
    ],
  });
  assert.equal(shortWatchdog.runtimeTruth.durableCloudOperational, false);
  assert.equal(shortWatchdog.runtimeTruth.watchdogSpanHours, 6);
  assert.equal(shortWatchdog.maximumSustainableVolume.youtubeUploadsPerDayCeiling, null);

  const { bearerToken } = await loginDemoOwner();
  await supertest(app).get("/api/dashboard/acceptance").expect(401);
  const res = await supertest(app)
    .get("/api/dashboard/acceptance")
    .set("Authorization", `Bearer ${bearerToken}`)
    .expect(200);
  assert.equal(res.body.evaluation.runtimeTruth.durableCloudOperational, false);
  assert.equal(res.body.evaluation.acceptanceConditions.length, 8);
  assert.equal(res.body.evaluation.measurements.length, 11);
});
