/**
 * ST Production House — Per-Director Distribution Profiles, Platform Capability
 * Matrix, Compliance Audits & Credential Lifecycle Policy (G1, G3, G5).
 *
 * Pure domain contract (Rules 1–3, 5, 7, 15, 16, 17):
 *   - 6-state profile machine:
 *       not_configured -> access_unverified -> credentials_pending
 *       -> approved_private_only -> live_enabled <-> suspended
 *   - Fail-closed live transition: `live_enabled` requires a verified publishing
 *     receipt (`PROFILE_RECEIPT_REQUIRED`).
 *   - Suspended recovery requires explicit Owner approval (`OWNER_APPROVAL_REQUIRED`).
 *   - G5 credential lifecycle: failed refresh moves ONLY that Director/platform
 *     slot into `credentials_pending` with zero cross-Director fallback; revocation
 *     requires explicit Owner approval.
 *   - Rule 15 & Rule 17: rejects internal Director codenames & secret tokens/locators.
 */

import {
  INTERNAL_DIRECTOR_NAME_REGEX,
  isCanonicalDirectorId,
} from "../fleet/directorBrainTemplate.js";
import {
  PUBLISHING_DESTINATIONS,
  normalizePublishingDestination,
  resolveUnderlyingAccountPlatform,
} from "./destinationCatalog.js";

export const DISTRIBUTION_PLATFORMS = PUBLISHING_DESTINATIONS;

export const DISTRIBUTION_DESTINATIONS = Object.freeze([
  ...PUBLISHING_DESTINATIONS,
  "shorts",
]);

export const DISTRIBUTION_PROFILE_STATUSES = Object.freeze([
  "not_configured",
  "access_unverified",
  "credentials_pending",
  "approved_private_only",
  "live_enabled",
  "suspended",
]);

export const CAPABILITY_SUPPORT_STATES = Object.freeze([
  "verified",
  "unsupported",
  "unknown",
]);

export const COMPLIANCE_AUDIT_STATUSES = Object.freeze([
  "not_submitted",
  "pending_review",
  "approved",
  "rejected",
  "unknown",
]);

export const DEFAULT_PLATFORM_COMPLIANCE_AUDITS = Object.freeze({
  instagram: Object.freeze(["meta_app_review_instagram"]),
  facebook: Object.freeze(["meta_app_review_pages"]),
  bilibili: Object.freeze(["bilibili_open_platform_review"]),
  youtube: Object.freeze(["youtube_api_quota_audit"]),
  youtube_shorts: Object.freeze(["youtube_api_quota_audit"]),
  snapchat: Object.freeze(["snapchat_public_profile_approval"]),
});

const PLATFORM_SET = new Set(DISTRIBUTION_PLATFORMS);
const DESTINATION_SET = new Set(DISTRIBUTION_DESTINATIONS);
const STATUS_SET = new Set(DISTRIBUTION_PROFILE_STATUSES);
const CAPABILITY_STATE_SET = new Set(CAPABILITY_SUPPORT_STATES);
const COMPLIANCE_STATUS_SET = new Set(COMPLIANCE_AUDIT_STATUSES);
const ALLOWED_FORMATS_SET = new Set(["longform", "shorts", "reels", "vertical", "square", "spotlight"]);

const INTERNAL_AGENT_NAME_RE = INTERNAL_DIRECTOR_NAME_REGEX;
const SECRET_LIKE_RE =
  /(?:password|api[_ -]?key|bearer\s|vault:\/\/|opaque:\/\/|private[_ -]?key|access[_ -]?token|secret[_ -]?locator|refresh[_ -]?token|ghp_[a-zA-Z0-9]+|sk-[a-zA-Z0-9]+)/i;
const ID_KEY_RE = /^[a-z0-9][a-z0-9._:-]{1,79}$/;

const LEGAL_PROFILE_TRANSITIONS = Object.freeze({
  not_configured: new Set(["access_unverified", "credentials_pending", "suspended"]),
  access_unverified: new Set(["credentials_pending", "approved_private_only", "suspended", "not_configured"]),
  credentials_pending: new Set(["approved_private_only", "access_unverified", "suspended"]),
  approved_private_only: new Set(["live_enabled", "credentials_pending", "suspended"]),
  live_enabled: new Set(["suspended", "approved_private_only", "credentials_pending"]),
  suspended: new Set(["access_unverified", "credentials_pending", "approved_private_only"]),
});

