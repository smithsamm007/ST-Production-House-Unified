/**
 * ST Production House — Multi-Language Localization & Sibling Package Planner (G9, §6.1).
 *
 * Enforces:
 *   - Canonical language codes only; ambiguous labels like "Hinglish" or "mix" fail
 *     closed with `LOCALIZATION_LANGUAGE_AMBIGUOUS`.
 *   - Sibling target language cannot match source language (`LOCALIZATION_SAME_LANGUAGE_REJECTED`).
 *   - Sibling packages NEVER overwrite source-language artifacts (`overwritesSourceArtifact: false`).
 *   - Packaging `'verified'` requires both `scriptAdaptationStatus === 'verified'` and
 *     `dubbingStatus === 'verified'` (`LOCALIZATION_PACKAGING_PREREQUISITE_FAILED`).
 *   - Deterministic SHA-256 package fingerprint & strict Rule 15/17 safety checks.
 */

import crypto from "node:crypto";
import { PRELOADED_AGENTS } from "../catalog/agents.js";

export const SUPPORTED_LOCALIZATION_LANGUAGES = Object.freeze([
  "en",
  "hi",
  "es",
  "fr",
  "de",
  "ja",
  "ko",
  "pt",
  "ar",
  "zh-hans",
]);

export const LOCALIZATION_STAGE_STATUSES = Object.freeze(["planned", "ready", "verified"]);
export const SUBTITLE_FORMATS = Object.freeze(["srt", "vtt"]);

const LANG_SET = new Set(SUPPORTED_LOCALIZATION_LANGUAGES);
const STAGE_SET = new Set(LOCALIZATION_STAGE_STATUSES);
const SUB_SET = new Set(SUBTITLE_FORMATS);
const AGENT_ID_SET = new Set(PRELOADED_AGENTS.map((a) => a.id));
const KEY_RE = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{1,79}$/;
const SHA256_RE = /^[0-9a-f]{64}$/;
const INTERNAL_AGENT_NAME_RE = new RegExp(
  `\\b(?:${PRELOADED_AGENTS.map(({ name }) => name.toLowerCase()).join("|")})\\b`,
  "i"
);
const SECRET_LIKE_RE =
  /(?:password|api[_ -]?key|bearer\s|vault:\/\/|opaque:\/\/|private[_ -]?key|access[_ -]?token|secret[_ -]?locator|ghp_[a-zA-Z0-9]+|sk-[a-zA-Z0-9]+)/i;

export function localizationError(code, httpStatus = 400) {
  const err = new Error(code);
  err.code = code;
  err.httpStatus = httpStatus;
  return err;
}

