/**
 * ST Production House — Production Render, Compute, Storage, Quota &
 * Cost-per-Minute Telemetry Contract (Blueprint §19.3, §19.8 M11, Gap G10).
 *
 * Normative honesty laws:
 *   - Every unmeasured numeric metric stays `null` (and is labeled `"unknown"`
 *     in reports) — NEVER coerced to `0` and NEVER presented as an estimate.
 *   - `costPerCompletedMinuteMinor` is computed strictly from an actual
 *     recorded cost (`actual_recorded_cost` or `free_tier_zero_direct`)
 *     divided by measured `completedVideoSeconds / 60`. If either figure is
 *     unmeasured or duration is <= 0, cost-per-minute stays `null` (`"unknown"`).
 *   - Internal Director names (Rule 15) and credentials/secret locators
 *     (Rule 17) are rejected in free-text fields, and DTO serialization uses an
 *     explicit allowlist.
 */

import { PRELOADED_AGENTS } from "../catalog/agents.js";

export const TELEMETRY_COST_BASIS = Object.freeze([
  "actual_recorded_cost",
  "free_tier_zero_direct",
  "unknown",
]);

const COST_BASIS_SET = new Set(TELEMETRY_COST_BASIS);
const ID_RE = /^[a-z0-9][a-z0-9._:-]{1,119}$/i;
const DIRECTOR_ID_RE = /^[a-z0-9][a-z0-9_-]{1,79}$/;
const CURRENCY_RE = /^[A-Z]{3}$/;
const SHA256_RE = /^[0-9a-f]{64}$/;
const SECRET_LIKE =
  /password|api[_ -]?key|bearer\s|vault:\/\/|opaque:\/\/|private[_ -]?key|access[_ -]?token|secret[_ -]?locator|authorization/i;
const INTERNAL_AGENT_NAME = new RegExp(
  `\\b(?:${PRELOADED_AGENTS.map(({ name }) => name.toLowerCase()).join("|")})\\b`,
  "i"
);

export const SAFE_TELEMETRY_FIELDS = Object.freeze([
  "id",
  "ownerId",
  "directorId",
  "idempotencyKey",
  "releaseId",
  "productionRunId",
  "artifactSha256",
  "completedVideoSeconds",
  "completedVideoStatus",
  "renderWallClockMs",
  "renderWallClockStatus",
  "vcpuMinutes",
  "vcpuMinutesStatus",
  "gpuMinutes",
  "gpuMinutesStatus",
  "storageBytesWritten",
  "storageBytesWrittenStatus",
  "storageBytesRetained",
  "storageBytesRetainedStatus",
  "objectCount",
  "objectCountStatus",
  "bandwidthBytes",
  "bandwidthStatus",
  "providerQuotaUsage",
  "costBasis",
  "currency",
  "recordedCostMinor",
  "costPerCompletedMinuteMinor",
  "costPerCompletedMinuteStatus",
  "environmentLabel",
  "measurementConditions",
  "recordedAt",
]);

function telemetryError(code, httpStatus = 400) {
  const err = new Error(code);
  err.code = code;
  err.httpStatus = httpStatus;
  return err;
}

export function isValidTelemetryDirectorId(value) {
  return typeof value === "string" && DIRECTOR_ID_RE.test(value);
}

function requirePlainObject(value, code) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw telemetryError(code);
  }
}

function cleanText(value, code, maxLen) {
  if (typeof value !== "string") throw telemetryError(code);
  const trimmed = value.trim().replace(/\s+/g, " ");
  if (trimmed.length === 0 || trimmed.length > maxLen) throw telemetryError(code);
  if (SECRET_LIKE.test(trimmed)) throw telemetryError("TELEMETRY_SECRET_REJECTED");
  if (INTERNAL_AGENT_NAME.test(trimmed)) throw telemetryError("TELEMETRY_INTERNAL_NAME_REJECTED");
  return trimmed;
}

function optionalMeasuredNonNegativeNumber(value, code, { integer = false, precision = 4 } = {}) {
  if (value === undefined || value === null || value === "unknown") return null;
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    throw telemetryError(code);
  }
  if (integer && !Number.isInteger(value)) {
    throw telemetryError(code);
  }
  return integer ? value : Number(value.toFixed(precision));
}