export function profileError(code, httpStatus = 400) {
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
  if (value === null || value === undefined) return;
  if (typeof value === "string") {
    if (SECRET_LIKE_RE.test(value)) {
      throw profileError(`PROFILE_SECRET_REJECTED:${field}`, 422);
    }
    if (INTERNAL_AGENT_NAME_RE.test(value)) {
      throw profileError(`PROFILE_INTERNAL_NAME_REJECTED:${field}`, 422);
    }
    return;
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      scanSafety(value[i], `${field}[${i}]`);
    }
    return;
  }
  if (typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      if (SECRET_LIKE_RE.test(k)) {
        throw profileError(`PROFILE_SECRET_REJECTED:${field}`, 422);
      }
      scanSafety(v, `${field}.${k}`);
    }
  }
}

export function isValidDistributionDirectorId(directorId) {
  return isCanonicalDirectorId(directorId);
}

function requireDirectorId(directorId) {
  if (!isValidDistributionDirectorId(directorId)) {
    throw profileError("PROFILE_DIRECTOR_ID_INVALID", 400);
  }
  return directorId.trim();
}

function requirePlatform(platform) {
  if (typeof platform !== "string") {
    throw profileError("PROFILE_PLATFORM_INVALID", 400);
  }
  const normalized = normalizePublishingDestination(platform) ?? platform.trim().toLowerCase();
  if (!PLATFORM_SET.has(normalized)) {
    throw profileError("PROFILE_PLATFORM_INVALID", 400);
  }
  return normalized;
}

function cleanOptionalText(value, code, max, field) {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string") throw profileError(code, 400);
  const clean = value.trim().replace(/\s+/g, " ");
  if (clean.length === 0 || clean.length > max) throw profileError(code, 400);
  scanSafety(clean, field);
  return clean;
}

function cleanRequiredText(value, code, min, max, field) {
  if (typeof value !== "string") throw profileError(code, 400);
  const clean = value.trim().replace(/\s+/g, " ");
  if (clean.length < min || clean.length > max) throw profileError(code, 400);
  scanSafety(clean, field);
  return clean;
}

export function validateDistributionProfileInput(input) {
  if (!isPlainObject(input)) throw profileError("PROFILE_PAYLOAD_INVALID", 400);

  const allowed = new Set([
    "directorId",
    "platform",
    "destination",
    "accountRef",
    "accountOwner",
    "language",
    "region",
    "allowedFormats",
    "disclosureDefaults",
    "oauthConnectionId",
  ]);
  for (const key of Object.keys(input)) {
    if (!allowed.has(key)) throw profileError(`PROFILE_UNKNOWN_FIELD:${key}`, 400);
  }

  const directorId = requireDirectorId(input.directorId);
  const platform = requirePlatform(input.platform);
  const destinationRaw = input.destination ? String(input.destination).trim().toLowerCase() : platform;
  if (!DESTINATION_SET.has(destinationRaw)) {
    throw profileError("PROFILE_DESTINATION_INVALID", 400);
  }
  const normalizedDestination =
    destinationRaw === "shorts" ? "youtube_shorts" : destinationRaw;

  const language =
    input.language === undefined || input.language === null
      ? "en"
      : cleanRequiredText(input.language, "PROFILE_LANGUAGE_INVALID", 2, 24, "language").toLowerCase();
  const region =
    input.region === undefined || input.region === null
      ? "global"
      : cleanRequiredText(input.region, "PROFILE_REGION_INVALID", 2, 32, "region").toLowerCase();

  let allowedFormats = ["longform", "reels"];
  if (input.allowedFormats !== undefined) {
    if (!Array.isArray(input.allowedFormats) || input.allowedFormats.length === 0 || input.allowedFormats.length > 5) {
      throw profileError("PROFILE_FORMATS_INVALID", 400);
    }
    allowedFormats = input.allowedFormats.map((f) => {
      if (typeof f !== "string" || !ALLOWED_FORMATS_SET.has(f.trim().toLowerCase())) {
        throw profileError("PROFILE_FORMATS_INVALID", 400);
      }
      return f.trim().toLowerCase();
    });
  }

  return Object.freeze({
    directorId,
    platform,
    destination: normalizedDestination,
    accountRef: cleanOptionalText(input.accountRef, "PROFILE_ACCOUNT_REF_INVALID", 160, "accountRef"),
    accountOwner: cleanOptionalText(input.accountOwner, "PROFILE_ACCOUNT_OWNER_INVALID", 160, "accountOwner"),
    language,
    region,
    allowedFormats: Object.freeze(allowedFormats),
    disclosureDefaults: cleanOptionalText(
      input.disclosureDefaults,
      "PROFILE_DISCLOSURE_INVALID",
      400,
      "disclosureDefaults"
    ),
    oauthConnectionId: cleanOptionalText(
      input.oauthConnectionId,
      "PROFILE_CONNECTION_ID_INVALID",
      120,
      "oauthConnectionId"
    ),
  });
}

