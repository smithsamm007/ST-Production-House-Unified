/**
 * ST Production House — Shared Platform Quota Pool & Fair-Share Isolation Contract (G4).
 *
 * Ensures multiple Directors sharing a central platform project quota (e.g., YouTube
 * Data API 10,000 units/day) cannot starve each other:
 *   - Enforces pool-level allocatable ceiling (`dailyLimitUnits - reservedHeadroomUnits`).
 *   - Enforces per-Director fair-share ceiling (`perDirectorFairShareUnits`) across active
 *     and committed usage in the pool window.
 *   - Exceeding either limit fails closed with `{ allowed: false, status: "WAITING_FOR_QUOTA" }`
 *     and HTTP 429 on mutation endpoints.
 *   - Rules 15 & 17: rejects internal Director codenames & secret tokens/locators.
 */

import { PRELOADED_AGENTS } from "../catalog/agents.js";

export const QUOTA_PLATFORMS = Object.freeze([
  "youtube",
  "instagram",
  "facebook",
  "snapchat",
  "bilibili",
]);

const PLATFORM_SET = new Set(QUOTA_PLATFORMS);
const AGENT_ID_SET = new Set(PRELOADED_AGENTS.map((a) => a.id));
const KEY_RE = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{1,79}$/;
const IDEMPOTENCY_RE = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{2,119}$/;
const INTERNAL_AGENT_NAME_RE = new RegExp(
  `\\b(?:${PRELOADED_AGENTS.map(({ name }) => name.toLowerCase()).join("|")})\\b`,
  "i"
);
const SECRET_LIKE_RE =
  /(?:password|api[_ -]?key|bearer\s|vault:\/\/|opaque:\/\/|private[_ -]?key|access[_ -]?token|secret[_ -]?locator|ghp_[a-zA-Z0-9]+|sk-[a-zA-Z0-9]+)/i;

export function sharedQuotaError(code, httpStatus = 400) {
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
    if (SECRET_LIKE_RE.test(value)) throw sharedQuotaError(`QUOTA_SECRET_REJECTED:${field}`, 422);
    if (INTERNAL_AGENT_NAME_RE.test(value)) throw sharedQuotaError(`QUOTA_INTERNAL_NAME_REJECTED:${field}`, 422);
  }
}

export function isValidQuotaDirectorId(directorId) {
  return typeof directorId === "string" && AGENT_ID_SET.has(directorId.trim());
}

export function validateSharedPoolInput(input) {
  if (!isPlainObject(input)) throw sharedQuotaError("QUOTA_POOL_PAYLOAD_INVALID", 400);
  const allowed = new Set([
    "platform",
    "poolKey",
    "dailyLimitUnits",
    "reservedHeadroomUnits",
    "perDirectorFairShareUnits",
    "resetAt",
    "status",
  ]);
  for (const key of Object.keys(input)) {
    if (!allowed.has(key)) throw sharedQuotaError(`QUOTA_UNKNOWN_FIELD:${key}`, 400);
  }

  const platform = typeof input.platform === "string" ? input.platform.trim().toLowerCase() : "";
  if (!PLATFORM_SET.has(platform)) throw sharedQuotaError("QUOTA_PLATFORM_INVALID", 400);

  if (typeof input.poolKey !== "string" || !KEY_RE.test(input.poolKey.trim())) {
    throw sharedQuotaError("QUOTA_POOL_KEY_INVALID", 400);
  }
  const poolKey = input.poolKey.trim();
  scanSafety(poolKey, "poolKey");

  const dailyLimitUnits = Number(input.dailyLimitUnits);
  const reservedHeadroomUnits = Number(input.reservedHeadroomUnits ?? 0);
  const perDirectorFairShareUnits = Number(input.perDirectorFairShareUnits);

  if (!Number.isInteger(dailyLimitUnits) || dailyLimitUnits < 1 || dailyLimitUnits > 100_000_000) {
    throw sharedQuotaError("QUOTA_DAILY_LIMIT_INVALID", 400);
  }
  if (!Number.isInteger(reservedHeadroomUnits) || reservedHeadroomUnits < 0 || reservedHeadroomUnits >= dailyLimitUnits) {
    throw sharedQuotaError("QUOTA_HEADROOM_INVALID", 400);
  }
  const allocatable = dailyLimitUnits - reservedHeadroomUnits;
  if (!Number.isInteger(perDirectorFairShareUnits) || perDirectorFairShareUnits < 1 || perDirectorFairShareUnits > allocatable) {
    throw sharedQuotaError("QUOTA_FAIR_SHARE_INVALID", 400);
  }

  const resetDate = input.resetAt ? new Date(input.resetAt) : new Date(Date.now() + 24 * 60 * 60 * 1000);
  if (Number.isNaN(resetDate.getTime())) {
    throw sharedQuotaError("QUOTA_RESET_AT_INVALID", 400);
  }

  const status = typeof input.status === "string" ? input.status.trim().toLowerCase() : "active";
  if (!["active", "exhausted", "paused"].includes(status)) {
    throw sharedQuotaError("QUOTA_STATUS_INVALID", 400);
  }

  return Object.freeze({
    platform,
    poolKey,
    dailyLimitUnits,
    reservedHeadroomUnits,
    perDirectorFairShareUnits,
    resetAt: resetDate.toISOString(),
    status,
  });
}

