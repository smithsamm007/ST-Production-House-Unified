/**
 * ST Production House — Character Identity Reference Sets & Persistent World/Story
 * Continuity Binder (Blueprint §19.3, §19.8 M3, Gaps G6 & G7).
 *
 * Pure, deterministic, offline domain contract. No filesystem/network access.
 *
 * Guarantees:
 *   1. Cross-Director isolation (AGENTS.md Rule 5 / Blueprint §19.8 M8): world
 *      bibles, character records, reference artifacts, and scenes MUST belong
 *      to the exact same registered Director.
 *   2. Honest verification derivation: reference assets carry VERIFIED only
 *      when bound to a VERIFIED artifact descriptor (`sha256:<hex>`). Unchecked
 *      scene runs stay `UNVERIFIED` until real frame comparisons run.
 *   3. Cross-scene consistency gate (M3): verifies that recurring characters
 *      keep identical reference asset hashes across scenes unless explicitly
 *      revised and detects drift honestly.
 *   4. Rules 15 & 17: rejects internal Director names and secrets in free text;
 *      exposes allowlisted DTOs only.
 */

import crypto from "node:crypto";
import { PRELOADED_AGENTS } from "../catalog/agents.js";
import { verifyCharacterIntegrity } from "./characterContinuity.js";

export const CHARACTER_REFERENCE_TYPES = Object.freeze([
  "turnaround_sheet",
  "key_pose",
  "expression_sheet",
  "outfit_reference",
]);

export const CONSISTENCY_VERDICTS = Object.freeze([
  "VERIFIED",
  "DRIFT_DETECTED",
  "UNVERIFIED",
]);

const REF_TYPE_SET = new Set(CHARACTER_REFERENCE_TYPES);
const VERDICT_SET = new Set(CONSISTENCY_VERDICTS);
const AGENT_IDS = new Set(PRELOADED_AGENTS.map(({ id }) => id));
const KEY_RE = /^[a-z0-9][a-z0-9._-]{2,60}$/;
const SHA256_RE = /^[0-9a-f]{64}$/;
const COLOR_TOKEN_RE = /^(?:#[0-9a-f]{6}|[a-z][a-z0-9_-]{1,31})$/i;
const INTERNAL_AGENT_NAME = new RegExp(
  `\\b(?:${PRELOADED_AGENTS.map(({ name }) => name.toLowerCase()).join("|")})\\b`,
  "i"
);
const SECRET_LIKE =
  /password|api[_ -]?key|bearer\s|vault:\/\/|opaque:\/\/|private[_ -]?key|access[_ -]?token|secret[_ -]?locator|authorization/i;

function continuityError(code, httpStatus = 400) {
  const err = new Error(code);
  err.code = code;
  err.httpStatus = httpStatus;
  return err;
}

function stableHash(obj) {
  return crypto.createHash("sha256").update(JSON.stringify(obj)).digest("hex");
}

function requirePlainObject(value, code) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw continuityError(code);
  }
}

export function isValidContinuityDirectorId(agentId) {
  return typeof agentId === "string" && AGENT_IDS.has(agentId);
}

function requireDirectorId(agentId) {
  if (!isValidContinuityDirectorId(agentId)) {
    throw continuityError("CONTINUITY_DIRECTOR_INVALID");
  }
  return agentId;
}

function cleanText(value, code, maxLen) {
  if (typeof value !== "string") throw continuityError(code);
  const normalized = value.trim().replace(/\s+/g, " ");
  if (normalized.length === 0 || normalized.length > maxLen) throw continuityError(code);
  if (SECRET_LIKE.test(normalized)) throw continuityError("CONTINUITY_SECRET_REJECTED");
  if (INTERNAL_AGENT_NAME.test(normalized)) throw continuityError("CONTINUITY_INTERNAL_NAME_REJECTED");
  return normalized;
}

