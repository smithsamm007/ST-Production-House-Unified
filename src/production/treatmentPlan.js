/**
 * ST Production House — short-form treatment plan contract
 * (S-M45-01, Module 45 — independent creative treatments, offline portion).
 *
 * A content Short is not finished by picking one idea. The standard package
 * needs at least two *genuinely different* treatments of the same content
 * Short — different hook, different pacing intent and different audio intent —
 * so the Director can be shown real alternatives instead of one plan renamed.
 *
 * This module is the deterministic contract for that decision:
 *
 *   - A plan is bound to ONE verified Director creative-identity profile. A
 *     tampered, missing, or foreign profile fails closed; treatments are never
 *     authored against another Director's craft identity.
 *   - Each treatment carries a bounded hook (text + device), a bounded pacing
 *     intent, a bounded audio intent, and a beat plan whose seconds must sum to
 *     the declared duration.
 *   - Treatments must be pairwise independent on all three axes — hook, pacing
 *     and audio. A whole-treatment duplicate fails as `TREATMENT_DUPLICATE`;
 *     a partial clone fails with the exact axis code. Nothing is deduplicated
 *     silently and no treatment is invented to reach the minimum.
 *   - Identity is the recomputed SHA-256 of the plan's canonical content.
 *     Identical inputs produce byte-identical plans; any mutation is detectable
 *     tampering and is never silently re-stamped.
 *   - Serialization is a strict allowlist (Rule 17): no secrets, no credential
 *     locators, no internal Director names in free text (Rule 15).
 *
 * Pure, deterministic, offline: NO provider calls, NO media generation, NO
 * publishing, NO filesystem access, NO clock reads. `provenance` records that
 * truthfully instead of implying work happened.
 */

import crypto from "node:crypto";

import {
  CUT_RHYTHMS,
  MAX_AVERAGE_SHOT_SECONDS,
  MAX_BEAT_SECONDS,
  MUSIC_INTENTS,
  SOUND_DESIGN_INTENTS,
  VOICE_INTENTS,
  verifyCreativeIdentityIntegrity,
} from "./creativeIdentity.js";

export const TREATMENT_PLAN_TYPE = "short_form_treatment_plan_v1";
export const TREATMENT_CONTRACT = "short_form_treatment_2plus1_v1";

export const MIN_TREATMENTS_PER_SHORT = 2;
export const MAX_TREATMENTS_PER_SHORT = 6;
export const MAX_BEATS_PER_TREATMENT = 12;
export const MIN_SHORT_SECONDS = 5;
export const MAX_SHORT_SECONDS = 180;
export const BEAT_SUM_TOLERANCE_SECONDS = 0.5;

/** Hook devices are a closed vocabulary: "make it punchy" is not a device. */
export const HOOK_DEVICES = Object.freeze([
  "cold_open_question",
  "reversal_reveal",
  "stakes_confession",
  "countdown",
  "visual_anomaly",
  "character_plea",
]);

export const TREATMENT_STATUSES = Object.freeze(["plan_only"]);

const KEY_RE = /^[a-z0-9][a-z0-9._-]{2,60}$/;
const SECRET_LIKE =
  /password|api[_ -]?key|bearer\s|vault:\/\/|opaque:\/\/|private[_ -]?key|access[_ -]?token|secret[_ -]?locator|authorization/i;
const INTERNAL_AGENT_NAMES = [
  "jarvis",
  "sherlock",
  "lakme",
  "panchi",
  "veda",
  "byte",
  "chanakya",
  "kabir",
  "shakti",
  "rohan",
  "maya",
  "aarohi",
  "vikram",
  "tara",
  "ananya",
  "karan",
  "dev",
  "aanya",
  "arjun",
  "nisha",
  "newton",
];
const INTERNAL_AGENT_NAME = new RegExp(`\\b(?:${INTERNAL_AGENT_NAMES.join("|")})\\b`, "i");

