/**
 * ST Production House — Director creative-identity profile contract
 * (S-M45-01, Module 45 — Director creative identity, offline portion).
 *
 * Every Director owns a separate creative universe, but until now its craft
 * preferences existed only as prose: `directorCreativeContext` allowlisted five
 * universe-level fields, `creativeCharter` was a free-form draft, and
 * `characterContinuity` held per-character state. Nothing expressed *how this
 * Director shoots* — genre, visual identity, cinematography, animation style,
 * editing rhythm, or the voice/music/sound-design intent — so two Directors
 * could only be told apart by their copy.
 *
 * This module is the structured, fail-closed contract for that layer.
 *
 *   - A profile is scoped to exactly ONE registered Director id. Cross-Director
 *     reads, writes and comparisons fail closed with a stable isolation code;
 *     there is no implicit sharing and no bypass path.
 *   - Craft fields come from fixed vocabularies and bounded numeric ranges, so
 *     a profile is a real craft decision rather than new prose with a schema
 *     around it. Unknown vocabulary values are rejected, never coerced.
 *   - Identity is the recomputed SHA-256 of the profile's canonical content.
 *     Identical inputs produce byte-identical profiles; any mutation is
 *     detectable tampering and is never silently re-stamped.
 *   - Revisions are append-oriented: a revision produces a NEW version that
 *     links to its predecessor via `previousProfileId`; history is never
 *     rewritten.
 *   - Serialization is a strict allowlist (Rule 17). No secrets, no credential
 *     locators, and no internal Director names in free text (Rule 15) can
 *     appear in serialized output, even if a profile object was polluted.
 *
 * Pure, deterministic, offline: NO provider calls, NO media generation, NO
 * filesystem access, NO clock reads.
 */

import crypto from "node:crypto";
import { PRELOADED_AGENTS } from "../catalog/agents.js";

export const CREATIVE_IDENTITY_PROFILE_TYPE = "director_creative_identity_profile_v1";
export const CREATIVE_IDENTITY_CONTRACT = "creative_identity_v1";

export const MAX_IDENTITY_VERSION = 100000;
export const MAX_SUB_GENRES = 4;
export const MAX_THEMES = 6;
export const MAX_LANGUAGES = 8;
export const MAX_BEAT_SECONDS = 600;
export const MAX_AVERAGE_SHOT_SECONDS = 120;

/** Fixed craft vocabularies. A profile must choose from these, not invent. */
export const GENRES = Object.freeze([
  "mystery",
  "thriller",
  "mythology",
  "folklore",
  "family_drama",
  "sci_fi",
  "historical",
  "comedy",
  "horror",
  "documentary_essay",
]);

export const THEMES = Object.freeze([
  "justice",
  "memory",
  "inheritance",
  "survival",
  "loyalty",
  "ambition",
  "grief",
  "redemption",
  "curiosity",
  "belonging",
]);

export const PALETTE_STRATEGIES = Object.freeze([
  "high_contrast_noir",
  "warm_amber_naturalist",
  "cool_desaturated",
  "vivid_saturated",
  "monochrome_with_accent",
  "soft_pastel",
]);

export const LIGHTING_STRATEGIES = Object.freeze([
  "single_source_chiaroscuro",
  "overcast_diffuse",
  "golden_hour_backlight",
  "neon_practical",
  "moonlit_blue",
  "studio_three_point",
]);

export const TEXTURE_STRATEGIES = Object.freeze([
  "film_grain_35mm",
  "clean_digital",
  "hand_painted",
  "ink_wash",
  "paper_cutout",
]);

export const ASPECT_RATIOS = Object.freeze(["16:9", "9:16", "1:1"]);

export const CAMERA_LANGUAGES = Object.freeze([
  "locked_off_tripod",
  "slow_dolly",
  "handheld_follow",
  "crane_reveal",
  "orbit",
  "push_in",
]);

