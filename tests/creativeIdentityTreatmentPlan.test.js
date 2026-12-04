/**
 * Director creative-identity profile and independent short-form treatment
 * contract (S-M45-01).
 *
 * Proves the layer is real and fail-closed: identical inputs are byte-identical,
 * any mutation is detectable tampering, one Director can never read or compose
 * against another Director's craft identity, two treatments of the same content
 * Short must differ on hook, pacing AND audio intent, and nothing in the
 * serialized output can carry a secret, a locator or an internal agent name.
 */
import test from "node:test";
import assert from "node:assert/strict";

import {
  ANIMATION_STYLES,
  CREATIVE_IDENTITY_PROFILE_TYPE,
  createCreativeIdentityProfile,
  detectCreativeIdentityTampering,
  readCreativeIdentityForDirector,
  reviseCreativeIdentityProfile,
  serializeCreativeIdentityProfile,
  verifyCreativeIdentityIntegrity,
} from "../src/production/creativeIdentity.js";
import {
  HOOK_DEVICES,
  TREATMENT_PLAN_TYPE,
  buildTreatmentPlan,
  detectTreatmentPlanTampering,
  readTreatmentPlanForDirector,
  serializeTreatmentPlan,
  verifyTreatmentPlanIntegrity,
} from "../src/production/treatmentPlan.js";

function identityInput(overrides = {}) {
  return {
    agentId: "agent-01",
    profileKey: "cine-noir-universe",
    displayName: "Cine Noir Universe",
    genre: { primary: "thriller", secondary: ["mystery"], themes: ["memory", "justice"] },
    visualIdentity: {
      paletteStrategy: "high_contrast_noir",
      lightingStrategy: "single_source_chiaroscuro",
      textureStrategy: "film_grain_35mm",
    },
    cinematography: {
      aspectRatio: "16:9",
      cameraLanguage: "slow_dolly",
      compositionStyle: "negative_space",
      averageShotSeconds: 4,
    },
    characterStyle: {
      animationStyle: "limited_2d",
      silhouettePolicy: "distinct_silhouettes",
      designNote: "Heavy shadow blocking, never a clean face in the first frame",
    },
    editingAndPacing: { cutRhythm: "measured", beatSeconds: { minSeconds: 6, maxSeconds: 18 } },
    audioDesign: {
      voiceProfileRef: { profileId: "voice.noir-lead" },
      voiceIntent: "authoritative_narrator",
      musicIntent: "sparse_strings",
      soundDesignIntent: "minimal_ambience",
      mixIntent: "dialogue_forward",
    },
    languages: ["hi", "en"],
    ...overrides,
  };
}

function treatment(overrides = {}) {
  return {
    treatmentKey: "treatment-question",
    summary: "Open on the unanswered question and hold the answer back",
    hook: { text: "Who signed the register for a ward that closed in 1974?", device: "cold_open_question" },
    pacing: { cutRhythm: "slow_lingering", averageShotSeconds: 3.5, beatSeconds: { minSeconds: 6, maxSeconds: 14 } },
    audio: { voiceIntent: "intimate_confession", musicIntent: "synth_drone", soundDesignIntent: "minimal_ambience" },
    durationSeconds: 45,
    beats: [
      { beatKey: "open", seconds: 15, intent: "Establish the empty ward" },
      { beatKey: "turn", seconds: 20, intent: "The register names the family" },
      { beatKey: "close", seconds: 10, intent: "Hold on the occupied bed" },
    ],
    ...overrides,
  };
}

function secondTreatment(overrides = {}) {
  return treatment({
    treatmentKey: "treatment-reveal",
    summary: "Start on the reveal, then rewind to how it happened",
    hook: { text: "The bed was empty for forty years. Last night it was not.", device: "reversal_reveal" },
    pacing: { cutRhythm: "quick_cutting", averageShotSeconds: 1.5, beatSeconds: { minSeconds: 2, maxSeconds: 5 } },
    audio: { voiceIntent: "urgent_field_report", musicIntent: "percussive_tension", soundDesignIntent: "dense_layering" },
    ...overrides,
  });
}

