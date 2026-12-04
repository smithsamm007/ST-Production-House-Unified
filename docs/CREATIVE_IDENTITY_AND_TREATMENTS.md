# Director creative identity and independent short-form treatments

Contract: `creative_identity_v1` and `short_form_treatment_2plus1_v1`
Slice: **S-M45-01** (Module 45 — Director creative identity, offline portion)
Modules: `src/production/creativeIdentity.js`, `src/production/treatmentPlan.js`
Tests: `tests/creativeIdentityTreatmentPlan.test.js`

## Why this exists

Every Director owns a separate creative universe, but until this slice its craft
preferences existed only as prose:

| Surface | What it held before | What it could not express |
|---|---|---|
| `directorCreativeContext` | five allowlisted universe-level fields | how this Director shoots |
| `creativeCharter` | a free-form draft | any enforceable craft decision |
| `characterContinuity` (S-M31-01) | per-character state | the universe's visual/editorial language |

Nothing stopped two Directors from producing the same-looking Short, and nothing
prevented one Director's package from being authored against another Director's
creative intent. This slice adds the structured, fail-closed layer.

## 1. Creative-identity profile

`createCreativeIdentityProfile(input)` returns a deep-frozen
`director_creative_identity_profile_v1` record.

| Section | Fields | Rule |
|---|---|---|
| scope | `agentId`, `profileKey` | `agentId` must be a registered Director id; `profileKey` is a bounded key |
| identity | `id`, `version`, `previousProfileId` | `id` is the recomputed SHA-256 of content; never trusted from input |
| `genre` | `primary`, `secondary[]`, `themes[]` | closed vocabularies; no duplicates; primary excluded from secondary |
| `visualIdentity` | `paletteStrategy`, `lightingStrategy`, `textureStrategy` | closed vocabularies |
| `cinematography` | `aspectRatio`, `cameraLanguage`, `compositionStyle`, `averageShotSeconds` | vocabularies + bounded seconds (1–120) |
| `characterStyle` | `animationStyle`, `silhouettePolicy`, `designNote` | vocabulary + bounded text |
| `editingAndPacing` | `cutRhythm`, `beatSeconds { minSeconds, maxSeconds }` | vocabulary + ordered bounded range (1–600) |
| `audioDesign` | `voiceProfileRef { profileId }`, `voiceIntent`, `musicIntent`, `soundDesignIntent`, `mixIntent` | locator-free reference + vocabularies |
| `languages` | ISO 639-1/639-2 codes | unique, bounded to 8 |

Deliberate properties:

- **Closed vocabularies.** `"make it look expensive"` is rejected
  (`CREATIVE_IDENTITY_VISUAL_INVALID`), not coerced into a strategy. The layer is
  a craft decision, not new prose with a schema around it.
- **Determinism.** Identical input produces a byte-identical profile.
- **Tamper detection.** `verifyCreativeIdentityIntegrity()` recomputes the id and
  reports `{ intact, expectedId, reason }`. `detectCreativeIdentityTampering()`
  lists the changed fields in contract order and adds `id` when the stamped id
  no longer matches the content. Nothing is repaired or re-stamped.
- **Append-oriented revisions.** `reviseCreativeIdentityProfile()` only accepts
  the mutable craft fields, bumps `version`, and links `previousProfileId`.
  Scope fields (`agentId`, `profileKey`) are immutable
  (`CREATIVE_IDENTITY_FIELD_IMMUTABLE`).
- **Director isolation.** `readCreativeIdentityForDirector(profile, agentId)`
  throws `CREATIVE_IDENTITY_ISOLATION_VIOLATION` for a foreign Director, and
  `assertSameDirectorIdentity()` refuses to compare two Directors' profiles into
  shared state. There is no fallback to another Director's identity.
- **Rule 15/17 hygiene.** Free text is rejected when it looks like a secret or
  locator (`CREATIVE_IDENTITY_SECRET_REJECTED`) or contains an internal agent
  name (`CREATIVE_IDENTITY_INTERNAL_NAME_REJECTED`).
  `serializeCreativeIdentityProfile()` emits only the allowlisted fields, so a
  polluted object cannot leak extra keys.

## 2. Short-form treatment plan

`buildTreatmentPlan({ identity, contentShortKey, treatments })` returns a
deep-frozen `short_form_treatment_plan_v1` plan for **one** content Short.

- The plan is bound to a **verified** creative identity. A tampered profile, or
  an object that merely claims to be one, fails with
  `TREATMENT_IDENTITY_INVALID`.
- At least **two** treatments are required
  (`TREATMENT_COUNT_INSUFFICIENT`); more than six is refused
  (`TREATMENT_COUNT_LIMIT`). Nothing is invented to reach the minimum.
- Each treatment carries `treatmentKey`, `summary`, `hook { text, device }`,
  `pacing { cutRhythm, averageShotSeconds, beatSeconds }`,
  `audio { voiceIntent, musicIntent, soundDesignIntent }`, `durationSeconds`
  (5–180 s) and a `beats[]` plan whose seconds must sum to `durationSeconds`
  within 0.5 s (`TREATMENT_BEATS_DURATION_MISMATCH`).
- **Independence is pairwise on all three axes:**

  | Failure | Code |
  |---|---|
  | same idea renamed (content identical but for the key) or identical treatment | `TREATMENT_DUPLICATE` |
  | same hook (case/punctuation-insensitive) | `TREATMENT_HOOK_NOT_INDEPENDENT` |
  | same pacing signature | `TREATMENT_PACING_NOT_INDEPENDENT` |
  | same audio signature | `TREATMENT_AUDIO_NOT_INDEPENDENT` |

  A plan is never "repaired" into independence.
- **Identity** is the recomputed SHA-256 of the plan content; identical input
  produces a byte-identical plan and `verifyTreatmentPlanIntegrity()` detects
  mutation (`TREATMENT_PLAN_ID_MISMATCH`), with
  `detectTreatmentPlanTampering()` naming the changed fields.
- **Scope**: `readTreatmentPlanForDirector()` denies a foreign Director with
  `TREATMENT_ISOLATION_VIOLATION`.
- **Truthful provenance**: every plan records
  `providerCalls: []`, `generatedAssets: []`,
  `publication: { requested: false, status: "not_requested" }`. This module
  authors plans; it renders nothing, calls no provider and publishes nothing, so
  it must not imply otherwise.
- `serializeTreatmentPlan()` emits only the allowlisted fields.

## 3. What this does not do

No provider call, no media generation, no rendering, no upload, no publishing,
no clock read and no filesystem access occurs in either module. Treatments are
**plans**; a later, separately verified slice must render them. A `plan_only`
status means exactly that: no asset exists yet.

## 4. Acceptance evidence

| Criterion | Where it is proven |
|---|---|
| bounded fields, stable codes, one-Director scope, isolation code | `tests/creativeIdentityTreatmentPlan.test.js` (scope, vocabularies, isolation) |
| byte-identical profiles/plans, recomputed SHA-256, tamper detection | determinism + tamper tests |
| ≥2 independent treatments, duplicates fail closed | independence + duplicate tests |
| strict allowlist, no secrets/locators/internal names, publication not_requested | serialization, hygiene and provenance tests |
| determinism/isolation/tamper/duplicate/allowlist covered | full file |