function validateProviderQuotaUsage(rawList) {
  if (rawList === undefined || rawList === null) return Object.freeze([]);
  if (!Array.isArray(rawList) || rawList.length > 32) {
    throw telemetryError("TELEMETRY_QUOTA_USAGE_INVALID");
  }
  const entries = rawList.map((entry) => {
    requirePlainObject(entry, "TELEMETRY_QUOTA_USAGE_INVALID");
    const provider = cleanText(entry.provider, "TELEMETRY_QUOTA_PROVIDER_INVALID", 60);
    const unit = cleanText(entry.unit, "TELEMETRY_QUOTA_UNIT_INVALID", 40);
    const unitsConsumed = optionalMeasuredNonNegativeNumber(
      entry.unitsConsumed,
      "TELEMETRY_QUOTA_UNITS_INVALID",
      { precision: 4 }
    );
    if (unitsConsumed === null) {
      throw telemetryError("TELEMETRY_QUOTA_UNITS_INVALID");
    }
    return Object.freeze({ provider, unit, unitsConsumed });
  });
  return Object.freeze(entries);
}

function validateMeasurementConditions(rawConditions) {
  if (rawConditions === undefined || rawConditions === null) return Object.freeze({});
  requirePlainObject(rawConditions, "TELEMETRY_CONDITIONS_INVALID");
  const serialized = JSON.stringify(rawConditions);
  if (serialized.length > 4000) throw telemetryError("TELEMETRY_CONDITIONS_TOO_LARGE");
  if (SECRET_LIKE.test(serialized)) throw telemetryError("TELEMETRY_SECRET_REJECTED");
  if (INTERNAL_AGENT_NAME.test(serialized)) throw telemetryError("TELEMETRY_INTERNAL_NAME_REJECTED");
  return Object.freeze({ ...rawConditions });
}

export function computeCostPerCompletedMinuteMinor({
  costBasis,
  recordedCostMinor,
  completedVideoSeconds,
}) {
  if (!COST_BASIS_SET.has(costBasis) || costBasis === "unknown") return null;
  if (typeof recordedCostMinor !== "number" || !Number.isFinite(recordedCostMinor) || recordedCostMinor < 0) {
    return null;
  }
  if (typeof completedVideoSeconds !== "number" || !Number.isFinite(completedVideoSeconds) || completedVideoSeconds <= 0) {
    return null;
  }
  const completedMinutes = completedVideoSeconds / 60;
  return Number((recordedCostMinor / completedMinutes).toFixed(4));
}

