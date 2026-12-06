/**
 * ST Production House — Independent Cloud Worker Plane Entrypoint (G12).
 * (Blueprint §8.1–§8.2, §19.7 Plane 3 Production Workers)
 *
 * Isolates heavy media rendering / TTS / FFmpeg assembly and Director stage
 * execution into restartable worker container(s) separate from the HTTP API
 * control plane:
 *   - Connects directly to PostgreSQL 15+ (never dependent on web UI process)
 *   - Validates runtime env fail-closed (`assertValidRuntimeEnv({ role: "worker" })`)
 *   - Checks S3 object-storage reachability when configured/required
 *   - Starts `ProductionWorkerLoop` + optional `DirectorWorkerRuntime` (with
 *     automatic expired-lease recovery on boot and periodic sweep)
 *   - Drains gracefully on SIGTERM / SIGINT
 */

import { mkdir } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { assertValidRuntimeEnv } from "./envContract.js";
import { createPostgresAdapter } from "../db/index.js";
import {
  AgentRepository,
  EvidenceLedgerRepository,
  JobRepository,
  configureRepositoryAdapter,
} from "../catalog/repositories.js";
import { ProductionRepository } from "../catalog/productionRepository.js";
import { DirectorScheduleRepository } from "../catalog/scheduleRepository.js";
import { generateSanitizedWorkerContext } from "../catalog/creativeCharter.js";
import { createRealMediaRunnerFactory } from "../catalog/server.js";
import { ProductionWorkerLoop } from "../pipeline/workerLoop.js";
import { localMotionEnabled } from "../pipeline/motionStage.js";
import { PostgresDirectorFleetRepository } from "../fleet/fleetRepository.js";
import { PostgresDirectorWorkerRepository } from "../fleet/workerRepository.js";
import { createStageHandlerRegistry } from "../worker/stageHandlers.js";
import { createDirectorWorkerRuntime } from "../worker/workerRuntime.js";
import { createObjectStorageFromEnv } from "../storage/objectStorage.js";

