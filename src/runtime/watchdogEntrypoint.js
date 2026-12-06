/**
 * ST Production House — Cloud Watchdog & Recovery Reconciler (G12).
 * (Blueprint §9 C6/C11, §19.7 Plane 7 Monitoring and Recovery)
 *
 * Runs independently of the web API server and production workers:
 *   1. Probes PostgreSQL connectivity (`SELECT 1`).
 *   2. Optionally probes Control Plane `/api/ready` endpoint.
 *   3. Probes Object Storage bucket health (`headBucket`) if configured.
 *   4. Reclaims expired leases in `jobs` (`reclaimExpiredLeases` per active agent)
 *      AND `director_tasks` (`PostgresDirectorFleetRepository.recoverExpiredLeases`).
 *   5. Detects stalled leased/running jobs and dead-lettered jobs.
 *   6. Records a durable heartbeat & findings row in `cloud_watchdog_heartbeats`
 *      (`sql/053_telemetry_bandwidth_and_cloud_watchdog.sql`).
 */

import { pathToFileURL } from "node:url";

import { assertValidRuntimeEnv } from "./envContract.js";
import { createPostgresAdapter } from "../db/index.js";
import { reclaimExpiredLeases } from "../jobs/lifecycle/jobLifecycle.js";
import { PostgresDirectorFleetRepository } from "../fleet/fleetRepository.js";
import { createObjectStorageFromEnv } from "../storage/objectStorage.js";

const DEFAULT_WATCHDOG_INTERVAL_MS = 30_000;
const DEFAULT_STALE_JOB_MINUTES = 30;

async function probeControlPlaneReady(url, fetchImpl) {
  if (!url) return null;
  try {
    const res = await fetchImpl(url, {
      method: "GET",
      signal: AbortSignal.timeout(5000),
    });
    return res.ok === true;
  } catch {
    return false;
  }
}

async function probeObjectStorage(objectStorage) {
  if (!objectStorage) return "unconfigured";
  try {
    const res = await objectStorage.headBucket();
    return res?.healthy === true ? "healthy" : "degraded";
  } catch {
    return "degraded";
  }
}

export async function runWatchdogCycle({
  db,
  fleetRepo = null,
  objectStorage = null,
  controlPlaneHealthUrl = null,
  fetchImpl = globalThis.fetch,
  reclaimJobsFn = reclaimExpiredLeases,
  staleJobMinutes = DEFAULT_STALE_JOB_MINUTES,
  instanceId = `watchdog-${process.pid}`,
  environmentLabel = process.env.NODE_ENV || "development",
  logger = console,
} = {}) {
  const findings = [];
  let databaseHealthy = false;
  let reclaimedJobLeases = 0;
  let recoveredDirectorTasks = 0;
  let stalledJobsDetected = 0;
  let deadLetterJobsDetected = 0;

  const [controlPlaneReady, objectStorageStatus] = await Promise.all([
    probeControlPlaneReady(controlPlaneHealthUrl, fetchImpl),
    probeObjectStorage(objectStorage),
  ]);

  if (controlPlaneReady === false) {
    findings.push({ code: "CONTROL_PLANE_UNHEALTHY", severity: "critical" });
  }
  if (objectStorageStatus === "degraded") {
    findings.push({ code: "OBJECT_STORAGE_DEGRADED", severity: "warning" });
  }

  if (db && typeof db.query === "function") {
    try {
      await db.query("SELECT 1");
      databaseHealthy = true;
    } catch {
      databaseHealthy = false;
      findings.push({ code: "DATABASE_UNREACHABLE", severity: "critical" });
    }
  } else {
    findings.push({ code: "DATABASE_UNCONFIGURED", severity: "critical" });
  }

  if (databaseHealthy) {
    try {
      const agentRes = await db.query("SELECT id FROM agents ORDER BY id ASC;");
      for (const row of agentRes.rows ?? []) {
        const reclaimed = await reclaimJobsFn(db, { agentId: row.id });
        if (Array.isArray(reclaimed)) {
          reclaimedJobLeases += reclaimed.length;
        }
      }
      if (reclaimedJobLeases > 0) {
        findings.push({
          code: "EXPIRED_JOB_LEASES_RECLAIMED",
          severity: "warning",
          count: reclaimedJobLeases,
        });
      }
    } catch (error) {
      findings.push({
        code: "JOB_LEASE_SWEEP_FAILED",
        severity: "warning",
        errorCode: error?.code ?? "SWEEP_FAILED",
      });
    }

    if (fleetRepo && typeof fleetRepo.recoverExpiredLeases === "function") {
      try {
        const recovered = await fleetRepo.recoverExpiredLeases();
        recoveredDirectorTasks = Array.isArray(recovered) ? recovered.length : 0;
        if (recoveredDirectorTasks > 0) {
          findings.push({
            code: "EXPIRED_DIRECTOR_TASKS_RECOVERED",
            severity: "warning",
            count: recoveredDirectorTasks,
          });
        }
      } catch (error) {
        findings.push({
          code: "DIRECTOR_LEASE_RECOVERY_FAILED",
          severity: "warning",
          errorCode: error?.code ?? "RECOVERY_FAILED",
        });
      }
    }

    try {
      const queueRes = await db.query(
        `SELECT
           count(*) FILTER (
             WHERE status IN ('leased', 'running')
               AND updated_at < now() - ($1::integer * interval '1 minute')
           )::integer AS stalled_count,
           count(*) FILTER (WHERE status = 'dead_letter')::integer AS dead_letter_count
         FROM jobs;`,
        [Math.max(1, Number(staleJobMinutes) || DEFAULT_STALE_JOB_MINUTES)]
      );
      stalledJobsDetected = Number(queueRes.rows?.[0]?.stalled_count ?? 0);
      deadLetterJobsDetected = Number(queueRes.rows?.[0]?.dead_letter_count ?? 0);

      if (stalledJobsDetected > 0) {
        findings.push({ code: "STALLED_JOBS_DETECTED", severity: "warning", count: stalledJobsDetected });
      }
      if (deadLetterJobsDetected > 0) {
        findings.push({ code: "DEAD_LETTER_JOBS_PRESENT", severity: "warning", count: deadLetterJobsDetected });
      }
    } catch {
      findings.push({ code: "QUEUE_HEALTH_QUERY_FAILED", severity: "warning" });
    }

    try {
      await db.query(
        `INSERT INTO cloud_watchdog_heartbeats (
           instance_id,
           environment_label,
           control_plane_ready,
           database_healthy,
           object_storage_status,
           reclaimed_job_leases,
           recovered_director_tasks,
           stalled_jobs_detected,
           dead_letter_jobs_detected,
           findings
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb)`,
        [
          instanceId,
          environmentLabel,
          controlPlaneReady,
          databaseHealthy,
          objectStorageStatus,
          reclaimedJobLeases,
          recoveredDirectorTasks,
          stalledJobsDetected,
          deadLetterJobsDetected,
          JSON.stringify(findings),
        ]
      );
    } catch {
      findings.push({ code: "WATCHDOG_HEARTBEAT_PERSIST_FAILED", severity: "warning" });
    }
  }

  const report = Object.freeze({
    code: "CLOUD_WATCHDOG_CYCLE",
    instanceId,
    checkedAt: new Date().toISOString(),
    controlPlaneReady,
    databaseHealthy,
    objectStorageStatus,
    reclaimedJobLeases,
    recoveredDirectorTasks,
    stalledJobsDetected,
    deadLetterJobsDetected,
    findings: Object.freeze(findings),
  });

  logger?.log?.(JSON.stringify(report));
  return report;
}