export function validateProductionTelemetryInput(raw) {
  requirePlainObject(raw, "TELEMETRY_INPUT_INVALID");

  if (!isValidTelemetryDirectorId(raw.directorId)) {
    throw telemetryError("TELEMETRY_DIRECTOR_ID_INVALID");
  }
  if (typeof raw.idempotencyKey !== "string" || !ID_RE.test(raw.idempotencyKey)) {
    throw telemetryError("TELEMETRY_IDEMPOTENCY_KEY_INVALID");
  }
  if (typeof raw.releaseId !== "string" || !ID_RE.test(raw.releaseId) || raw.releaseId.length > 80) {
    throw telemetryError("TELEMETRY_RELEASE_ID_INVALID");
  }
  if (typeof raw.productionRunId !== "string" || !ID_RE.test(raw.productionRunId)) {
    throw telemetryError("TELEMETRY_RUN_ID_INVALID");
  }

  let artifactSha256 = null;
  if (raw.artifactSha256 !== undefined && raw.artifactSha256 !== null && raw.artifactSha256 !== "") {
    if (typeof raw.artifactSha256 !== "string" || !SHA256_RE.test(raw.artifactSha256.toLowerCase())) {
      throw telemetryError("TELEMETRY_ARTIFACT_SHA256_INVALID");
    }
    artifactSha256 = raw.artifactSha256.toLowerCase();
  }

  const completedVideoSeconds = optionalMeasuredNonNegativeNumber(
    raw.completedVideoSeconds,
    "TELEMETRY_DURATION_INVALID",
    { precision: 3 }
  );
  const renderWallClockMs = optionalMeasuredNonNegativeNumber(
    raw.renderWallClockMs,
    "TELEMETRY_WALL_CLOCK_INVALID",
    { integer: true }
  );
  const vcpuMinutes = optionalMeasuredNonNegativeNumber(
    raw.vcpuMinutes,
    "TELEMETRY_VCPU_MINUTES_INVALID",
    { precision: 4 }
  );
  const gpuMinutes = optionalMeasuredNonNegativeNumber(
    raw.gpuMinutes,
    "TELEMETRY_GPU_MINUTES_INVALID",
    { precision: 4 }
  );
  const storageBytesWritten = optionalMeasuredNonNegativeNumber(
    raw.storageBytesWritten,
    "TELEMETRY_STORAGE_WRITTEN_INVALID",
    { integer: true }
  );
  const storageBytesRetained = optionalMeasuredNonNegativeNumber(
    raw.storageBytesRetained,
    "TELEMETRY_STORAGE_RETAINED_INVALID",
    { integer: true }
  );
  const objectCount = optionalMeasuredNonNegativeNumber(
    raw.objectCount,
    "TELEMETRY_OBJECT_COUNT_INVALID",
    { integer: true }
  );
  const bandwidthBytes = optionalMeasuredNonNegativeNumber(
    raw.bandwidthBytes,
    "TELEMETRY_BANDWIDTH_INVALID",
    { integer: true }
  );

  const costBasis = raw.costBasis ?? "unknown";
  if (!COST_BASIS_SET.has(costBasis)) {
    throw telemetryError("TELEMETRY_COST_BASIS_INVALID");
  }

  let currency = null;
  if (raw.currency !== undefined && raw.currency !== null && raw.currency !== "") {
    if (typeof raw.currency !== "string" || !CURRENCY_RE.test(raw.currency)) {
      throw telemetryError("TELEMETRY_CURRENCY_INVALID");
    }
    currency = raw.currency;
  }

  let recordedCostMinor = optionalMeasuredNonNegativeNumber(
    raw.recordedCostMinor,
    "TELEMETRY_RECORDED_COST_INVALID",
    { integer: true }
  );

  if (costBasis === "actual_recorded_cost") {
    if (currency === null || recordedCostMinor === null) {
      throw telemetryError("TELEMETRY_ACTUAL_COST_REQUIRES_CURRENCY_AND_AMOUNT");
    }
  } else if (costBasis === "free_tier_zero_direct") {
    if (recordedCostMinor === null) recordedCostMinor = 0;
    if (recordedCostMinor !== 0) {
      throw telemetryError("TELEMETRY_FREE_TIER_COST_MUST_BE_ZERO");
    }
  } else {
    // Unknown basis must never carry an invented cost figure.
    if (recordedCostMinor !== null) {
      throw telemetryError("TELEMETRY_UNKNOWN_BASIS_CANNOT_HAVE_COST");
    }
  }

  const environmentLabel = cleanText(
    raw.environmentLabel,
    "TELEMETRY_ENVIRONMENT_LABEL_INVALID",
    80
  );
  const providerQuotaUsage = validateProviderQuotaUsage(raw.providerQuotaUsage);
  const measurementConditions = validateMeasurementConditions(raw.measurementConditions);

  const costPerCompletedMinuteMinor = computeCostPerCompletedMinuteMinor({
    costBasis,
    recordedCostMinor,
    completedVideoSeconds,
  });

  return Object.freeze({
    directorId: raw.directorId,
    idempotencyKey: raw.idempotencyKey,
    releaseId: raw.releaseId,
    productionRunId: raw.productionRunId,
    artifactSha256,
    completedVideoSeconds,
    renderWallClockMs,
    vcpuMinutes,
    gpuMinutes,
    storageBytesWritten,
    storageBytesRetained,
    objectCount,
    bandwidthBytes,
    providerQuotaUsage,
    costBasis,
    currency,
    recordedCostMinor,
    costPerCompletedMinuteMinor,
    environmentLabel,
    measurementConditions,
  });
}

function statusOf(val) {
  return val === null || val === undefined ? "unknown" : "measured";
}

function toFiniteOrNull(val) {
  if (val === null || val === undefined) return null;
  const num = Number(val);
  return Number.isFinite(num) ? num : null;
}