/** Strict serialization allowlist (Rule 17). Order is contract. */
const SERIALIZABLE_FIELDS = Object.freeze([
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

function treatmentError(code) {
  const error = new Error(code);
  error.code = code;
  return error;
}

function deepFreeze(value) {
  if (value !== null && typeof value === "object") {
    for (const key of Object.keys(value)) deepFreeze(value[key]);
    Object.freeze(value);
  }
  return value;
}

function stableId(value) {
  return crypto.createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function requirePlainObject(value, code) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw treatmentError(code);
  }
}

function cleanText(value, code, max) {
  if (typeof value !== "string") throw treatmentError(code);
  const normalized = value.trim().replace(/\s+/g, " ");
  if (normalized.length === 0 || normalized.length > max) throw treatmentError(code);
  if (SECRET_LIKE.test(normalized)) throw treatmentError("TREATMENT_SECRET_REJECTED");
  if (INTERNAL_AGENT_NAME.test(normalized)) throw treatmentError("TREATMENT_INTERNAL_NAME_REJECTED");
  return normalized;
}

function requireKey(value, code) {
  if (typeof value !== "string" || !KEY_RE.test(value)) throw treatmentError(code);
  if (SECRET_LIKE.test(value)) throw treatmentError("TREATMENT_SECRET_REJECTED");
  if (INTERNAL_AGENT_NAME.test(value)) throw treatmentError("TREATMENT_INTERNAL_NAME_REJECTED");
  return value;
}

function requireVocabulary(value, vocabulary, code) {
  if (typeof value !== "string" || !vocabulary.includes(value)) throw treatmentError(code);
  return value;
}

function requireSeconds(value, code, min, max) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) {
    throw treatmentError(code);
  }
  return value;
}

/** Punctuation/whitespace/case-insensitive comparison form. */
function canonicalForm(text) {
  return text.toLowerCase().replace(/[^a-z0-9\u0900-\u097F]+/g, "");
}

function requireHook(value) {
  requirePlainObject(value, "TREATMENT_HOOK_INVALID");
  return Object.freeze({
    text: cleanText(value.text, "TREATMENT_HOOK_INVALID", 220),
    device: requireVocabulary(value.device, HOOK_DEVICES, "TREATMENT_HOOK_INVALID"),
  });
}

function requirePacing(value) {
  requirePlainObject(value, "TREATMENT_PACING_INVALID");
  const beatSeconds = value.beatSeconds;
  requirePlainObject(beatSeconds, "TREATMENT_PACING_INVALID");
  const minSeconds = requireSeconds(
    beatSeconds.minSeconds,
    "TREATMENT_PACING_INVALID",
    1,
    MAX_BEAT_SECONDS,
  );
  const maxSeconds = requireSeconds(
    beatSeconds.maxSeconds,
    "TREATMENT_PACING_INVALID",
    1,
    MAX_BEAT_SECONDS,
  );
  if (minSeconds >= maxSeconds) throw treatmentError("TREATMENT_PACING_RANGE_INVALID");
  return Object.freeze({
    cutRhythm: requireVocabulary(value.cutRhythm, CUT_RHYTHMS, "TREATMENT_PACING_INVALID"),
    averageShotSeconds: requireSeconds(
      value.averageShotSeconds,
      "TREATMENT_PACING_INVALID",
      1,
      MAX_AVERAGE_SHOT_SECONDS,
    ),
    beatSeconds: Object.freeze({ minSeconds, maxSeconds }),
  });
}

function requireAudio(value) {
  requirePlainObject(value, "TREATMENT_AUDIO_INVALID");
  return Object.freeze({
    voiceIntent: requireVocabulary(value.voiceIntent, VOICE_INTENTS, "TREATMENT_AUDIO_INVALID"),
    musicIntent: requireVocabulary(value.musicIntent, MUSIC_INTENTS, "TREATMENT_AUDIO_INVALID"),
    soundDesignIntent: requireVocabulary(
      value.soundDesignIntent,
      SOUND_DESIGN_INTENTS,
      "TREATMENT_AUDIO_INVALID",
    ),
  });
}

function requireBeats(value, durationSeconds) {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_BEATS_PER_TREATMENT) {
    throw treatmentError("TREATMENT_BEATS_INVALID");
  }
  const seen = new Set();
  let total = 0;
  const beats = value.map((entry, index) => {
    requirePlainObject(entry, "TREATMENT_BEATS_INVALID");
    const beatKey = requireKey(entry.beatKey, "TREATMENT_BEATS_INVALID");
    if (seen.has(beatKey)) throw treatmentError("TREATMENT_BEAT_DUPLICATE");
    seen.add(beatKey);
    const seconds = requireSeconds(entry.seconds, "TREATMENT_BEATS_INVALID", 0.5, MAX_SHORT_SECONDS);
    total += seconds;
    return Object.freeze({
      beatKey,
      seconds,
      intent: cleanText(entry.intent, "TREATMENT_BEATS_INVALID", 160),
      order: index + 1,
    });
  });
  if (Math.abs(total - durationSeconds) > BEAT_SUM_TOLERANCE_SECONDS) {
    throw treatmentError("TREATMENT_BEATS_DURATION_MISMATCH");
  }
  return Object.freeze(beats);
}