export function validateProfileTransition({
  fromStatus,
  targetStatus,
  reason,
  receiptId = null,
  receiptVerified = false,
  ownerApproved = false,
  actorRole = "OWNER",
}) {
  if (!STATUS_SET.has(fromStatus)) {
    throw profileError("PROFILE_STATUS_INVALID", 400);
  }
  if (typeof targetStatus !== "string" || !STATUS_SET.has(targetStatus)) {
    throw profileError("PROFILE_TARGET_STATUS_INVALID", 400);
  }
  const legal = LEGAL_PROFILE_TRANSITIONS[fromStatus];
  if (!legal || !legal.has(targetStatus)) {
    throw profileError("PROFILE_ILLEGAL_TRANSITION", 409);
  }

  const cleanReason = cleanRequiredText(reason, "PROFILE_TRANSITION_REASON_REQUIRED", 2, 400, "reason");
  const cleanReceipt = cleanOptionalText(receiptId, "PROFILE_RECEIPT_INVALID", 120, "receiptId");

  // Re-enabling a suspended profile is an Owner-reserved governance decision.
  if (fromStatus === "suspended" && ownerApproved !== true) {
    throw profileError("OWNER_APPROVAL_REQUIRED", 403);
  }

  // Fail-closed Rule 7 gate: live_enabled requires durable receipt verification.
  if (targetStatus === "live_enabled") {
    if (!cleanReceipt || receiptVerified !== true) {
      throw profileError("PROFILE_RECEIPT_REQUIRED", 409);
    }
  }

  const validActor = ["OWNER", "HERMES", "SYSTEM"].includes(actorRole) ? actorRole : "OWNER";
  if (targetStatus === "live_enabled" && ownerApproved !== true && validActor !== "OWNER") {
    throw profileError("OWNER_APPROVAL_REQUIRED", 403);
  }

  return Object.freeze({
    fromStatus,
    toStatus: targetStatus,
    reason: cleanReason,
    receiptId: cleanReceipt,
    actorRole: validActor,
  });
}

/**
 * G5: Credential lifecycle isolation contract.
 * - refresh_failed / expired moves ONLY this Director's slot to `credentials_pending`
 *   with `crossDirectorFallbackAllowed: false`.
 * - revoke always requires explicit `ownerApproved: true`.
 */