export async function bootWatchdogPlane({ env = process.env, logger = console } = {}) {
  const envReport = assertValidRuntimeEnv({ role: "watchdog", env });
  const postgres = createPostgresAdapter();
  const fleetRepo = new PostgresDirectorFleetRepository(postgres.pool);
  const objectStorage = createObjectStorageFromEnv(env);
  const intervalMs = Math.max(5000, Number(env.STPH_WATCHDOG_INTERVAL_MS) || DEFAULT_WATCHDOG_INTERVAL_MS);
  const staleJobMinutes = Math.max(1, Number(env.STPH_WATCHDOG_STALE_JOB_MINUTES) || DEFAULT_STALE_JOB_MINUTES);
  const instanceId = env.STPH_INSTANCE_ID || `watchdog-${process.pid}`;
  const controlPlaneHealthUrl = env.STPH_CONTROL_PLANE_HEALTH_URL?.trim() || null;

  let running = false;
  const runSafe = async () => {
    if (running) return null;
    running = true;
    try {
      return await runWatchdogCycle({
        db: postgres,
        fleetRepo,
        objectStorage,
        controlPlaneHealthUrl,
        staleJobMinutes,
        instanceId,
        environmentLabel: envReport.environment,
        logger,
      });
    } finally {
      running = false;
    }
  };

  await runSafe();
  const timer = setInterval(() => void runSafe(), intervalMs);

  logger.log(
    JSON.stringify({
      level: "info",
      code: "CLOUD_WATCHDOG_STARTED",
      instanceId,
      intervalMs,
      environment: envReport.environment,
    })
  );

  let closed = false;
  return {
    envReport,
    runNow: runSafe,
    stop: async (reason = "Shutdown") => {
      if (closed) return;
      closed = true;
      clearInterval(timer);
      await postgres.closePool();
      logger.log(JSON.stringify({ level: "info", code: "CLOUD_WATCHDOG_STOPPED", reason }));
    },
  };
}

const isCli =
  typeof process.argv[1] === "string" &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isCli) {
  let runtime = null;

  const shutdown = async (signal) => {
    try {
      await runtime?.stop(signal);
    } finally {
      process.exit(0);
    }
  };

  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));

  bootWatchdogPlane()
    .then((started) => {
      runtime = started;
    })
    .catch((err) => {
      console.error(
        JSON.stringify({
          level: "error",
          code: err?.code || "CLOUD_WATCHDOG_BOOT_FAILED",
          errorName: err?.name || "Error",
        })
      );
      process.exit(1);
    });
}