export function validateReservationInput(input) {
  if (!isPlainObject(input)) throw sharedQuotaError("QUOTA_RESERVATION_PAYLOAD_INVALID", 400);
  const allowed = new Set([
    "platform",
    "poolKey",
    "directorId",
    "operationKey",
    "units",
    "idempotencyKey",
    "reason",
  ]);
  for (const key of Object.keys(input)) {
    if (!allowed.has(key)) throw sharedQuotaError(`QUOTA_UNKNOWN_FIELD:${key}`, 400);
  }

  const platform = typeof input.platform === "string" ? input.platform.trim().toLowerCase() : "";
  if (!PLATFORM_SET.has(platform)) throw sharedQuotaError("QUOTA_PLATFORM_INVALID", 400);

  if (typeof input.poolKey !== "string" || !KEY_RE.test(input.poolKey.trim())) {
    throw sharedQuotaError("QUOTA_POOL_KEY_INVALID", 400);
  }
  const poolKey = input.poolKey.trim();
  scanSafety(poolKey, "poolKey");

  if (!isValidQuotaDirectorId(input.directorId)) {
    throw sharedQuotaError("QUOTA_DIRECTOR_ID_INVALID", 400);
  }
  const directorId = input.directorId.trim();

  if (typeof input.operationKey !== "string" || !KEY_RE.test(input.operationKey.trim())) {
    throw sharedQuotaError("QUOTA_OPERATION_KEY_INVALID", 400);
  }
  const operationKey = input.operationKey.trim();
  scanSafety(operationKey, "operationKey");

  const units = Number(input.units);
  if (!Number.isInteger(units) || units < 1 || units > 10_000_000) {
    throw sharedQuotaError("QUOTA_UNITS_INVALID", 400);
  }

  if (typeof input.idempotencyKey !== "string" || !IDEMPOTENCY_RE.test(input.idempotencyKey.trim())) {
    throw sharedQuotaError("QUOTA_IDEMPOTENCY_KEY_INVALID", 400);
  }
  const idempotencyKey = input.idempotencyKey.trim();
  scanSafety(idempotencyKey, "idempotencyKey");

  let reason = null;
  if (input.reason !== undefined && input.reason !== null && input.reason !== "") {
    if (typeof input.reason !== "string" || input.reason.trim().length > 300) {
      throw sharedQuotaError("QUOTA_REASON_INVALID", 400);
    }
    reason = input.reason.trim().replace(/\s+/g, " ");
    scanSafety(reason, "reason");
  }

  return Object.freeze({
    platform,
    poolKey,
    directorId,
    operationKey,
    units,
    idempotencyKey,
    reason,
  });
}