// ---------------------------------------------------------------------------
// Creative identity profile
// ---------------------------------------------------------------------------

test("identical inputs produce byte-identical creative-identity profiles", () => {
  const a = createCreativeIdentityProfile(identityInput());
  const b = createCreativeIdentityProfile(identityInput());
  assert.equal(a.id, b.id);
  assert.equal(JSON.stringify(a), JSON.stringify(b));
  assert.equal(a.profileType, CREATIVE_IDENTITY_PROFILE_TYPE);
  assert.match(a.id, /^[0-9a-f]{64}$/);
  assert.equal(verifyCreativeIdentityIntegrity(a).intact, true);
});

test("a creative-identity profile is scoped to one registered Director", () => {
  assert.throws(() => createCreativeIdentityProfile(identityInput({ agentId: "agent-99" })), {
    code: "CREATIVE_IDENTITY_AGENT_INVALID",
  });
  assert.throws(() => createCreativeIdentityProfile(identityInput({ agentId: undefined })), {
    code: "CREATIVE_IDENTITY_AGENT_INVALID",
  });
});

test("craft fields are closed vocabularies, not free-form prose", () => {
  assert.throws(
    () =>
      createCreativeIdentityProfile(
        identityInput({
          visualIdentity: {
            paletteStrategy: "make it look expensive",
            lightingStrategy: "single_source_chiaroscuro",
            textureStrategy: "film_grain_35mm",
          },
        }),
      ),
    { code: "CREATIVE_IDENTITY_VISUAL_INVALID" },
  );
  assert.throws(
    () =>
      createCreativeIdentityProfile(
        identityInput({
          characterStyle: { animationStyle: "whatever looks best", silhouettePolicy: "distinct_silhouettes" },
        }),
      ),
    { code: "CREATIVE_IDENTITY_CHARACTER_STYLE_INVALID" },
  );
  assert.ok(ANIMATION_STYLES.includes(createCreativeIdentityProfile(identityInput()).characterStyle.animationStyle));
});

test("bounded ranges, duplicate genres and malformed languages fail closed", () => {
  assert.throws(
    () =>
      createCreativeIdentityProfile(
        identityInput({
          editingAndPacing: { cutRhythm: "measured", beatSeconds: { minSeconds: 20, maxSeconds: 6 } },
        }),
      ),
    { code: "CREATIVE_IDENTITY_PACING_RANGE_INVALID" },
  );
  assert.throws(
    () => createCreativeIdentityProfile(identityInput({ genre: { primary: "thriller", secondary: ["thriller"] } })),
    { code: "CREATIVE_IDENTITY_GENRE_DUPLICATE" },
  );
  assert.throws(() => createCreativeIdentityProfile(identityInput({ languages: ["hindi"] })), {
    code: "CREATIVE_IDENTITY_LANGUAGE_INVALID",
  });
  assert.throws(() => createCreativeIdentityProfile(identityInput({ languages: ["hi", "hi"] })), {
    code: "CREATIVE_IDENTITY_LANGUAGE_DUPLICATE",
  });
  assert.throws(
    () =>
      createCreativeIdentityProfile(
        identityInput({
          cinematography: {
            aspectRatio: "16:9",
            cameraLanguage: "slow_dolly",
            compositionStyle: "negative_space",
            averageShotSeconds: 0,
          },
        }),
      ),
    { code: "CREATIVE_IDENTITY_CINEMATOGRAPHY_INVALID" },
  );
});