function cleanKey(value, code) {
  if (typeof value !== "string" || !KEY_RE.test(value)) throw continuityError(code);
  if (SECRET_LIKE.test(value)) throw continuityError("CONTINUITY_SECRET_REJECTED");
  if (INTERNAL_AGENT_NAME.test(value)) throw continuityError("CONTINUITY_INTERNAL_NAME_REJECTED");
  return value;
}

function normalizeSha256(value, code) {
  if (typeof value !== "string") throw continuityError(code);
  const stripped = value.startsWith("sha256:") ? value.slice(7) : value;
  const lower = stripped.toLowerCase();
  if (!SHA256_RE.test(lower)) throw continuityError(code);
  return lower;
}

/**
 * G7: Build an immutable, content-hashed world continuity version for one Director.
 */
export function createWorldBibleVersion({
  agentId,
  worldKey,
  universeName,
  settingSummary,
  canonicalRules = [],
  timelineEpoch = null,
  previousVersion = null,
}) {
  const validAgentId = requireDirectorId(agentId);
  const validWorldKey = cleanKey(worldKey, "CONTINUITY_WORLD_KEY_INVALID");
  const validUniverseName = cleanText(universeName, "CONTINUITY_UNIVERSE_NAME_INVALID", 120);
  const validSetting = cleanText(settingSummary, "CONTINUITY_SETTING_INVALID", 1200);

  if (!Array.isArray(canonicalRules) || canonicalRules.length > 40) {
    throw continuityError("CONTINUITY_RULES_INVALID");
  }
  const rules = canonicalRules.map((rule) => cleanText(rule, "CONTINUITY_RULE_ENTRY_INVALID", 240));

  const validEpoch =
    timelineEpoch === undefined || timelineEpoch === null || timelineEpoch === ""
      ? null
      : cleanText(timelineEpoch, "CONTINUITY_EPOCH_INVALID", 120);

  let version = 1;
  let previousVersionId = null;
  if (previousVersion !== null && previousVersion !== undefined) {
    requirePlainObject(previousVersion, "CONTINUITY_PREVIOUS_VERSION_INVALID");
    if (previousVersion.directorId !== validAgentId && previousVersion.agentId !== validAgentId) {
      throw continuityError("CONTINUITY_DIRECTOR_ISOLATION_VIOLATION", 403);
    }
    if ((previousVersion.worldKey ?? previousVersion.world_key) !== validWorldKey) {
      throw continuityError("CONTINUITY_WORLD_KEY_MISMATCH");
    }
    const prevVer = Number(previousVersion.version);
    if (!Number.isInteger(prevVer) || prevVer < 1) {
      throw continuityError("CONTINUITY_PREVIOUS_VERSION_INVALID");
    }
    version = prevVer + 1;
    previousVersionId = previousVersion.id ?? null;
  }

  const core = {
    directorId: validAgentId,
    worldKey: validWorldKey,
    universeName: validUniverseName,
    settingSummary: validSetting,
    canonicalRules: Object.freeze(rules),
    timelineEpoch: validEpoch,
    version,
    previousVersionId,
  };
  const contentSha256 = stableHash(core);

  return Object.freeze({
    ...core,
    contentSha256,
  });
}

/**
 * G6: Bind a versioned S-M31 character record to a real reference image/sheet descriptor.
 */