export function toSafeProductionTelemetryDto(row) {
  if (!row || typeof row !== "object") return null;
  const completedVideoSeconds = toFiniteOrNull(row.completed_video_seconds ?? row.completedVideoSeconds);
  const renderWallClockMs = toFiniteOrNull(row.render_wall_clock_ms ?? row.renderWallClockMs);
  const vcpuMinutes = toFiniteOrNull(row.vcpu_minutes ?? row.vcpuMinutes);
  const gpuMinutes = toFiniteOrNull(row.gpu_minutes ?? row.gpuMinutes);
  const storageBytesWritten = toFiniteOrNull(row.storage_bytes_written ?? row.storageBytesWritten);
  const storageBytesRetained = toFiniteOrNull(row.storage_bytes_retained ?? row.storageBytesRetained);
  const objectCount = toFiniteOrNull(row.object_count ?? row.objectCount);
  const bandwidthBytes = toFiniteOrNull(row.bandwidth_bytes ?? row.bandwidthBytes);
  const recordedCostMinor = toFiniteOrNull(row.recorded_cost_minor ?? row.recordedCostMinor);
  const costPerCompletedMinuteMinor = toFiniteOrNull(
    row.cost_per_completed_minute_minor ?? row.costPerCompletedMinuteMinor
  );
  const quotaUsage = Array.isArray(row.provider_quota_usage ?? row.providerQuotaUsage)
    ? row.provider_quota_usage ?? row.providerQuotaUsage
    : [];
  const conditions =
    (row.measurement_conditions ?? row.measurementConditions) &&
    typeof (row.measurement_conditions ?? row.measurementConditions) === "object"
      ? row.measurement_conditions ?? row.measurementConditions
      : {};

  return Object.freeze({
    id: row.id ?? null,
    ownerId: row.owner_id ?? row.ownerId,
    directorId: row.director_id ?? row.directorId,
    idempotencyKey: row.idempotency_key ?? row.idempotencyKey,
    releaseId: row.release_id ?? row.releaseId,
    productionRunId: row.production_run_id ?? row.productionRunId,
    artifactSha256: row.artifact_sha256 ?? row.artifactSha256 ?? null,
    completedVideoSeconds,
    completedVideoStatus: statusOf(completedVideoSeconds),
    renderWallClockMs,
    renderWallClockStatus: statusOf(renderWallClockMs),
    vcpuMinutes,
    vcpuMinutesStatus: statusOf(vcpuMinutes),
    gpuMinutes,
    gpuMinutesStatus: statusOf(gpuMinutes),
    storageBytesWritten,
    storageBytesWrittenStatus: statusOf(storageBytesWritten),
    storageBytesRetained,
    storageBytesRetainedStatus: statusOf(storageBytesRetained),
    objectCount,
    objectCountStatus: statusOf(objectCount),
    bandwidthBytes,
    bandwidthStatus: statusOf(bandwidthBytes),
    providerQuotaUsage: quotaUsage,
    costBasis: row.cost_basis ?? row.costBasis ?? "unknown",
    currency: row.currency ?? null,
    recordedCostMinor,
    costPerCompletedMinuteMinor,
    costPerCompletedMinuteStatus: statusOf(costPerCompletedMinuteMinor),
    environmentLabel: row.environment_label ?? row.environmentLabel,
    measurementConditions: conditions,
    recordedAt: row.recorded_at
      ? new Date(row.recorded_at).toISOString()
      : row.recordedAt
        ? new Date(row.recordedAt).toISOString()
        : null,
  });
}

/**
 * Helper for scripts / workers to assemble an honest measurement snapshot from
 * real wall-clock timestamps, Node `process.cpuUsage()`, and output file sizes.
 * Any dimension not actively profiled (e.g. `gpuMinutes`, cost invoice) stays
 * `null` -> `"unknown"`.
 */
