/**
 * ST Production House — Role-Based Cloud Runtime Environment Contract (G12).
 *
 * Enforces fail-closed environment validation across separated G12 planes:
 *   - control-plane (`server.js`)
 *   - migrate (`npm run migrate`)
 *   - scheduler (`src/runtime/schedulerEntrypoint.js`)
 *   - worker (`src/runtime/workerEntrypoint.js`)
 *   - watchdog (`src/runtime/watchdogEntrypoint.js`)
 *
 * Security & Honesty Rules:
 *   - Never emits secret values, connection passwords, or Vault tokens.
 *   - Refuses `STPH_DEMO_STORAGE=1` whenever `NODE_ENV=production`.
 *   - Requires HTTPS-only remote endpoints per AGENTS.md R3.
 */

import { pathToFileURL } from "node:url";
import { isObjectStorageConfigured, validateObjectStorageEndpoint } from "../storage/objectStorage.js";

export const RUNTIME_ROLES = Object.freeze([
  "control-plane",
  "migrate",
  "scheduler",
  "worker",
  "watchdog",
]);

const ROLE_SET = new Set(RUNTIME_ROLES);

function isPositiveIntString(raw, min = 1, max = Number.MAX_SAFE_INTEGER) {
  if (raw === undefined || raw === null || raw === "") return true;
  const num = Number(raw);
  return Number.isSafeInteger(num) && num >= min && num <= max;
}

function hasDatabaseEnv(env) {
  return Boolean(
    env.DATABASE_URL ||
    env.POSTGRES_URL ||
    env.PGHOST ||
    env.POSTGRES_HOST
  );
}

function isUrlValidForControlPlane(raw, env) {
  if (!raw) return { ok: true };
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    return { ok: false, code: "CONTROL_PLANE_URL_INVALID" };
  }
  const proto = parsed.protocol.toLowerCase();
  const host = parsed.hostname.toLowerCase();
  const isLoopback = host === "localhost" || host === "127.0.0.1" || host === "0.0.0.0";
  const isSingleLabelInternalHost = !host.includes(".") && /^[a-z0-9-]+$/.test(host);
  const allowInternalServiceHttp =
    env.STPH_ALLOW_INTERNAL_HTTP === "1" && isSingleLabelInternalHost;

  if (proto === "https:") return { ok: true };
  if (proto === "http:" && (isLoopback || allowInternalServiceHttp)) return { ok: true };
  return { ok: false, code: "CONTROL_PLANE_HTTPS_REQUIRED" };
}