export function createCharacterReferenceBinding({
  characterRecord,
  referenceType = "turnaround_sheet",
  referenceArtifactDescriptor,
  appearanceAnchor = null,
  wardrobeAnchor = null,
  paletteTokens = [],
}) {
  requirePlainObject(characterRecord, "CONTINUITY_CHARACTER_RECORD_INVALID");
  const integrity = verifyCharacterIntegrity(characterRecord);
  if (!integrity.intact) {
    throw continuityError(integrity.reason || "CHARACTER_INTEGRITY_FAILED");
  }
  const directorId = requireDirectorId(characterRecord.agentId);

  if (!REF_TYPE_SET.has(referenceType)) {
    throw continuityError("CONTINUITY_REFERENCE_TYPE_INVALID");
  }

  requirePlainObject(referenceArtifactDescriptor, "CONTINUITY_REFERENCE_DESCRIPTOR_INVALID");
  const producerAgentId = referenceArtifactDescriptor.producer?.agentId ?? null;
  if (producerAgentId !== directorId) {
    throw continuityError("CONTINUITY_DIRECTOR_ISOLATION_VIOLATION", 403);
  }
  const referenceArtifactSha256 = normalizeSha256(
    referenceArtifactDescriptor.contentSha256 ?? referenceArtifactDescriptor.artifactRef,
    "CONTINUITY_REFERENCE_SHA256_INVALID"
  );
  const referenceVerification =
    referenceArtifactDescriptor.verificationState === "VERIFIED" ? "VERIFIED" : "UNVERIFIED";

  const derivedAppearance = appearanceAnchor ?? characterRecord.appearance;
  const validAppearance = cleanText(derivedAppearance, "CONTINUITY_APPEARANCE_REQUIRED", 600);
  const validWardrobe =
    (wardrobeAnchor ?? characterRecord.wardrobe)
      ? cleanText(wardrobeAnchor ?? characterRecord.wardrobe, "CONTINUITY_WARDROBE_INVALID", 300)
      : null;

  if (!Array.isArray(paletteTokens) || paletteTokens.length > 12) {
    throw continuityError("CONTINUITY_PALETTE_INVALID");
  }
  const cleanPalette = paletteTokens.map((token) => {
    if (typeof token !== "string" || !COLOR_TOKEN_RE.test(token.trim())) {
      throw continuityError("CONTINUITY_PALETTE_TOKEN_INVALID");
    }
    return token.trim().toLowerCase();
  });

  const payload = {
    directorId,
    characterKey: characterRecord.characterKey,
    displayName: characterRecord.displayName,
    characterRecordId: characterRecord.id,
    characterVersion: characterRecord.version,
    referenceType,
    referenceArtifactSha256,
    referenceVerification,
    appearanceAnchor: validAppearance,
    wardrobeAnchor: validWardrobe,
    paletteTokens: Object.freeze(cleanPalette),
  };

  return Object.freeze({
    ...payload,
    continuitySha256: stableHash(payload),
  });
}

/**
 * G6+G7: Bind world bible + character reference sets into a specific visual scene.
 * Enforces cross-Director isolation across every bound object and computes a
 * deterministic anchor manifest + binding SHA-256 for downstream M3 checks.
 */