test("secrets, locators and internal Director names are refused in free text", () => {
  assert.throws(
    () =>
      createCreativeIdentityProfile(
        identityInput({
          characterStyle: {
            animationStyle: "limited_2d",
            silhouettePolicy: "distinct_silhouettes",
            designNote: "pull the palette from vault://st/agents/agent-01",
          },
        }),
      ),
    { code: "CREATIVE_IDENTITY_SECRET_REJECTED" },
  );
  assert.throws(() => createCreativeIdentityProfile(identityInput({ displayName: "JARVIS universe" })), {
    code: "CREATIVE_IDENTITY_INTERNAL_NAME_REJECTED",
  });
  assert.throws(
    () =>
      createCreativeIdentityProfile(
        identityInput({ audioDesign: { ...identityInput().audioDesign, voiceProfileRef: { profileId: "vault://voice" } } }),
      ),
    { code: "CREATIVE_IDENTITY_SECRET_REJECTED" },
  );
});

test("any profile mutation is detectable tampering and is never re-stamped", () => {
  const original = createCreativeIdentityProfile(identityInput());
  const mutated = {
    ...original,
    visualIdentity: { ...original.visualIdentity, paletteStrategy: "soft_pastel" },
  };
  const verdict = verifyCreativeIdentityIntegrity(mutated);
  assert.equal(verdict.intact, false);
  assert.equal(verdict.reason, "CREATIVE_IDENTITY_ID_MISMATCH");
  const changed = detectCreativeIdentityTampering(original, mutated);
  assert.deepEqual([...changed], ["visualIdentity", "id"]);
});

test("revisions are versioned and append-oriented; scope fields are immutable", () => {
  const v1 = createCreativeIdentityProfile(identityInput());
  const v2 = reviseCreativeIdentityProfile(v1, {
    genre: { primary: "thriller", secondary: ["mystery", "horror"], themes: ["memory"] },
  });
  assert.equal(v2.version, 2);
  assert.equal(v2.previousProfileId, v1.id);
  assert.notEqual(v2.id, v1.id);
  assert.equal(verifyCreativeIdentityIntegrity(v2).intact, true);
  assert.deepEqual([...detectCreativeIdentityTampering(v1, v2)], ["version", "previousProfileId", "genre"]);
  assert.throws(() => reviseCreativeIdentityProfile(v1, { agentId: "agent-02" }), {
    code: "CREATIVE_IDENTITY_FIELD_IMMUTABLE",
  });
});

test("one Director can never read another Director's creative identity", () => {
  const jarvisProfile = createCreativeIdentityProfile(identityInput({ agentId: "agent-01" }));
  const otherProfile = createCreativeIdentityProfile(identityInput({ agentId: "agent-02", profileKey: "other-universe" }));
  assert.equal(readCreativeIdentityForDirector(jarvisProfile, "agent-01"), jarvisProfile);
  assert.throws(() => readCreativeIdentityForDirector(otherProfile, "agent-01"), {
    code: "CREATIVE_IDENTITY_ISOLATION_VIOLATION",
  });
  assert.throws(() => readCreativeIdentityForDirector(jarvisProfile, "agent-77"), {
    code: "CREATIVE_IDENTITY_AGENT_INVALID",
  });
});

test("serialization is a strict allowlist that drops polluted fields", () => {
  const profile = createCreativeIdentityProfile(identityInput());
  const polluted = { ...profile, secretLocator: "vault://st/agents/agent-01", apiKey: "should-never-serialize" };
  const serialized = serializeCreativeIdentityProfile(polluted);
  assert.equal(Object.hasOwn(serialized, "secretLocator"), false);
  assert.equal(Object.hasOwn(serialized, "apiKey"), false);
  assert.equal(JSON.stringify(serialized).includes("vault://"), false);
  for (const field of Object.keys(serialized)) {
    assert.ok(
      [
        "profileType",
        "contract",
        "id",
        "agentId",
        "profileKey",
        "displayName",
        "version",
        "previousProfileId",
        "genre",
        "visualIdentity",
        "cinematography",
        "characterStyle",
        "editingAndPacing",
        "audioDesign",
        "languages",
      ].includes(field),
      `unexpected serialized field ${field}`,
    );
  }
});