export const COMPOSITION_STYLES = Object.freeze([
  "centered_symmetry",
  "rule_of_thirds",
  "negative_space",
  "frame_in_frame",
  "deep_focus_layers",
]);

export const ANIMATION_STYLES = Object.freeze([
  "limited_2d",
  "full_2d",
  "3d_cinematic",
  "motion_comic",
  "stop_motion",
]);

export const CUT_RHYTHMS = Object.freeze(["slow_lingering", "measured", "quick_cutting", "staccato"]);

export const VOICE_INTENTS = Object.freeze([
  "intimate_confession",
  "authoritative_narrator",
  "conversational_guide",
  "urgent_field_report",
]);

export const MUSIC_INTENTS = Object.freeze([
  "sparse_strings",
  "percussive_tension",
  "folk_acoustic",
  "synth_drone",
  "silence_with_stingers",
]);

export const SOUND_DESIGN_INTENTS = Object.freeze([
  "diegetic_realism",
  "heightened_design",
  "minimal_ambience",
  "dense_layering",
]);

export const MIX_INTENTS = Object.freeze([
  "dialogue_forward",
  "balanced_dialogue_music",
  "music_forward",
]);

const AGENT_IDS = new Set(PRELOADED_AGENTS.map(({ id }) => id));
const INTERNAL_AGENT_NAME = new RegExp(
  `\\b(?:${PRELOADED_AGENTS.map(({ name }) => name.toLowerCase()).join("|")})\\b`,
  "i",
);
const SECRET_LIKE =
  /password|api[_ -]?key|bearer\s|vault:\/\/|opaque:\/\/|private[_ -]?key|access[_ -]?token|secret[_ -]?locator|authorization/i;
const KEY_RE = /^[a-z0-9][a-z0-9._-]{2,60}$/;
const PROFILE_ID_RE = /^[0-9a-f]{64}$/;
const LANGUAGE_RE = /^[a-z]{2,3}$/;

/** Fields a revision may change. Scope and identity fields are immutable. */
const MUTABLE_FIELDS = Object.freeze([
  "displayName",
  "genre",
  "visualIdentity",
  "cinematography",
  "characterStyle",
  "editingAndPacing",
  "audioDesign",
  "languages",
]);

/** Strict serialization allowlist (Rule 17). Order is contract. */
const SERIALIZABLE_FIELDS = Object.freeze([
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
]);

function identityError(code) {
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
    throw identityError(code);
  }
}

function cleanText(value, code, max) {
  if (typeof value !== "string") throw identityError(code);
  const normalized = value.trim().replace(/\s+/g, " ");
  if (normalized.length === 0 || normalized.length > max) throw identityError(code);
  if (SECRET_LIKE.test(normalized)) throw identityError("CREATIVE_IDENTITY_SECRET_REJECTED");
  if (INTERNAL_AGENT_NAME.test(normalized)) {
    throw identityError("CREATIVE_IDENTITY_INTERNAL_NAME_REJECTED");
  }
  return normalized;
}

function requireVocabulary(value, vocabulary, code) {
  if (typeof value !== "string" || !vocabulary.includes(value)) throw identityError(code);
  return value;
}

function requireAgentId(agentId) {
  if (typeof agentId !== "string" || !AGENT_IDS.has(agentId)) {
    throw identityError("CREATIVE_IDENTITY_AGENT_INVALID");
  }
  return agentId;
}

function requireKey(value, code) {
  if (typeof value !== "string" || !KEY_RE.test(value)) throw identityError(code);
  if (SECRET_LIKE.test(value)) throw identityError("CREATIVE_IDENTITY_SECRET_REJECTED");
  if (INTERNAL_AGENT_NAME.test(value)) throw identityError("CREATIVE_IDENTITY_INTERNAL_NAME_REJECTED");
  return value;
}