function buildTreatment(input) {
  requirePlainObject(input, "TREATMENT_INVALID");
  const durationSeconds = requireSeconds(
    input.durationSeconds,
    "TREATMENT_DURATION_INVALID",
    MIN_SHORT_SECONDS,
    MAX_SHORT_SECONDS,
  );
  const treatment = {
    treatmentKey: requireKey(input.treatmentKey, "TREATMENT_KEY_INVALID"),
    summary: cleanText(input.summary, "TREATMENT_SUMMARY_INVALID", 300),
    hook: requireHook(input.hook),
    pacing: requirePacing(input.pacing),
    audio: requireAudio(input.audio),
    durationSeconds,
    beats: requireBeats(input.beats, durationSeconds),
  };
  return Object.freeze({ ...treatment, treatmentId: computeTreatmentId(treatment) });
}

/** Content hash of one treatment (identity, not a database id). */
export function computeTreatmentId(treatment) {
  requirePlainObject(treatment, "TREATMENT_INVALID");
  const { treatmentId: _ignored, ...content } = treatment;
  return stableId(content);
}

/**
 * Clone signature: the treatment's creative content WITHOUT its key. Two
 * treatments that differ only by a rename are the same idea, and are refused
 * with `TREATMENT_DUPLICATE` rather than counted as alternatives.
 */
export function computeTreatmentContentSignature(treatment) {
  requirePlainObject(treatment, "TREATMENT_INVALID");
  const { treatmentKey: _key, treatmentId: _id, ...content } = treatment;
  return stableId(content);
}

/** Comparison signature of a treatment along one independence axis. */
function pacingSignature(pacing) {
  return [pacing.cutRhythm, pacing.averageShotSeconds, pacing.beatSeconds.minSeconds, pacing.beatSeconds.maxSeconds].join("|");
}

function audioSignature(audio) {
  return [audio.voiceIntent, audio.musicIntent, audio.soundDesignIntent].join("|");
}

/**
 * Pairwise independence gate. Every pair of treatments must differ in hook,
 * pacing AND audio intent; the first failing pair throws the axis code (or
 * `TREATMENT_DUPLICATE` for a whole-treatment clone).
 */
export function assertTreatmentIndependence(treatments) {
  if (!Array.isArray(treatments) || treatments.length < MIN_TREATMENTS_PER_SHORT) {
    throw treatmentError("TREATMENT_COUNT_INSUFFICIENT");
  }
  for (let i = 0; i < treatments.length; i += 1) {
    for (let j = i + 1; j < treatments.length; j += 1) {
      const a = treatments[i];
      const b = treatments[j];
      if (a.treatmentId === b.treatmentId) throw treatmentError("TREATMENT_DUPLICATE");
      if (
        a.treatmentId !== undefined &&
        computeTreatmentContentSignature(a) === computeTreatmentContentSignature(b)
      ) {
        throw treatmentError("TREATMENT_DUPLICATE");
      }
      if (canonicalForm(a.hook.text) === canonicalForm(b.hook.text)) {
        throw treatmentError("TREATMENT_HOOK_NOT_INDEPENDENT");
      }
      if (pacingSignature(a.pacing) === pacingSignature(b.pacing)) {
        throw treatmentError("TREATMENT_PACING_NOT_INDEPENDENT");
      }
      if (audioSignature(a.audio) === audioSignature(b.audio)) {
        throw treatmentError("TREATMENT_AUDIO_NOT_INDEPENDENT");
      }
    }
  }
  return true;
}