function isPlainObject(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function scanSafety(value, field) {
  if (typeof value === "string") {
    if (SECRET_LIKE_RE.test(value)) throw localizationError(`LOCALIZATION_SECRET_REJECTED:${field}`, 422);
    if (INTERNAL_AGENT_NAME_RE.test(value)) {
      throw localizationError(`LOCALIZATION_INTERNAL_NAME_REJECTED:${field}`, 422);
    }
  }
}

export function isValidLocalizationDirectorId(directorId) {
  return typeof directorId === "string" && AGENT_ID_SET.has(directorId.trim());
}

function normalizeLanguage(raw, field) {
  if (typeof raw !== "string" || !raw.trim()) {
    throw localizationError(`LOCALIZATION_${field.toUpperCase()}_INVALID`, 400);
  }
  const lower = raw.trim().toLowerCase();
  if (/hinglish|mix|hybrid|spanglish/i.test(lower)) {
    throw localizationError("LOCALIZATION_LANGUAGE_AMBIGUOUS", 400);
  }
  if (!LANG_SET.has(lower)) {
    throw localizationError(`LOCALIZATION_UNSUPPORTED_LANGUAGE:${lower}`, 400);
  }
  return lower;
}

export function planSiblingLocalizationPackage(input) {
  if (!isPlainObject(input)) throw localizationError("LOCALIZATION_PAYLOAD_INVALID", 400);
  const allowed = new Set([
    "directorId",
    "sourceReleaseId",
    "sourceLanguage",
    "targetLanguage",
    "localizedTitle",
    "localizedDisclosure",
    "voiceProfileRef",
    "subtitleFormat",
    "scriptAdaptationStatus",
    "dubbingStatus",
    "packagingStatus",
    "sourceArtifactSha256",
  ]);
  for (const key of Object.keys(input)) {
    if (!allowed.has(key)) throw localizationError(`LOCALIZATION_UNKNOWN_FIELD:${key}`, 400);
  }

  if (!isValidLocalizationDirectorId(input.directorId)) {
    throw localizationError("LOCALIZATION_DIRECTOR_ID_INVALID", 400);
  }
  const directorId = input.directorId.trim();

  if (typeof input.sourceReleaseId !== "string" || !KEY_RE.test(input.sourceReleaseId.trim())) {
    throw localizationError("LOCALIZATION_RELEASE_ID_INVALID", 400);
  }
  const sourceReleaseId = input.sourceReleaseId.trim();
  scanSafety(sourceReleaseId, "sourceReleaseId");

  const sourceLanguage = normalizeLanguage(input.sourceLanguage ?? "en", "source_language");
  const targetLanguage = normalizeLanguage(input.targetLanguage, "target_language");
  if (sourceLanguage === targetLanguage) {
    throw localizationError("LOCALIZATION_SAME_LANGUAGE_REJECTED", 400);
  }

  if (typeof input.localizedTitle !== "string") {
    throw localizationError("LOCALIZATION_TITLE_INVALID", 400);
  }
  const localizedTitle = input.localizedTitle.trim().replace(/\s+/g, " ");
  if (localizedTitle.length < 2 || localizedTitle.length > 200) {
    throw localizationError("LOCALIZATION_TITLE_INVALID", 400);
  }
  scanSafety(localizedTitle, "localizedTitle");

  let localizedDisclosure = null;
  if (input.localizedDisclosure !== undefined && input.localizedDisclosure !== null && input.localizedDisclosure !== "") {
    if (typeof input.localizedDisclosure !== "string") {
      throw localizationError("LOCALIZATION_DISCLOSURE_INVALID", 400);
    }
    localizedDisclosure = input.localizedDisclosure.trim().replace(/\s+/g, " ");
    if (localizedDisclosure.length > 500) throw localizationError("LOCALIZATION_DISCLOSURE_INVALID", 400);
    scanSafety(localizedDisclosure, "localizedDisclosure");
  }

  const voiceProfileRef =
    input.voiceProfileRef && typeof input.voiceProfileRef === "string" && input.voiceProfileRef.trim()
      ? input.voiceProfileRef.trim()
      : `${directorId}-voice-${targetLanguage}`;
  if (!KEY_RE.test(voiceProfileRef)) {
    throw localizationError("LOCALIZATION_VOICE_PROFILE_INVALID", 400);
  }
  scanSafety(voiceProfileRef, "voiceProfileRef");

  const subtitleFormat = String(input.subtitleFormat ?? "srt").trim().toLowerCase();
  if (!SUB_SET.has(subtitleFormat)) {
    throw localizationError("LOCALIZATION_SUBTITLE_FORMAT_INVALID", 400);
  }

  const scriptAdaptationStatus = String(input.scriptAdaptationStatus ?? "planned").trim().toLowerCase();
  const dubbingStatus = String(input.dubbingStatus ?? "planned").trim().toLowerCase();
  const packagingStatus = String(input.packagingStatus ?? "planned").trim().toLowerCase();
  if (
    !STAGE_SET.has(scriptAdaptationStatus) ||
    !STAGE_SET.has(dubbingStatus) ||
    !STAGE_SET.has(packagingStatus)
  ) {
    throw localizationError("LOCALIZATION_STAGE_STATUS_INVALID", 400);
  }

  if (packagingStatus === "verified" && (scriptAdaptationStatus !== "verified" || dubbingStatus !== "verified")) {
    throw localizationError("LOCALIZATION_PACKAGING_PREREQUISITE_FAILED", 409);
  }

  let sourceArtifactSha256 = null;
  if (input.sourceArtifactSha256 !== undefined && input.sourceArtifactSha256 !== null && input.sourceArtifactSha256 !== "") {
    const cleanHex = String(input.sourceArtifactSha256).replace(/^sha256:/i, "").trim().toLowerCase();
    if (!SHA256_RE.test(cleanHex)) {
      throw localizationError("LOCALIZATION_SOURCE_SHA256_INVALID", 400);
    }
    sourceArtifactSha256 = cleanHex;
  }

  const digestInput = {
    directorId,
    sourceReleaseId,
    sourceLanguage,
    targetLanguage,
    localizedTitle,
    localizedDisclosure,
    voiceProfileRef,
    subtitleFormat,
    scriptAdaptationStatus,
    dubbingStatus,
    packagingStatus,
    sourceArtifactSha256,
    overwritesSourceArtifact: false,
  };
  const packageSha256 = crypto.createHash("sha256").update(JSON.stringify(digestInput)).digest("hex");

  return Object.freeze({
    ...digestInput,
    packageSha256,
  });
}

export function toSafeLocalizationPackageDto(row) {
  if (!row || typeof row !== "object") return null;
  return Object.freeze({
    id: row.id ?? null,
    directorId: row.director_id ?? row.directorId,
    sourceReleaseId: row.source_release_id ?? row.sourceReleaseId,
    sourceLanguage: row.source_language ?? row.sourceLanguage,
    targetLanguage: row.target_language ?? row.targetLanguage,
    localizedTitle: row.localized_title ?? row.localizedTitle,
    localizedDisclosure: row.localized_disclosure ?? row.localizedDisclosure ?? null,
    voiceProfileRef: row.voice_profile_ref ?? row.voiceProfileRef,
    subtitleFormat: row.subtitle_format ?? row.subtitleFormat ?? "srt",
    scriptAdaptationStatus: row.script_adaptation_status ?? row.scriptAdaptationStatus ?? "planned",
    dubbingStatus: row.dubbing_status ?? row.dubbingStatus ?? "planned",
    packagingStatus: row.packaging_status ?? row.packagingStatus ?? "planned",
    sourceArtifactSha256: row.source_artifact_sha256 ?? row.sourceArtifactSha256 ?? null,
    packageSha256: row.package_sha256 ?? row.packageSha256,
    overwritesSourceArtifact: Boolean(row.overwrites_source_artifact ?? row.overwritesSourceArtifact ?? false) && false,
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null,
  });
}