function requireBoundedSeconds(value, code, { min, max }) {
  if (typeof value !== "number" || !Number.isFinite(value)) throw identityError(code);
  if (value < min || value > max) throw identityError(code);
  return value;
}

function requireVersion(value) {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > MAX_IDENTITY_VERSION) {
    throw identityError("CREATIVE_IDENTITY_VERSION_INVALID");
  }
  return value;
}

function requireGenre(value) {
  requirePlainObject(value, "CREATIVE_IDENTITY_GENRE_INVALID");
  const secondaryRaw = value.secondary === undefined || value.secondary === null ? [] : value.secondary;
  if (!Array.isArray(secondaryRaw) || secondaryRaw.length > MAX_SUB_GENRES) {
    throw identityError("CREATIVE_IDENTITY_GENRE_INVALID");
  }
  const primary = requireVocabulary(value.primary, GENRES, "CREATIVE_IDENTITY_GENRE_INVALID");
  const secondary = [];
  for (const entry of secondaryRaw) {
    const genre = requireVocabulary(entry, GENRES, "CREATIVE_IDENTITY_GENRE_INVALID");
    if (genre === primary) throw identityError("CREATIVE_IDENTITY_GENRE_DUPLICATE");
    if (secondary.includes(genre)) throw identityError("CREATIVE_IDENTITY_GENRE_DUPLICATE");
    secondary.push(genre);
  }
  const themesRaw = value.themes === undefined || value.themes === null ? [] : value.themes;
  if (!Array.isArray(themesRaw) || themesRaw.length > MAX_THEMES) {
    throw identityError("CREATIVE_IDENTITY_THEME_INVALID");
  }
  const themes = [];
  for (const entry of themesRaw) {
    const theme = requireVocabulary(entry, THEMES, "CREATIVE_IDENTITY_THEME_INVALID");
    if (themes.includes(theme)) throw identityError("CREATIVE_IDENTITY_THEME_DUPLICATE");
    themes.push(theme);
  }
  return Object.freeze({
    primary,
    secondary: Object.freeze(secondary),
    themes: Object.freeze(themes),
  });
}

function requireVisualIdentity(value) {
  requirePlainObject(value, "CREATIVE_IDENTITY_VISUAL_INVALID");
  return Object.freeze({
    paletteStrategy: requireVocabulary(
      value.paletteStrategy,
      PALETTE_STRATEGIES,
      "CREATIVE_IDENTITY_VISUAL_INVALID",
    ),
    lightingStrategy: requireVocabulary(
      value.lightingStrategy,
      LIGHTING_STRATEGIES,
      "CREATIVE_IDENTITY_VISUAL_INVALID",
    ),
    textureStrategy: requireVocabulary(
      value.textureStrategy,
      TEXTURE_STRATEGIES,
      "CREATIVE_IDENTITY_VISUAL_INVALID",
    ),
  });
}

function requireCinematography(value) {
  requirePlainObject(value, "CREATIVE_IDENTITY_CINEMATOGRAPHY_INVALID");
  return Object.freeze({
    aspectRatio: requireVocabulary(
      value.aspectRatio,
      ASPECT_RATIOS,
      "CREATIVE_IDENTITY_CINEMATOGRAPHY_INVALID",
    ),
    cameraLanguage: requireVocabulary(
      value.cameraLanguage,
      CAMERA_LANGUAGES,
      "CREATIVE_IDENTITY_CINEMATOGRAPHY_INVALID",
    ),
    compositionStyle: requireVocabulary(
      value.compositionStyle,
      COMPOSITION_STYLES,
      "CREATIVE_IDENTITY_CINEMATOGRAPHY_INVALID",
    ),
    averageShotSeconds: requireBoundedSeconds(
      value.averageShotSeconds,
      "CREATIVE_IDENTITY_CINEMATOGRAPHY_INVALID",
      { min: 1, max: MAX_AVERAGE_SHOT_SECONDS },
    ),
  });
}