export async function bootWorkerPlane({ env = process.env, logger = console } = {}) {
  const envReport = assertValidRuntimeEnv({ role: "worker", env });
  const postgres = createPostgresAdapter();
  await postgres.query("SELECT 1");
  configureRepositoryAdapter(postgres);

  const objectStorage = createObjectStorageFromEnv(env);
  if (objectStorage) {
    try {
      await objectStorage.headBucket();
      logger.log(JSON.stringify({ level: "info", code: "WORKER_OBJECT_STORAGE_HEALTHY", bucket: objectStorage.bucket }));
    } catch (error) {
      if (env.STPH_REQUIRE_OBJECT_STORAGE === "1") {
        await postgres.closePool().catch(() => {});
        throw error;
      }
      logger.warn(JSON.stringify({ level: "warn", code: "WORKER_OBJECT_STORAGE_DEGRADED", errorCode: error?.code ?? "CHECK_FAILED" }));
    }
  }

  let executorRunnerFactory = null;
  if (env.STPH_ENABLE_REAL_MEDIA === "1") {
    const { bindProductionRunner } = await import("../pipeline/productionExecutorRunner.js");
    const { createNodeMediaTransports } = await import("../media/nodeMediaTransport.js");
    const transports = createNodeMediaTransports();
    const mediaRoot =
      typeof env.STPH_MEDIA_ROOT === "string" && env.STPH_MEDIA_ROOT.length > 0
        ? env.STPH_MEDIA_ROOT
        : path.join(process.cwd(), "artifacts", "media");
    const mediaPaths = {
      audio: path.join(mediaRoot, "audio"),
      visual: path.join(mediaRoot, "visuals"),
      motion: path.join(mediaRoot, "motion"),
      episode: path.join(mediaRoot, "episodes"),
      thumbnail: path.join(mediaRoot, "thumbnails"),
      runPrefix: "episode",
    };
    await mkdir(mediaPaths.audio, { recursive: true });
    await mkdir(mediaPaths.visual, { recursive: true });
    await mkdir(mediaPaths.motion, { recursive: true });
    await mkdir(mediaPaths.episode, { recursive: true });
    await mkdir(mediaPaths.thumbnail, { recursive: true });
    executorRunnerFactory = await createRealMediaRunnerFactory({ bindProductionRunner, transports, mediaPaths });
  }

  const agentsRepo = new AgentRepository();
  const scheduleRepo = new DirectorScheduleRepository(postgres);

  const productionWorker = new ProductionWorkerLoop({
    jobsRepository: new JobRepository(),
    productionRepository: new ProductionRepository(postgres),
    evidenceLedger: new EvidenceLedgerRepository(),
    enabledAgentsProvider: async () => (await agentsRepo.list()).filter((a) => a.enabled !== false),
    executorRunnerFactory,
    directorScheduleProvider: async ({ ownerId, agentId }) => {
      const records = await scheduleRepo.listScheduleRecords(ownerId, { agentIds: [agentId] });
      return records.length > 0 ? records[0].settings : null;
    },
    creativeContextProvider: ({ agentId }) => generateSanitizedWorkerContext(agentId),
    creativeContextEnabled: env.HERMES_CREATIVE_CONTEXT === "enabled",
    motionEnabled: localMotionEnabled(),
    log: (msg) => logger.log(msg),
  });
  productionWorker.start();

  let directorWorker = null;
  if (env.STPH_DIRECTOR_WORKERS === "1") {
    const fleetRepo = new PostgresDirectorFleetRepository(postgres.pool);
    const workerRepo = new PostgresDirectorWorkerRepository(postgres.pool, { fleet: fleetRepo });
    const environment = env.NODE_ENV === "test" ? "TEST" : "PRODUCTION";
    const stageTypes = (env.STPH_WORKER_STAGES || "RESEARCH,SCRIPT,CHARACTERS")
      .split(",")
      .map((v) => v.trim())
      .filter(Boolean);
    const capabilities = (env.STPH_WORKER_CAPABILITIES || "document.structure,metadata.validation")
      .split(",")
      .map((v) => v.trim())
      .filter(Boolean);
    const directorScope = (env.STPH_WORKER_DIRECTORS || "")
      .split(",")
      .map((v) => v.trim())
      .filter(Boolean);
    const workerKey = env.STPH_WORKER_KEY || `stph-director-worker-${process.pid}`;

    const registry = createStageHandlerRegistry({
      artifactsRoot: env.STPH_WORKER_ARTIFACTS_ROOT || null,
      environment,
      ffprobeAvailable: env.STPH_WORKER_FFPROBE === "0" ? false : null,
    });

    directorWorker = createDirectorWorkerRuntime({
      repository: workerRepo,
      fleet: fleetRepo,
      registry,
      workerKey,
      instanceId: env.STPH_INSTANCE_ID || `worker-runtime-${process.pid}`,
      stageTypes,
      capabilities,
      directorScope,
      concurrency: Number(env.STPH_WORKER_CONCURRENCY) || 1,
      leaseSeconds: Number(env.STPH_WORKER_LEASE_SECONDS) || 60,
      heartbeatSeconds: Number(env.STPH_WORKER_HEARTBEAT_SECONDS) || 20,
      pollIntervalMs: Number(env.STPH_WORKER_POLL_MS) || 1000,
      artifactsRoot: env.STPH_WORKER_ARTIFACTS_ROOT || null,
      environment,
      testFixture: false,
      logger,
    });

    await directorWorker.register();
    void directorWorker.start().catch((error) => {
      logger.error(
        JSON.stringify({
          level: "error",
          code: "DIRECTOR_WORKER_LOOP_FAILED",
          errorName: error?.name || "Error",
        })
      );
    });
  }

  logger.log(
    JSON.stringify({
      level: "info",
      code: "CLOUD_WORKER_PLANE_STARTED",
      realMediaEnabled: env.STPH_ENABLE_REAL_MEDIA === "1",
      directorWorkersEnabled: directorWorker !== null,
      objectStorageConfigured: objectStorage !== null,
      environment: envReport.environment,
    })
  );

  let closed = false;
  return {
    envReport,
    productionWorker,
    directorWorker,
    stop: async (reason = "Shutdown") => {
      if (closed) return;
      closed = true;
      productionWorker.stop();
      if (directorWorker) {
        await directorWorker.stop({ reason });
      }
      await postgres.closePool();
      logger.log(JSON.stringify({ level: "info", code: "CLOUD_WORKER_PLANE_STOPPED", reason }));
    },
  };
}

const isCli =
  typeof process.argv[1] === "string" &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isCli) {
  let runtime = null;
  let keepalive = null;

  const shutdown = async (signal) => {
    if (keepalive) clearInterval(keepalive);
    try {
      await runtime?.stop(signal);
    } finally {
      process.exit(0);
    }
  };

  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));

  bootWorkerPlane()
    .then((started) => {
      runtime = started;
      keepalive = setInterval(() => {}, 60_000);
    })
    .catch((err) => {
      console.error(
        JSON.stringify({
          level: "error",
          code: err?.code || "CLOUD_WORKER_PLANE_BOOT_FAILED",
          errorName: err?.name || "Error",
        })
      );
      process.exit(1);
    });
}