export function bindCharactersAndWorldToScene({
  agentId,
  productionRunId,
  sceneId,
  scenePlanRef,
  visualRequest = null,
  worldBible,
  characterReferences = [],
}) {
  const directorId = requireDirectorId(agentId);
  const validRunId = cleanKey(productionRunId, "CONTINUITY_RUN_ID_INVALID");
  const validSceneId = cleanKey(sceneId, "CONTINUITY_SCENE_ID_INVALID");
  const validScenePlanRef = cleanKey(scenePlanRef, "CONTINUITY_SCENE_PLAN_REF_INVALID");

  requirePlainObject(worldBible, "CONTINUITY_WORLD_BIBLE_REQUIRED");
  const worldDirector = worldBible.directorId ?? worldBible.agentId;
  if (worldDirector !== directorId) {
    throw continuityError("CONTINUITY_DIRECTOR_ISOLATION_VIOLATION", 403);
  }
  const worldHash = normalizeSha256(
    worldBible.contentSha256 ?? worldBible.content_sha256,
    "CONTINUITY_WORLD_HASH_INVALID"
  );

  let visualRequestId = null;
  if (visualRequest !== null && visualRequest !== undefined) {
    requirePlainObject(visualRequest, "CONTINUITY_VISUAL_REQUEST_INVALID");
    if (visualRequest.agentId && visualRequest.agentId !== directorId) {
      throw continuityError("CONTINUITY_DIRECTOR_ISOLATION_VIOLATION", 403);
    }
    if (visualRequest.id) {
      visualRequestId = normalizeSha256(visualRequest.id, "CONTINUITY_VISUAL_REQUEST_INVALID");
    }
  }

  if (!Array.isArray(characterReferences) || characterReferences.length === 0 || characterReferences.length > 16) {
    throw continuityError("CONTINUITY_CHARACTER_REFS_REQUIRED");
  }

  const seenCharKeys = new Set();
  const normalizedRefs = characterReferences.map((ref) => {
    requirePlainObject(ref, "CONTINUITY_CHARACTER_REF_INVALID");
    const refDirector = ref.directorId ?? ref.director_id ?? ref.agentId;
    if (refDirector !== directorId) {
      throw continuityError("CONTINUITY_DIRECTOR_ISOLATION_VIOLATION", 403);
    }
    const characterKey = cleanKey(ref.characterKey ?? ref.character_key, "CONTINUITY_CHARACTER_KEY_INVALID");
    const referenceArtifactSha256 = normalizeSha256(
      ref.referenceArtifactSha256 ?? ref.reference_artifact_sha256,
      "CONTINUITY_REFERENCE_SHA256_INVALID"
    );
    const continuitySha256 = normalizeSha256(
      ref.continuitySha256 ?? ref.continuity_sha256,
      "CONTINUITY_HASH_INVALID"
    );
    const composite = `${characterKey}:${ref.referenceType ?? ref.reference_type ?? "turnaround_sheet"}`;
    if (seenCharKeys.has(composite)) {
      throw continuityError("CONTINUITY_DUPLICATE_CHARACTER_BINDING");
    }
    seenCharKeys.add(composite);
    return Object.freeze({
      id: ref.id ?? null,
      characterKey,
      characterVersion: Number(ref.characterVersion ?? ref.character_version ?? 1),
      referenceType: ref.referenceType ?? ref.reference_type ?? "turnaround_sheet",
      referenceArtifactSha256,
      referenceVerification: ref.referenceVerification ?? ref.reference_verification ?? "UNVERIFIED",
      continuitySha256,
      appearanceAnchor: ref.appearanceAnchor ?? ref.appearance_anchor ?? "",
      paletteTokens: Array.isArray(ref.paletteTokens ?? ref.palette_tokens)
        ? [...(ref.paletteTokens ?? ref.palette_tokens)]
        : [],
    });
  });

  const anchorManifest = Object.freeze({
    directorId,
    productionRunId: validRunId,
    sceneId: validSceneId,
    scenePlanRef: validScenePlanRef,
    visualRequestId,
    worldKey: worldBible.worldKey ?? worldBible.world_key,
    worldVersion: Number(worldBible.version),
    worldContentSha256: worldHash,
    characters: Object.freeze(normalizedRefs),
  });

  const bindingSha256 = stableHash(anchorManifest);

  return Object.freeze({
    directorId,
    productionRunId: validRunId,
    sceneId: validSceneId,
    scenePlanRef: validScenePlanRef,
    visualRequestId,
    worldContinuityId: worldBible.id ?? null,
    characterRefIds: Object.freeze(normalizedRefs.map((r) => r.id).filter(Boolean)),
    anchorManifest,
    bindingSha256,
    // Binding alone proves anchoring, NOT post-render visual frame matching!
    // Post-render comparison promotes to VERIFIED or flags DRIFT_DETECTED.
    consistencyVerdict: "UNVERIFIED",
    driftNotes: null,
  });
}

/**
 * M3 Continuity Gate: evaluates consistency across scenes of a production run.
 *   1. Every scene must belong to the same Director & run.
 *   2. A recurring `characterKey` must keep the exact same reference artifact hash
 *      across scenes in the run (otherwise `M3_CHARACTER_REFERENCE_DRIFT`).
 *   3. Every bound reference artifact must be `VERIFIED`.
 *   4. Only verified `frameChecks` (`verdict: "VERIFIED"`, measured by real frame
 *      comparison) allow `verdict: "VERIFIED"`; missing frame comparisons keep
 *      overall verdict honestly `"UNVERIFIED"`.
 */