function requireCharacterStyle(value) {
  requirePlainObject(value, "CREATIVE_IDENTITY_CHARACTER_STYLE_INVALID");
  const note =
    value.designNote === undefined || value.designNote === null
      ? null
      : cleanText(value.designNote, "CREATIVE_IDENTITY_CHARACTER_STYLE_INVALID", 400);
  return Object.freeze({
    animationStyle: requireVocabulary(
      value.animationStyle,
      ANIMATION_STYLES,
      "CREATIVE_IDENTITY_CHARACTER_STYLE_INVALID",
    ),
    silhouettePolicy: cleanText(
      value.silhouettePolicy === undefined ? "distinct_silhouettes" : value.silhouettePolicy,
      "CREATIVE_IDENTITY_CHARACTER_STYLE_INVALID",
      200,
    ),
    designNote: note,
  });
}

function requireEditingAndPacing(value) {
  requirePlainObject(value, "CREATIVE_IDENTITY_PACING_INVALID");
  const beatSeconds = value.beatSeconds;
  requirePlainObject(beatSeconds, "CREATIVE_IDENTITY_PACING_INVALID");
  const minSeconds = requireBoundedSeconds(beatSeconds.minSeconds, "CREATIVE_IDENTITY_PACING_INVALID", {
    min: 1,
    max: MAX_BEAT_SECONDS,
  });
  const maxSeconds = requireBoundedSeconds(beatSeconds.maxSeconds, "CREATIVE_IDENTITY_PACING_INVALID", {
    min: 1,
    max: MAX_BEAT_SECONDS,
  });
  if (minSeconds >= maxSeconds) throw identityError("CREATIVE_IDENTITY_PACING_RANGE_INVALID");
  return Object.freeze({
    cutRhythm: requireVocabulary(value.cutRhythm, CUT_RHYTHMS, "CREATIVE_IDENTITY_PACING_INVALID"),
    beatSeconds: Object.freeze({ minSeconds, maxSeconds }),
  });
}

function requireAudioDesign(value) {
  requirePlainObject(value, "CREATIVE_IDENTITY_AUDIO_INVALID");
  const voiceProfileRef = value.voiceProfileRef;
  requirePlainObject(voiceProfileRef, "CREATIVE_IDENTITY_AUDIO_INVALID");
  if (typeof voiceProfileRef.profileId !== "string") {
    throw identityError("CREATIVE_IDENTITY_AUDIO_INVALID");
  }
  // Secret detection takes precedence over shape so locators are never
  // misclassified as merely malformed ids (defense-in-depth ordering).
  if (SECRET_LIKE.test(voiceProfileRef.profileId)) {
    throw identityError("CREATIVE_IDENTITY_SECRET_REJECTED");
  }
  if (!KEY_RE.test(voiceProfileRef.profileId)) throw identityError("CREATIVE_IDENTITY_AUDIO_INVALID");
  return Object.freeze({
    voiceProfileRef: Object.freeze({ profileId: voiceProfileRef.profileId }),
    voiceIntent: requireVocabulary(value.voiceIntent, VOICE_INTENTS, "CREATIVE_IDENTITY_AUDIO_INVALID"),
    musicIntent: requireVocabulary(value.musicIntent, MUSIC_INTENTS, "CREATIVE_IDENTITY_AUDIO_INVALID"),
    soundDesignIntent: requireVocabulary(
      value.soundDesignIntent,
      SOUND_DESIGN_INTENTS,
      "CREATIVE_IDENTITY_AUDIO_INVALID",
    ),
    mixIntent: requireVocabulary(value.mixIntent, MIX_INTENTS, "CREATIVE_IDENTITY_AUDIO_INVALID"),
  });
}