// ---------------------------------------------------------------------------
// Independent treatments
// ---------------------------------------------------------------------------

test("two genuinely independent treatments build into a deterministic plan", () => {
  const identity = createCreativeIdentityProfile(identityInput());
  const input = {
    identity,
    contentShortKey: "episode-12-ward-seven",
    treatments: [treatment(), secondTreatment()],
  };
  const plan = buildTreatmentPlan(input);
  const rebuilt = buildTreatmentPlan(input);
  assert.equal(plan.id, rebuilt.id);
  assert.equal(JSON.stringify(plan), JSON.stringify(rebuilt));
  assert.equal(plan.planType, TREATMENT_PLAN_TYPE);
  assert.equal(plan.agentId, identity.agentId);
  assert.equal(plan.creativeIdentityId, identity.id);
  assert.equal(plan.treatmentCount, 2);
  assert.equal(plan.status, "plan_only");
  assert.equal(plan.treatments.length, 2);
  assert.notEqual(plan.treatments[0].treatmentId, plan.treatments[1].treatmentId);
  assert.equal(verifyTreatmentPlanIntegrity(plan).intact, true);
  assert.ok(HOOK_DEVICES.includes(plan.treatments[0].hook.device));
});

test("the plan records truthful provenance: no provider calls, no assets, no publication", () => {
  const plan = buildTreatmentPlan({
    identity: createCreativeIdentityProfile(identityInput()),
    contentShortKey: "episode-12-ward-seven",
    treatments: [treatment(), secondTreatment()],
  });
  assert.deepEqual([...plan.provenance.providerCalls], []);
  assert.deepEqual([...plan.provenance.generatedAssets], []);
  assert.deepEqual({ ...plan.provenance.publication }, { requested: false, status: "not_requested" });
});

test("fewer than two treatments can never be presented as alternatives", () => {
  const identity = createCreativeIdentityProfile(identityInput());
  assert.throws(
    () =>
      buildTreatmentPlan({
        identity,
        contentShortKey: "episode-12-ward-seven",
        treatments: [treatment()],
      }),
    { code: "TREATMENT_COUNT_INSUFFICIENT" },
  );
  assert.throws(
    () =>
      buildTreatmentPlan({
        identity,
        contentShortKey: "episode-12-ward-seven",
        treatments: Array.from({ length: 7 }, (_, index) => treatment({ treatmentKey: `t-${index}` })),
      }),
    { code: "TREATMENT_COUNT_LIMIT" },
  );
});

test("a cloned treatment fails closed instead of counting as an alternative", () => {
  const identity = createCreativeIdentityProfile(identityInput());
  assert.throws(
    () =>
      buildTreatmentPlan({
        identity,
        contentShortKey: "episode-12-ward-seven",
        treatments: [treatment(), treatment({ treatmentKey: "treatment-question-copy" })],
      }),
    { code: "TREATMENT_DUPLICATE" },
  );
});

test("each independence axis is enforced with its own stable code", () => {
  const identity = createCreativeIdentityProfile(identityInput());
  const build = (treatments) =>
    buildTreatmentPlan({ identity, contentShortKey: "episode-12-ward-seven", treatments });

  // Same hook (case/punctuation-insensitive), different pacing and audio.
  assert.throws(
    () =>
      build([
        treatment(),
        secondTreatment({ hook: { text: "who signed the register, for a ward that closed in 1974", device: "character_plea" } }),
      ]),
    { code: "TREATMENT_HOOK_NOT_INDEPENDENT" },
  );

  // Different hook, identical pacing intent.
  assert.throws(
    () => build([treatment(), secondTreatment({ pacing: treatment().pacing, audio: secondTreatment().audio })]),
    { code: "TREATMENT_PACING_NOT_INDEPENDENT" },
  );

  // Different hook and pacing, identical audio intent.
  assert.throws(
    () => build([treatment(), secondTreatment({ audio: treatment().audio })]),
    { code: "TREATMENT_AUDIO_NOT_INDEPENDENT" },
  );

  // All three axes differ -> independent.
  assert.equal(build([treatment(), secondTreatment()]).treatmentCount, 2);
});