export function evaluateEpisodeCharacterContinuity({
  agentId,
  productionRunId,
  sceneBindings = [],
  frameChecks = [],
}) {
  const directorId = requireDirectorId(agentId);
  const validRunId = cleanKey(productionRunId, "CONTINUITY_RUN_ID_INVALID");
  if (!Array.isArray(sceneBindings) || sceneBindings.length === 0) {
    return Object.freeze({
      directorId,
      productionRunId: validRunId,
      passed: false,
      verdict: "UNVERIFIED",
      reasonCode: "M3_NO_SCENE_BINDINGS",
      sceneCount: 0,
      driftFindings: Object.freeze([]),
    });
  }

  const charBaseline = new Map();
  const driftFindings = [];
  let unverifiedRefs = 0;

  for (const binding of sceneBindings) {
    if ((binding.directorId ?? binding.director_id) !== directorId) {
      throw continuityError("CONTINUITY_DIRECTOR_ISOLATION_VIOLATION", 403);
    }
    if ((binding.productionRunId ?? binding.production_run_id) !== validRunId) {
      throw continuityError("CONTINUITY_RUN_ID_MISMATCH");
    }
    const manifest = binding.anchorManifest ?? binding.anchor_manifest;
    const chars = Array.isArray(manifest?.characters) ? manifest.characters : [];
    const sceneId = binding.sceneId ?? binding.scene_id;
    for (const char of chars) {
      if (char.referenceVerification !== "VERIFIED") {
        unverifiedRefs += 1;
      }
      const baselineKey = `${char.characterKey}:${char.referenceType}`;
      const existing = charBaseline.get(baselineKey);
      if (!existing) {
        charBaseline.set(baselineKey, {
          characterKey: char.characterKey,
          referenceType: char.referenceType,
          referenceArtifactSha256: char.referenceArtifactSha256,
          sceneId,
        });
      } else if (existing.referenceArtifactSha256 !== char.referenceArtifactSha256) {
        driftFindings.push(
          Object.freeze({
            code: "M3_CHARACTER_REFERENCE_DRIFT",
            characterKey: char.characterKey,
            referenceType: char.referenceType,
            baselineSceneId: existing.sceneId,
            driftedSceneId: sceneId,
          })
        );
      }
    }
  }

  const sceneIds = new Set(sceneBindings.map((b) => b.sceneId ?? b.scene_id));
  const checkByScene = new Map();
  for (const check of Array.isArray(frameChecks) ? frameChecks : []) {
    requirePlainObject(check, "M3_FRAME_CHECK_INVALID");
    if (!VERDICT_SET.has(check.verdict)) {
      throw continuityError("M3_FRAME_CHECK_VERDICT_INVALID");
    }
    if (check.verdict === "DRIFT_DETECTED") {
      driftFindings.push(
        Object.freeze({
          code: "M3_FRAME_APPEARANCE_DRIFT",
          sceneId: check.sceneId,
          note: check.note ? cleanText(check.note, "M3_FRAME_CHECK_NOTE_INVALID", 200) : "Visual drift detected",
        })
      );
    }
    checkByScene.set(check.sceneId, check.verdict);
  }

  if (driftFindings.length > 0) {
    return Object.freeze({
      directorId,
      productionRunId: validRunId,
      passed: false,
      verdict: "DRIFT_DETECTED",
      reasonCode: driftFindings[0].code,
      sceneCount: sceneBindings.length,
      driftFindings: Object.freeze(driftFindings),
    });
  }

  if (unverifiedRefs > 0) {
    return Object.freeze({
      directorId,
      productionRunId: validRunId,
      passed: false,
      verdict: "UNVERIFIED",
      reasonCode: "M3_UNVERIFIED_REFERENCE_ASSET",
      sceneCount: sceneBindings.length,
      driftFindings: Object.freeze([]),
    });
  }

  const allScenesChecked = [...sceneIds].every((id) => checkByScene.get(id) === "VERIFIED");
  if (!allScenesChecked) {
    return Object.freeze({
      directorId,
      productionRunId: validRunId,
      passed: false,
      verdict: "UNVERIFIED",
      reasonCode: "M3_FRAME_COMPARISON_PENDING",
      sceneCount: sceneBindings.length,
      driftFindings: Object.freeze([]),
    });
  }

  return Object.freeze({
    directorId,
    productionRunId: validRunId,
    passed: true,
    verdict: "VERIFIED",
    reasonCode: "M3_CONTINUITY_VERIFIED",
    sceneCount: sceneBindings.length,
    driftFindings: Object.freeze([]),
  });
}