function buildPlan(input) {
  requirePlainObject(input, "TREATMENT_PLAN_INVALID");
  const identity = input.identity;
  requirePlainObject(identity, "TREATMENT_IDENTITY_INVALID");
  const integrity = verifyCreativeIdentityIntegrity(identity);
  if (!integrity.intact) throw treatmentError("TREATMENT_IDENTITY_INVALID");

  const rawTreatments = input.treatments;
  if (!Array.isArray(rawTreatments)) throw treatmentError("TREATMENT_INVALID");
  if (rawTreatments.length < MIN_TREATMENTS_PER_SHORT) {
    throw treatmentError("TREATMENT_COUNT_INSUFFICIENT");
  }
  if (rawTreatments.length > MAX_TREATMENTS_PER_SHORT) throw treatmentError("TREATMENT_COUNT_LIMIT");

  const seenKeys = new Set();
  const seenSignatures = new Set();
  const treatments = rawTreatments.map((entry) => {
    const treatment = buildTreatment(entry);
    if (seenKeys.has(treatment.treatmentKey)) throw treatmentError("TREATMENT_KEY_DUPLICATE");
    seenKeys.add(treatment.treatmentKey);
    const signature = computeTreatmentContentSignature(treatment);
    if (seenSignatures.has(signature)) throw treatmentError("TREATMENT_DUPLICATE");
    seenSignatures.add(signature);
    return treatment;
  });
  assertTreatmentIndependence(treatments);

  const plan = {
    planType: TREATMENT_PLAN_TYPE,
    contract: TREATMENT_CONTRACT,
    id: null,
    agentId: identity.agentId,
    creativeIdentityId: identity.id,
    contentShortKey: requireKey(input.contentShortKey, "TREATMENT_CONTENT_SHORT_KEY_INVALID"),
    treatmentCount: treatments.length,
    status: "plan_only",
    treatments: Object.freeze(treatments),
    // Truthful provenance: this module authors plans and nothing else.
    provenance: Object.freeze({
      providerCalls: Object.freeze([]),
      generatedAssets: Object.freeze([]),
      publication: Object.freeze({ requested: false, status: "not_requested" }),
    }),
  };
  plan.id = computeTreatmentPlanId(plan);
  return deepFreeze(plan);
}

// ---------------------------------------------------------------------------
// Identity: recomputed content hash (never trusted from input)
// ---------------------------------------------------------------------------

/** Deterministic plan identity: SHA-256 over the plan content minus its id. */
export function computeTreatmentPlanId(plan) {
  requirePlainObject(plan, "TREATMENT_PLAN_INVALID");
  const { id: _ignored, ...content } = plan;
  return stableId(content);
}

/** Integrity gate for a plan. Never repairs or re-stamps a mutated plan. */
export function verifyTreatmentPlanIntegrity(plan) {
  requirePlainObject(plan, "TREATMENT_PLAN_INVALID");
  if (plan.planType !== TREATMENT_PLAN_TYPE) {
    return { intact: false, expectedId: null, reason: "TREATMENT_PLAN_TYPE_MISMATCH" };
  }
  const expectedId = computeTreatmentPlanId(plan);
  if (plan.id !== expectedId) {
    return { intact: false, expectedId, reason: "TREATMENT_PLAN_ID_MISMATCH" };
  }
  return { intact: true, expectedId, reason: null };
}

/** Top-level plan fields whose values differ, in contract order. */
export function detectTreatmentPlanTampering(originalPlan, candidatePlan) {
  requirePlainObject(originalPlan, "TREATMENT_PLAN_INVALID");
  requirePlainObject(candidatePlan, "TREATMENT_PLAN_INVALID");
  const changed = [];
  for (const field of SERIALIZABLE_FIELDS) {
    if (field === "id") continue;
    if (JSON.stringify(originalPlan[field]) !== JSON.stringify(candidatePlan[field])) {
      changed.push(field);
    }
  }
  if (!verifyTreatmentPlanIntegrity(candidatePlan).intact && !changed.includes("id")) {
    changed.push("id");
  }
  return Object.freeze(changed);
}

// ---------------------------------------------------------------------------
// Public entry points
// ---------------------------------------------------------------------------

/** Builds a deterministic treatment plan for ONE content Short. */
export function buildTreatmentPlan(input) {
  return buildPlan(input);
}

/**
 * Director-scoped read gate for a plan: only the Director that owns the plan
 * (and whose profile the plan was authored against) may read it.
 */
export function readTreatmentPlanForDirector(plan, requestingAgentId) {
  requirePlainObject(plan, "TREATMENT_PLAN_INVALID");
  if (typeof requestingAgentId !== "string" || plan.agentId !== requestingAgentId) {
    throw treatmentError("TREATMENT_ISOLATION_VIOLATION");
  }
  const integrity = verifyTreatmentPlanIntegrity(plan);
  if (!integrity.intact) throw treatmentError(integrity.reason);
  return plan;
}

/**
 * Emits ONLY the allowlisted fields, in contract order, deep-frozen. Fields
 * outside the allowlist can never appear in serialized output, even if the plan
 * object was polluted with extra keys after creation.
 */
export function serializeTreatmentPlan(plan) {
  requirePlainObject(plan, "TREATMENT_PLAN_INVALID");
  const output = {};
  for (const field of SERIALIZABLE_FIELDS) {
    output[field] = plan[field] === undefined ? null : plan[field];
  }
  return deepFreeze(output);
}

export default buildTreatmentPlan;