function requireLanguages(value) {
  if (value === undefined || value === null) return Object.freeze([]);
  if (!Array.isArray(value) || value.length > MAX_LANGUAGES) {
    throw identityError("CREATIVE_IDENTITY_LANGUAGE_INVALID");
  }
  const languages = [];
  for (const entry of value) {
    if (typeof entry !== "string" || !LANGUAGE_RE.test(entry)) {
      throw identityError("CREATIVE_IDENTITY_LANGUAGE_INVALID");
    }
    if (languages.includes(entry)) throw identityError("CREATIVE_IDENTITY_LANGUAGE_DUPLICATE");
    languages.push(entry);
  }
  return Object.freeze(languages);
}

function requirePreviousProfileId(value) {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string" || !PROFILE_ID_RE.test(value)) {
    throw identityError("CREATIVE_IDENTITY_PREVIOUS_INVALID");
  }
  return value;
}

function buildProfile(input) {
  requirePlainObject(input, "CREATIVE_IDENTITY_PROFILE_INVALID");
  const profile = {
    profileType: CREATIVE_IDENTITY_PROFILE_TYPE,
    contract: CREATIVE_IDENTITY_CONTRACT,
    id: null,
    agentId: requireAgentId(input.agentId),
    profileKey: requireKey(input.profileKey, "CREATIVE_IDENTITY_PROFILE_KEY_INVALID"),
    displayName: cleanText(input.displayName, "CREATIVE_IDENTITY_DISPLAY_NAME_INVALID", 80),
    version: input.version === undefined ? 1 : requireVersion(input.version),
    previousProfileId: requirePreviousProfileId(input.previousProfileId),
    genre: requireGenre(input.genre),
    visualIdentity: requireVisualIdentity(input.visualIdentity),
    cinematography: requireCinematography(input.cinematography),
    characterStyle: requireCharacterStyle(input.characterStyle),
    editingAndPacing: requireEditingAndPacing(input.editingAndPacing),
    audioDesign: requireAudioDesign(input.audioDesign),
    languages: requireLanguages(input.languages),
  };
  profile.id = computeCreativeIdentityId(profile);
  return deepFreeze(profile);
}

// ---------------------------------------------------------------------------
// Identity: recomputed content hash (never trusted from input)
// ---------------------------------------------------------------------------

/**
 * Deterministic profile identity: SHA-256 over the canonical profile content
 * excluding the id field itself. Identical inputs produce identical ids.
 */
export function computeCreativeIdentityId(profile) {
  requirePlainObject(profile, "CREATIVE_IDENTITY_PROFILE_INVALID");
  const { id: _ignored, ...content } = profile;
  return stableId(content);
}

/**
 * Integrity gate: recompute the id and compare. Returns a truthful verdict — it
 * never repairs or re-stamps a mutated profile.
 */
export function verifyCreativeIdentityIntegrity(profile) {
  requirePlainObject(profile, "CREATIVE_IDENTITY_PROFILE_INVALID");
  if (profile.profileType !== CREATIVE_IDENTITY_PROFILE_TYPE) {
    return { intact: false, expectedId: null, reason: "CREATIVE_IDENTITY_TYPE_MISMATCH" };
  }
  const expectedId = computeCreativeIdentityId(profile);
  if (profile.id !== expectedId) {
    return { intact: false, expectedId, reason: "CREATIVE_IDENTITY_ID_MISMATCH" };
  }
  return { intact: true, expectedId, reason: null };
}

/**
 * Tamper detection between two profiles: the top-level fields whose values
 * differ, in contract order, plus "id" when the candidate's recomputed identity
 * no longer matches its stamped id.
 */
export function detectCreativeIdentityTampering(originalProfile, candidateProfile) {
  requirePlainObject(originalProfile, "CREATIVE_IDENTITY_PROFILE_INVALID");
  requirePlainObject(candidateProfile, "CREATIVE_IDENTITY_PROFILE_INVALID");
  const changed = [];
  for (const field of SERIALIZABLE_FIELDS) {
    // "id" is content-derived, so it is reported only via the integrity gate.
    if (field === "id") continue;
    if (JSON.stringify(originalProfile[field]) !== JSON.stringify(candidateProfile[field])) {
      changed.push(field);
    }
  }
  const integrity = verifyCreativeIdentityIntegrity(candidateProfile);
  if (!integrity.intact && !changed.includes("id")) changed.push("id");
  return Object.freeze(changed);
}