export function toSafeWorldBibleDto(row) {
  if (!row || typeof row !== "object") return null;
  return Object.freeze({
    id: row.id ?? null,
    ownerId: row.owner_id ?? row.ownerId,
    directorId: row.director_id ?? row.directorId,
    worldKey: row.world_key ?? row.worldKey,
    universeName: row.universe_name ?? row.universeName,
    settingSummary: row.setting_summary ?? row.settingSummary,
    canonicalRules: Array.isArray(row.canonical_rules ?? row.canonicalRules)
      ? row.canonical_rules ?? row.canonicalRules
      : [],
    timelineEpoch: row.timeline_epoch ?? row.timelineEpoch ?? null,
    version: Number(row.version),
    previousVersionId: row.previous_version_id ?? row.previousVersionId ?? null,
    contentSha256: row.content_sha256 ?? row.contentSha256,
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : null,
  });
}

export function toSafeCharacterReferenceDto(row) {
  if (!row || typeof row !== "object") return null;
  return Object.freeze({
    id: row.id ?? null,
    ownerId: row.owner_id ?? row.ownerId,
    directorId: row.director_id ?? row.directorId,
    characterKey: row.character_key ?? row.characterKey,
    displayName: row.display_name ?? row.displayName,
    characterRecordId: row.character_record_id ?? row.characterRecordId,
    characterVersion: Number(row.character_version ?? row.characterVersion),
    referenceType: row.reference_type ?? row.referenceType,
    referenceArtifactSha256: row.reference_artifact_sha256 ?? row.referenceArtifactSha256,
    referenceVerification: row.reference_verification ?? row.referenceVerification,
    appearanceAnchor: row.appearance_anchor ?? row.appearanceAnchor,
    wardrobeAnchor: row.wardrobe_anchor ?? row.wardrobeAnchor ?? null,
    paletteTokens: Array.isArray(row.palette_tokens ?? row.paletteTokens)
      ? row.palette_tokens ?? row.paletteTokens
      : [],
    continuitySha256: row.continuity_sha256 ?? row.continuitySha256,
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : null,
  });
}

export function toSafeSceneContinuityBindingDto(row) {
  if (!row || typeof row !== "object") return null;
  return Object.freeze({
    id: row.id ?? null,
    ownerId: row.owner_id ?? row.ownerId,
    directorId: row.director_id ?? row.directorId,
    productionRunId: row.production_run_id ?? row.productionRunId,
    sceneId: row.scene_id ?? row.sceneId,
    scenePlanRef: row.scene_plan_ref ?? row.scenePlanRef,
    visualRequestId: row.visual_request_id ?? row.visualRequestId ?? null,
    worldContinuityId: row.world_continuity_id ?? row.worldContinuityId,
    characterRefIds: Array.isArray(row.character_ref_ids ?? row.characterRefIds)
      ? row.character_ref_ids ?? row.characterRefIds
      : [],
    anchorManifest: row.anchor_manifest ?? row.anchorManifest ?? {},
    bindingSha256: row.binding_sha256 ?? row.bindingSha256,
    consistencyVerdict: row.consistency_verdict ?? row.consistencyVerdict,
    driftNotes: row.drift_notes ?? row.driftNotes ?? null,
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : null,
  });
}