test("a beat plan must actually account for the declared duration", () => {
  const identity = createCreativeIdentityProfile(identityInput());
  assert.throws(
    () =>
      buildTreatmentPlan({
        identity,
        contentShortKey: "episode-12-ward-seven",
        treatments: [
          treatment({ beats: [{ beatKey: "open", seconds: 5, intent: "Too short for the declared duration" }] }),
          secondTreatment(),
        ],
      }),
    { code: "TREATMENT_BEATS_DURATION_MISMATCH" },
  );
  assert.throws(
    () =>
      buildTreatmentPlan({
        identity,
        contentShortKey: "episode-12-ward-seven",
        treatments: [
          treatment({
            beats: [
              { beatKey: "open", seconds: 22, intent: "One" },
              { beatKey: "open", seconds: 23, intent: "Two" },
            ],
          }),
          secondTreatment(),
        ],
      }),
    { code: "TREATMENT_BEAT_DUPLICATE" },
  );
});

test("a tampered or foreign creative identity cannot author a treatment plan", () => {
  const identity = createCreativeIdentityProfile(identityInput());
  const tampered = {
    ...identity,
    editingAndPacing: { cutRhythm: "staccato", beatSeconds: { minSeconds: 1, maxSeconds: 2 } },
  };
  assert.throws(
    () =>
      buildTreatmentPlan({
        identity: tampered,
        contentShortKey: "episode-12-ward-seven",
        treatments: [treatment(), secondTreatment()],
      }),
    { code: "TREATMENT_IDENTITY_INVALID" },
  );
  assert.throws(
    () =>
      buildTreatmentPlan({
        identity: { agentId: "agent-01", id: "f".repeat(64) },
        contentShortKey: "episode-12-ward-seven",
        treatments: [treatment(), secondTreatment()],
      }),
    { code: "TREATMENT_IDENTITY_INVALID" },
  );
});

test("plan mutation is detectable and the plan is Director-scoped", () => {
  const identity = createCreativeIdentityProfile(identityInput());
  const plan = buildTreatmentPlan({
    identity,
    contentShortKey: "episode-12-ward-seven",
    treatments: [treatment(), secondTreatment()],
  });
  const mutated = { ...plan, treatments: [...plan.treatments].reverse() };
  assert.deepEqual([...detectTreatmentPlanTampering(plan, mutated)], ["treatments", "id"]);
  assert.equal(verifyTreatmentPlanIntegrity(mutated).intact, false);

  assert.equal(readTreatmentPlanForDirector(plan, "agent-01"), plan);
  assert.throws(() => readTreatmentPlanForDirector(plan, "agent-02"), {
    code: "TREATMENT_ISOLATION_VIOLATION",
  });
});

test("plan serialization is a strict allowlist that drops polluted fields", () => {
  const plan = buildTreatmentPlan({
    identity: createCreativeIdentityProfile(identityInput()),
    contentShortKey: "episode-12-ward-seven",
    treatments: [treatment(), secondTreatment()],
  });
  const polluted = { ...plan, secretLocator: "opaque://st/agents/agent-01", internalName: "JARVIS" };
  const serialized = serializeTreatmentPlan(polluted);
  assert.equal(Object.hasOwn(serialized, "secretLocator"), false);
  assert.equal(Object.hasOwn(serialized, "internalName"), false);
  assert.equal(JSON.stringify(serialized).includes("opaque://"), false);
  assert.deepEqual(Object.keys(serialized), [
    "planType",
    "contract",
    "id",
    "agentId",
    "creativeIdentityId",
    "contentShortKey",
    "treatmentCount",
    "status",
    "treatments",
    "provenance",
  ]);
});