// ---------------------------------------------------------------------------
// Lifecycle: create → revise (append-only, versioned)
// ---------------------------------------------------------------------------

/** Creates a v1 creative-identity profile for exactly one registered Director. */
export function createCreativeIdentityProfile(input) {
  return buildProfile(input);
}

/**
 * Produces the NEXT version of a profile. Only mutable craft fields may change;
 * scope and identity fields fail closed. The new profile links to its
 * predecessor via previousProfileId — history is never rewritten.
 */
export function reviseCreativeIdentityProfile(profile, changes) {
  requirePlainObject(profile, "CREATIVE_IDENTITY_PROFILE_INVALID");
  requirePlainObject(changes, "CREATIVE_IDENTITY_REVISION_INVALID");
  const integrity = verifyCreativeIdentityIntegrity(profile);
  if (!integrity.intact) throw identityError(integrity.reason);
  if (profile.version >= MAX_IDENTITY_VERSION) {
    throw identityError("CREATIVE_IDENTITY_VERSION_LIMIT");
  }
  for (const key of Object.keys(changes)) {
    if (!MUTABLE_FIELDS.includes(key)) throw identityError("CREATIVE_IDENTITY_FIELD_IMMUTABLE");
  }
  return buildProfile({
    ...profile,
    ...changes,
    version: profile.version + 1,
    previousProfileId: profile.id,
    id: undefined,
  });
}

// ---------------------------------------------------------------------------
// Director isolation
// ---------------------------------------------------------------------------

/**
 * Cross-Director isolation gate. Two profiles from different Directors can
 * never be compared into shared state, merged, or used as a fallback for one
 * another — access DENYs.
 */
export function assertSameDirectorIdentity(profileA, profileB) {
  requirePlainObject(profileA, "CREATIVE_IDENTITY_PROFILE_INVALID");
  requirePlainObject(profileB, "CREATIVE_IDENTITY_PROFILE_INVALID");
  if (profileA.agentId !== profileB.agentId) {
    throw identityError("CREATIVE_IDENTITY_ISOLATION_VIOLATION");
  }
  return true;
}

/**
 * Scoped read gate: a profile may only be read by the Director that owns it.
 * A mismatch (including a non-registered requesting Director) DENYs instead of
 * falling back to any other Director's creative identity.
 */
export function readCreativeIdentityForDirector(profile, requestingAgentId) {
  requirePlainObject(profile, "CREATIVE_IDENTITY_PROFILE_INVALID");
  const requester = requireAgentId(requestingAgentId);
  if (profile.agentId !== requester) {
    throw identityError("CREATIVE_IDENTITY_ISOLATION_VIOLATION");
  }
  const integrity = verifyCreativeIdentityIntegrity(profile);
  if (!integrity.intact) throw identityError(integrity.reason);
  return profile;
}

// ---------------------------------------------------------------------------
// Serialization: strict allowlist (Rule 17)
// ---------------------------------------------------------------------------

/**
 * Emits ONLY the allowlisted fields, in contract order, deep-frozen. Fields
 * outside the allowlist can never appear in serialized output, even if the
 * profile object was polluted with extra keys after creation.
 */
export function serializeCreativeIdentityProfile(profile) {
  requirePlainObject(profile, "CREATIVE_IDENTITY_PROFILE_INVALID");
  const output = {};
  for (const field of SERIALIZABLE_FIELDS) {
    output[field] = profile[field] === undefined ? null : profile[field];
  }
  return deepFreeze(output);
}

export default createCreativeIdentityProfile;