export function evaluatePoolFairShare({
  pool,
  directorCommittedAndReservedUnits,
  requestedUnits,
}) {
  if (!pool) {
    return Object.freeze({ allowed: false, status: "WAITING_FOR_QUOTA", reasonCode: "POOL_NOT_CONFIGURED" });
  }
  if (pool.status !== "active") {
    return Object.freeze({ allowed: false, status: "WAITING_FOR_QUOTA", reasonCode: `POOL_${pool.status.toUpperCase()}` });
  }

  const dailyLimit = Number(pool.daily_limit_units ?? pool.dailyLimitUnits);
  const headroom = Number(pool.reserved_headroom_units ?? pool.reservedHeadroomUnits ?? 0);
  const allocatable = Math.max(0, dailyLimit - headroom);
  const used = Number(pool.used_units ?? pool.usedUnits ?? 0);
  const reserved = Number(pool.reserved_units ?? pool.reservedUnits ?? 0);
  const fairShare = Number(pool.per_director_fair_share_units ?? pool.perDirectorFairShareUnits);

  if (used + reserved + requestedUnits > allocatable) {
    return Object.freeze({
      allowed: false,
      status: "WAITING_FOR_QUOTA",
      reasonCode: "POOL_ALLOCATABLE_CEILING_REACHED",
      allocatableUnits: allocatable,
      remainingPoolUnits: Math.max(0, allocatable - used - reserved),
    });
  }

  if (directorCommittedAndReservedUnits + requestedUnits > fairShare) {
    return Object.freeze({
      allowed: false,
      status: "WAITING_FOR_QUOTA",
      reasonCode: "DIRECTOR_FAIR_SHARE_CEILING_REACHED",
      fairShareUnits: fairShare,
      directorCurrentUnits: directorCommittedAndReservedUnits,
    });
  }

  return Object.freeze({ allowed: true, status: "reserved", reasonCode: "WITHIN_QUOTA" });
}

export function toSafeSharedPoolDto(row) {
  if (!row || typeof row !== "object") return null;
  const dailyLimitUnits = Number(row.daily_limit_units ?? row.dailyLimitUnits);
  const reservedHeadroomUnits = Number(row.reserved_headroom_units ?? row.reservedHeadroomUnits ?? 0);
  const usedUnits = Number(row.used_units ?? row.usedUnits ?? 0);
  const reservedUnits = Number(row.reserved_units ?? row.reservedUnits ?? 0);
  const allocatableUnits = Math.max(0, dailyLimitUnits - reservedHeadroomUnits);
  const remainingUnits = Math.max(0, allocatableUnits - usedUnits - reservedUnits);

  return Object.freeze({
    id: row.id ?? null,
    platform: row.platform,
    poolKey: row.pool_key ?? row.poolKey,
    dailyLimitUnits,
    reservedHeadroomUnits,
    perDirectorFairShareUnits: Number(row.per_director_fair_share_units ?? row.perDirectorFairShareUnits),
    usedUnits,
    reservedUnits,
    allocatableUnits,
    remainingUnits,
    resetAt: row.reset_at ? new Date(row.reset_at).toISOString() : null,
    status: row.status ?? "active",
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null,
  });
}

export function toSafeSharedReservationDto(row) {
  if (!row || typeof row !== "object") return null;
  return Object.freeze({
    id: row.id ?? null,
    poolId: row.pool_id ?? row.poolId,
    platform: row.platform,
    poolKey: row.pool_key ?? row.poolKey,
    directorId: row.director_id ?? row.directorId,
    operationKey: row.operation_key ?? row.operationKey,
    units: Number(row.units),
    idempotencyKey: row.idempotency_key ?? row.idempotencyKey,
    status: row.status,
    reason: row.reason ?? null,
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : null,
    resolvedAt: row.resolved_at ? new Date(row.resolved_at).toISOString() : null,
  });
}