export function evaluateCredentialLifecycleAction({
  directorId,
  platform,
  action,
  reason,
  ownerApproved = false,
  currentStatus = "access_unverified",
}) {
  const validDirectorId = requireDirectorId(directorId);
  const validPlatform = requirePlatform(platform);
  const cleanReason = cleanRequiredText(reason, "PROFILE_LIFECYCLE_REASON_REQUIRED", 2, 300, "reason");

  if (!["refresh_succeeded", "refresh_failed", "revoke", "mark_expired"].includes(action)) {
    throw profileError("PROFILE_LIFECYCLE_ACTION_INVALID", 400);
  }

  if (action === "revoke") {
    if (ownerApproved !== true) {
      throw profileError("OWNER_APPROVAL_REQUIRED", 403);
    }
    return Object.freeze({
      directorId: validDirectorId,
      platform: validPlatform,
      action,
      nextStatus: "credentials_pending",
      crossDirectorFallbackAllowed: false,
      remediationAction: "OWNER_REAUTHORIZE_REQUIRED",
      reason: cleanReason,
    });
  }

  if (action === "refresh_failed" || action === "mark_expired") {
    return Object.freeze({
      directorId: validDirectorId,
      platform: validPlatform,
      action,
      nextStatus: "credentials_pending",
      crossDirectorFallbackAllowed: false,
      remediationAction: "RECONNECT_SINGLE_DIRECTOR_SLOT",
      reason: cleanReason,
    });
  }

  // refresh_succeeded never self-promotes to live_enabled; preserves approved_private_only
  // or upgrades credentials_pending -> access_unverified.
  const preservedStatus =
    currentStatus === "live_enabled" || currentStatus === "approved_private_only"
      ? currentStatus
      : "access_unverified";

  return Object.freeze({
    directorId: validDirectorId,
    platform: validPlatform,
    action,
    nextStatus: preservedStatus,
    crossDirectorFallbackAllowed: false,
    remediationAction: "NONE",
    reason: cleanReason,
  });
}

export function validateCapabilityInput(input) {
  if (!isPlainObject(input)) throw profileError("PROFILE_CAPABILITY_PAYLOAD_INVALID", 400);
  const allowed = new Set([
    "directorId",
    "platform",
    "feature",
    "supportState",
    "mediaSpecs",
    "evidenceReceiptId",
  ]);
  for (const key of Object.keys(input)) {
    if (!allowed.has(key)) throw profileError(`PROFILE_UNKNOWN_FIELD:${key}`, 400);
  }

  const directorId = requireDirectorId(input.directorId);
  const platform = requirePlatform(input.platform);
  if (typeof input.feature !== "string" || !ID_KEY_RE.test(input.feature.trim())) {
    throw profileError("PROFILE_CAPABILITY_FEATURE_INVALID", 400);
  }
  const feature = input.feature.trim();
  scanSafety(feature, "feature");

  const supportState = typeof input.supportState === "string" ? input.supportState.trim().toLowerCase() : "unknown";
  if (!CAPABILITY_STATE_SET.has(supportState)) {
    throw profileError("PROFILE_CAPABILITY_STATE_INVALID", 400);
  }

  const evidenceReceiptId = cleanOptionalText(
    input.evidenceReceiptId,
    "PROFILE_RECEIPT_INVALID",
    120,
    "evidenceReceiptId"
  );
  if (supportState === "verified" && !evidenceReceiptId) {
    throw profileError("PROFILE_CAPABILITY_EVIDENCE_REQUIRED", 409);
  }

  let mediaSpecs = {};
  if (input.mediaSpecs !== undefined && input.mediaSpecs !== null) {
    if (!isPlainObject(input.mediaSpecs)) throw profileError("PROFILE_MEDIA_SPECS_INVALID", 400);
    scanSafety(input.mediaSpecs, "mediaSpecs");
    mediaSpecs = input.mediaSpecs;
  }

  return Object.freeze({
    directorId,
    platform,
    feature,
    supportState,
    mediaSpecs,
    evidenceReceiptId,
  });
}

export function validateComplianceAuditInput(input) {
  if (!isPlainObject(input)) throw profileError("PROFILE_COMPLIANCE_PAYLOAD_INVALID", 400);
  const allowed = new Set([
    "directorId",
    "platform",
    "auditKind",
    "status",
    "evidenceRef",
    "notes",
  ]);
  for (const key of Object.keys(input)) {
    if (!allowed.has(key)) throw profileError(`PROFILE_UNKNOWN_FIELD:${key}`, 400);
  }

  const directorId = requireDirectorId(input.directorId);
  const platform = requirePlatform(input.platform);
  if (typeof input.auditKind !== "string" || !ID_KEY_RE.test(input.auditKind.trim())) {
    throw profileError("PROFILE_COMPLIANCE_KIND_INVALID", 400);
  }
  const auditKind = input.auditKind.trim();
  scanSafety(auditKind, "auditKind");

  const status = typeof input.status === "string" ? input.status.trim().toLowerCase() : "unknown";
  if (!COMPLIANCE_STATUS_SET.has(status)) {
    throw profileError("PROFILE_COMPLIANCE_STATUS_INVALID", 400);
  }

  const evidenceRef = cleanOptionalText(input.evidenceRef, "PROFILE_COMPLIANCE_EVIDENCE_INVALID", 200, "evidenceRef");
  if (status === "approved" && !evidenceRef) {
    throw profileError("PROFILE_COMPLIANCE_EVIDENCE_REQUIRED", 409);
  }

  const notes = cleanOptionalText(input.notes, "PROFILE_COMPLIANCE_NOTES_INVALID", 500, "notes");

  return Object.freeze({
    directorId,
    platform,
    auditKind,
    status,
    evidenceRef,
    notes,
  });
}