export function buildMeasurementSnapshot({
  startedMs,
  finishedMs = Date.now(),
  cpuDeltaMicros = null,
  gpuMinutes = null,
  completedVideoSeconds = null,
  storageBytesWritten = null,
  storageBytesRetained = null,
  objectCount = null,
  bandwidthBytes = null,
  providerQuotaUsage = [],
  costBasis = "unknown",
  currency = null,
  recordedCostMinor = null,
  environmentLabel = "node-worker",
  measurementConditions = {},
}) {
  const renderWallClockMs =
    typeof startedMs === "number" && Number.isFinite(startedMs) && finishedMs >= startedMs
      ? Math.round(finishedMs - startedMs)
      : null;

  const vcpuMinutes =
    cpuDeltaMicros &&
    typeof cpuDeltaMicros.user === "number" &&
    typeof cpuDeltaMicros.system === "number"
      ? Number(((cpuDeltaMicros.user + cpuDeltaMicros.system) / 60_000_000).toFixed(4))
      : null;

  const completedSeconds =
    typeof completedVideoSeconds === "number" && Number.isFinite(completedVideoSeconds) && completedVideoSeconds >= 0
      ? Number(completedVideoSeconds.toFixed(3))
      : null;

  const costPerCompletedMinuteMinor = computeCostPerCompletedMinuteMinor({
    costBasis,
    recordedCostMinor,
    completedVideoSeconds: completedSeconds,
  });

  return Object.freeze({
    completedVideoSeconds: completedSeconds,
    completedVideoStatus: statusOf(completedSeconds),
    renderWallClockMs,
    renderWallClockStatus: statusOf(renderWallClockMs),
    vcpuMinutes,
    vcpuMinutesStatus: statusOf(vcpuMinutes),
    gpuMinutes: typeof gpuMinutes === "number" && Number.isFinite(gpuMinutes) ? gpuMinutes : null,
    gpuMinutesStatus: statusOf(typeof gpuMinutes === "number" && Number.isFinite(gpuMinutes) ? gpuMinutes : null),
    storageBytesWritten: Number.isInteger(storageBytesWritten) ? storageBytesWritten : null,
    storageBytesWrittenStatus: statusOf(Number.isInteger(storageBytesWritten) ? storageBytesWritten : null),
    storageBytesRetained: Number.isInteger(storageBytesRetained) ? storageBytesRetained : null,
    storageBytesRetainedStatus: statusOf(Number.isInteger(storageBytesRetained) ? storageBytesRetained : null),
    objectCount: Number.isInteger(objectCount) ? objectCount : null,
    objectCountStatus: statusOf(Number.isInteger(objectCount) ? objectCount : null),
    bandwidthBytes: Number.isInteger(bandwidthBytes) && bandwidthBytes >= 0 ? bandwidthBytes : null,
    bandwidthStatus: statusOf(Number.isInteger(bandwidthBytes) && bandwidthBytes >= 0 ? bandwidthBytes : null),
    providerQuotaUsage,
    costBasis,
    currency,
    recordedCostMinor,
    costPerCompletedMinuteMinor,
    costPerCompletedMinuteStatus: statusOf(costPerCompletedMinuteMinor),
    environmentLabel,
    measurementConditions,
  });
}

/**
 * Summarizes telemetry rows without fabricating zeros for unmeasured fields.
 * A run with NULL storage or duration increments `unknownCount` rather than 0.
 */