export function validateRuntimeEnv({ role = "control-plane", env = process.env } = {}) {
  if (!ROLE_SET.has(role)) {
    const err = new Error("RUNTIME_ROLE_INVALID");
    err.code = "RUNTIME_ROLE_INVALID";
    throw err;
  }

  const errors = [];
  const warnings = [];
  const isProduction = env.NODE_ENV === "production";
  const wantsDemo = env.STPH_DEMO_STORAGE === "1";
  const strictPostgres = env.STPH_STRICT_POSTGRES === "1";
  const dbConfigured = hasDatabaseEnv(env);
  const objectStorageConfigured = isObjectStorageConfigured(env);
  const secretManagerAdapter = env.STPH_SECRET_MANAGER_ADAPTER?.trim() || null;
  const secretManagerConfigured = Boolean(secretManagerAdapter);

  // Rule 3: Demo non-durable storage is strictly forbidden in production across every plane.
  if (isProduction && wantsDemo) {
    errors.push({
      code: "PRODUCTION_DEMO_STORAGE_REFUSED",
      message: "STPH_DEMO_STORAGE=1 cannot be used when NODE_ENV=production.",
    });
  }

  // Planes 1b/3/7 (migrate, scheduler, worker, watchdog) require real PostgreSQL custody.
  if (role !== "control-plane" && !dbConfigured) {
    errors.push({
      code: "DATABASE_CONFIG_REQUIRED",
      message: `Role '${role}' requires DATABASE_URL, POSTGRES_URL, or PGHOST/PGDATABASE.`,
    });
  }

  if (role === "control-plane" && strictPostgres && !dbConfigured) {
    errors.push({
      code: "STRICT_POSTGRES_DATABASE_REQUIRED",
      message: "STPH_STRICT_POSTGRES=1 requires DATABASE_URL or PGHOST configuration.",
    });
  }

  if (role === "control-plane" && isProduction && !dbConfigured && !strictPostgres) {
    warnings.push({
      code: "NO_DATABASE_CONFIGURED",
      message: "Control plane will boot honestly degraded (503 /api/ready) until DATABASE_URL is supplied.",
    });
  }

  // Durable secret custody check (Rules 4, 17).
  if (isProduction && secretManagerAdapter === "builtin-env") {
    warnings.push({
      code: "NON_DURABLE_SECRET_CUSTODY_IN_PRODUCTION",
      message: "STPH_SECRET_MANAGER_ADAPTER=builtin-env is non-durable; configure vault-http for production OAuth.",
    });
  }
  if (env.STPH_REQUIRE_SECRET_MANAGER === "1" && !secretManagerConfigured) {
    errors.push({
      code: "SECRET_MANAGER_REQUIRED",
      message: "STPH_REQUIRE_SECRET_MANAGER=1 requires STPH_SECRET_MANAGER_ADAPTER.",
    });
  }

  // Object storage checks (Plane 4).
  const partialObjectStorage = Boolean(
    env.STPH_OBJECT_STORAGE_ENDPOINT ||
    env.STPH_OBJECT_STORAGE_BUCKET ||
    env.STPH_OBJECT_STORAGE_ACCESS_KEY_ID ||
    env.STPH_OBJECT_STORAGE_SECRET_ACCESS_KEY
  );
  if (partialObjectStorage && !objectStorageConfigured) {
    errors.push({
      code: "OBJECT_STORAGE_PARTIAL_CONFIG",
      message: "Incomplete S3 object storage variables; set ENDPOINT, BUCKET, ACCESS_KEY_ID, and SECRET_ACCESS_KEY.",
    });
  }
  if (objectStorageConfigured) {
    try {
      validateObjectStorageEndpoint(env.STPH_OBJECT_STORAGE_ENDPOINT, env);
    } catch (err) {
      errors.push({
        code: err.code || "OBJECT_STORAGE_ENDPOINT_INVALID",
        message: "STPH_OBJECT_STORAGE_ENDPOINT failed validation.",
      });
    }
  }
  if (env.STPH_REQUIRE_OBJECT_STORAGE === "1" && !objectStorageConfigured) {
    errors.push({
      code: "OBJECT_STORAGE_REQUIRED",
      message: "STPH_REQUIRE_OBJECT_STORAGE=1 requires complete STPH_OBJECT_STORAGE_* settings.",
    });
  }
  if (role === "worker" && env.STPH_ENABLE_REAL_MEDIA === "1" && !objectStorageConfigured) {
    warnings.push({
      code: "OBJECT_STORAGE_UNCONFIGURED_FOR_WORKER",
      message: "Worker real-media artifacts stay local to STPH_MEDIA_ROOT until STPH_OBJECT_STORAGE_* is configured.",
    });
  }

  // Numeric timing/concurrency guards.
  if (!isPositiveIntString(env.STPH_SCHEDULER_TICK_MINUTES, 1, 1440)) {
    errors.push({
      code: "SCHEDULER_TICK_MINUTES_INVALID",
      message: "STPH_SCHEDULER_TICK_MINUTES must be an integer between 1 and 1440.",
    });
  }
  if (!isPositiveIntString(env.STPH_WORKER_CONCURRENCY, 1, 16)) {
    errors.push({
      code: "WORKER_CONCURRENCY_INVALID",
      message: "STPH_WORKER_CONCURRENCY must be an integer between 1 and 16.",
    });
  }
  if (!isPositiveIntString(env.STPH_WORKER_LEASE_SECONDS, 15, 900)) {
    errors.push({
      code: "WORKER_LEASE_SECONDS_INVALID",
      message: "STPH_WORKER_LEASE_SECONDS must be an integer between 15 and 900.",
    });
  }
  if (!isPositiveIntString(env.STPH_WATCHDOG_INTERVAL_MS, 5000, 3_600_000)) {
    errors.push({
      code: "WATCHDOG_INTERVAL_INVALID",
      message: "STPH_WATCHDOG_INTERVAL_MS must be between 5000 and 3600000 ms.",
    });
  }

  const cpUrlCheck = isUrlValidForControlPlane(env.STPH_CONTROL_PLANE_HEALTH_URL, env);
  if (!cpUrlCheck.ok) {
    errors.push({
      code: cpUrlCheck.code,
      message: "STPH_CONTROL_PLANE_HEALTH_URL must be HTTPS (except loopback).",
    });
  }

  if (isProduction && role === "control-plane" && env.TRUST_PROXY_HOPS === undefined) {
    warnings.push({
      code: "TRUST_PROXY_HOPS_UNSET",
      message: "Set TRUST_PROXY_HOPS accurately behind cloud TLS proxies for rate-limit IP fidelity.",
    });
  }

  return Object.freeze({
    ok: errors.length === 0,
    role,
    environment: isProduction ? "production" : env.NODE_ENV || "development",
    databaseConfigured: dbConfigured,
    objectStorageConfigured,
    secretManagerConfigured,
    secretManagerAdapter: secretManagerAdapter ?? "unconfigured",
    warnings: Object.freeze(warnings),
    errors: Object.freeze(errors),
  });
}

export function assertValidRuntimeEnv({ role, env = process.env } = {}) {
  const report = validateRuntimeEnv({ role, env });
  if (!report.ok) {
    const err = new Error(`RUNTIME_ENV_CONTRACT_FAILED:${report.errors.map((e) => e.code).join(",")}`);
    err.code = "RUNTIME_ENV_CONTRACT_FAILED";
    err.report = report;
    throw err;
  }
  return report;
}

const isCli =
  typeof process.argv[1] === "string" &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isCli) {
  const role = process.argv[2] || process.env.STPH_RUNTIME_ROLE || "control-plane";
  const report = validateRuntimeEnv({ role, env: process.env });
  console.log(JSON.stringify(report, null, 2));
  if (!report.ok) process.exit(1);
}