function parseJsonField(val, fallback) {
  if (val === null || val === undefined) return fallback;
  if (typeof val === "object") return val;
  try {
    return JSON.parse(val);
  } catch {
    return fallback;
  }
}

export function toSafeDistributionProfileDto(row) {
  if (!row || typeof row !== "object") return null;
  const platform = normalizePublishingDestination(row.platform) ?? row.platform;
  const destination = normalizePublishingDestination(row.destination ?? row.platform) ?? row.destination ?? row.platform;
  const underlyingAccountPlatform = resolveUnderlyingAccountPlatform(platform);
  return Object.freeze({
    id: row.id ?? null,
    directorId: row.director_id ?? row.directorId,
    platform,
    destination,
    underlyingAccountPlatform,
    sharesOAuthWith: platform === "youtube_shorts" ? "youtube" : null,
    accountRef: row.account_ref ?? row.accountRef ?? null,
    accountOwner: row.account_owner ?? row.accountOwner ?? null,
    language: row.language ?? "en",
    region: row.region ?? "global",
    allowedFormats: parseJsonField(row.allowed_formats ?? row.allowedFormats, ["longform", "reels"]),
    disclosureDefaults: row.disclosure_defaults ?? row.disclosureDefaults ?? null,
    status: row.status ?? "not_configured",
    suspensionReason: row.suspension_reason ?? row.suspensionReason ?? null,
    receiptId: row.receipt_id ?? row.receiptId ?? null,
    charterVersion: Number(row.charter_version ?? row.charterVersion ?? 1),
    oauthConnectionId: row.oauth_connection_id ?? row.oauthConnectionId ?? null,
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : null,
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null,
  });
}

export function toSafeDistributionAuditDto(row) {
  if (!row || typeof row !== "object") return null;
  return Object.freeze({
    id: row.id ?? null,
    directorId: row.director_id ?? row.directorId,
    platform: row.platform,
    fromStatus: row.from_status ?? row.fromStatus ?? null,
    toStatus: row.to_status ?? row.toStatus,
    reason: row.reason,
    receiptId: row.receipt_id ?? row.receiptId ?? null,
    actorRole: row.actor_role ?? row.actorRole ?? "OWNER",
    charterVersion: Number(row.charter_version ?? row.charterVersion ?? 1),
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : null,
  });
}

export function toSafeCapabilityDto(row) {
  if (!row || typeof row !== "object") return null;
  return Object.freeze({
    id: row.id ?? null,
    directorId: row.director_id ?? row.directorId,
    platform: row.platform,
    feature: row.feature,
    supportState: row.support_state ?? row.supportState ?? "unknown",
    mediaSpecs: parseJsonField(row.media_specs ?? row.mediaSpecs, {}),
    evidenceReceiptId: row.evidence_receipt_id ?? row.evidenceReceiptId ?? null,
    observedAt: row.observed_at ? new Date(row.observed_at).toISOString() : null,
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null,
  });
}

export function toSafeComplianceAuditDto(row) {
  if (!row || typeof row !== "object") return null;
  return Object.freeze({
    id: row.id ?? null,
    directorId: row.director_id ?? row.directorId,
    platform: row.platform,
    auditKind: row.audit_kind ?? row.auditKind,
    status: row.status ?? "unknown",
    evidenceRef: row.evidence_ref ?? row.evidenceRef ?? null,
    notes: row.notes ?? null,
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null,
  });
}