export function summarizeProductionTelemetry(rows = []) {
  let runCount = 0;
  let measuredDurationRuns = 0;
  let totalCompletedVideoSeconds = 0;
  let measuredWallClockRuns = 0;
  let totalRenderWallClockMs = 0;
  let measuredVcpuRuns = 0;
  let totalVcpuMinutes = 0;
  let measuredGpuRuns = 0;
  let totalGpuMinutes = 0;
  let measuredStorageRuns = 0;
  let totalStorageBytesWritten = 0;
  let totalStorageBytesRetained = 0;
  let measuredBandwidthRuns = 0;
  let totalBandwidthBytes = 0;
  let unknownMetricRuns = 0;
  const currencyTotals = {};
  const quotaByProvider = {};

  for (const raw of rows) {
    const row = toSafeProductionTelemetryDto(raw);
    if (!row) continue;
    runCount += 1;

    let hasUnknown = false;
    if (row.completedVideoSeconds !== null) {
      measuredDurationRuns += 1;
      totalCompletedVideoSeconds += row.completedVideoSeconds;
    } else {
      hasUnknown = true;
    }
    if (row.renderWallClockMs !== null) {
      measuredWallClockRuns += 1;
      totalRenderWallClockMs += row.renderWallClockMs;
    } else {
      hasUnknown = true;
    }
    if (row.vcpuMinutes !== null) {
      measuredVcpuRuns += 1;
      totalVcpuMinutes += row.vcpuMinutes;
    } else {
      hasUnknown = true;
    }
    if (row.gpuMinutes !== null) {
      measuredGpuRuns += 1;
      totalGpuMinutes += row.gpuMinutes;
    } else {
      hasUnknown = true;
    }
    if (row.storageBytesWritten !== null) {
      measuredStorageRuns += 1;
      totalStorageBytesWritten += row.storageBytesWritten;
      totalStorageBytesRetained += row.storageBytesRetained ?? 0;
    } else {
      hasUnknown = true;
    }
    if (row.bandwidthBytes !== null) {
      measuredBandwidthRuns += 1;
      totalBandwidthBytes += row.bandwidthBytes;
    } else {
      hasUnknown = true;
    }
    if (row.costPerCompletedMinuteMinor === null) {
      hasUnknown = true;
    }
    if (hasUnknown) unknownMetricRuns += 1;

    if (row.recordedCostMinor !== null && row.currency) {
      if (!currencyTotals[row.currency]) {
        currencyTotals[row.currency] = {
          currency: row.currency,
          recordedCostMinor: 0,
          coveredCompletedMinutes: 0,
          costPerCompletedMinuteMinor: null,
        };
      }
      currencyTotals[row.currency].recordedCostMinor += row.recordedCostMinor;
      if (row.completedVideoSeconds !== null && row.completedVideoSeconds > 0) {
        currencyTotals[row.currency].coveredCompletedMinutes += row.completedVideoSeconds / 60;
      }
    }

    for (const q of row.providerQuotaUsage) {
      const key = `${q.provider}:${q.unit}`;
      if (!quotaByProvider[key]) {
        quotaByProvider[key] = { provider: q.provider, unit: q.unit, totalUnitsConsumed: 0 };
      }
      quotaByProvider[key].totalUnitsConsumed = Number(
        (quotaByProvider[key].totalUnitsConsumed + q.unitsConsumed).toFixed(4)
      );
    }
  }

  for (const entry of Object.values(currencyTotals)) {
    entry.costPerCompletedMinuteMinor =
      entry.coveredCompletedMinutes > 0
        ? Number((entry.recordedCostMinor / entry.coveredCompletedMinutes).toFixed(4))
        : null;
    entry.coveredCompletedMinutes = Number(entry.coveredCompletedMinutes.toFixed(4));
  }

  const totalCompletedMinutes = totalCompletedVideoSeconds > 0 ? totalCompletedVideoSeconds / 60 : null;
  const averageStorageBytesPerCompletedMinute =
    measuredStorageRuns > 0 && totalCompletedMinutes
      ? Math.round(totalStorageBytesWritten / totalCompletedMinutes)
      : null;
  const averageWallClockSecondsPerCompletedMinute =
    measuredWallClockRuns > 0 && totalCompletedMinutes
      ? Number(((totalRenderWallClockMs / 1000) / totalCompletedMinutes).toFixed(3))
      : null;

  return Object.freeze({
    runCount,
    measuredDurationRuns,
    totalCompletedVideoSeconds: measuredDurationRuns > 0 ? Number(totalCompletedVideoSeconds.toFixed(3)) : null,
    measuredWallClockRuns,
    totalRenderWallClockMs: measuredWallClockRuns > 0 ? totalRenderWallClockMs : null,
    measuredVcpuRuns,
    totalVcpuMinutes: measuredVcpuRuns > 0 ? Number(totalVcpuMinutes.toFixed(4)) : null,
    measuredGpuRuns,
    totalGpuMinutes: measuredGpuRuns > 0 ? Number(totalGpuMinutes.toFixed(4)) : null,
    measuredStorageRuns,
    totalStorageBytesWritten: measuredStorageRuns > 0 ? totalStorageBytesWritten : null,
    totalStorageBytesRetained: measuredStorageRuns > 0 ? totalStorageBytesRetained : null,
    measuredBandwidthRuns,
    totalBandwidthBytes: measuredBandwidthRuns > 0 ? totalBandwidthBytes : null,
    averageStorageBytesPerCompletedMinute,
    averageWallClockSecondsPerCompletedMinute,
    unknownMetricRuns,
    byCurrency: Object.freeze(currencyTotals),
    providerQuotaTotals: Object.freeze(Object.values(quotaByProvider)),
  });
}
