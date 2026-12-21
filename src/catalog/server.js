/**
 * ST Production House — main API surface.
 *
 * Storage modes (chosen by server.js via configureRuntime):
 *   - postgres (production): DATABASE_URL / PG* env, migrations from sql/.
 *   - demo (STPH_DEMO_STORAGE=1): labeled non-durable adapter so the complete
 *     product runs without a DB server. /api/health reports storage:"demo".
 *
 * Security posture preserved from the reviewed codebase: strict body limits,
 * security headers, session auth (HttpOnly cookie for the console; bearer
 * header still accepted for non-browser API clients but never returned in
 * JSON), CSRF on cookie mutations, MFA assurance enforced server-side,
 * parameterized repositories, safe DTO serialization, allowlisted
 * public error codes.
 *
 * New in this surface:
 *   - GET /api/channels + GET /api/channels/:id — the multi-channel anime
 *     production view (public channel brands; internal agent names never leave).
 *   - POST /api/productions — queue an episode production job for a channel.
 *   - GET /api/metrics — authenticated operational counters.
 *   - First-owner bootstrap: BOOTSTRAP_OWNER_EMAIL/PASSWORD are consumed at
 *     boot; POST /api/auth/register is open only until the first owner exists
 *     in demo/dev, and in production additionally requires the one-time
 *     BOOTSTRAP_OWNER_TOKEN header (disabled entirely without it).
 */

import express from "express";
import { registerOwner, loginOwner, logoutSession, validateAndRetrieveSession, generateCsrfToken, verifyCsrfToken, enrollTotpMfa, confirmTotpMfa, verifyTotpAndElevateSession, recordAuditEvent, requireOwnerRole, listAuditEvents, normalizeEmail, isMfaAssuranceRequired, isPasswordOnlySessionRouteAllowed } from "./ownerAuthentication.js";
import { bootstrapOwner } from "./bootstrap.js";
import { OwnerRepository, SessionRepository, AgentRepository, JobRepository, PublishingRepository, EvidenceLedgerRepository, AuditRepository, configureRepositoryAdapter } from "./repositories.js";
import { createPostgresAdapter, sanitizeError } from "../db/index.js";
import { createDemoStorageAdapter } from "../db/demoStorageAdapter.js";
import { createContentRunsRouter } from "../api/contentRunsRouter.js";
import { createProviderCatalogRouter, createDirectorConnectionsRouter } from "../api/directorConnectionsRouter.js";
import { createYouTubeOAuthRouter } from "../api/youtubeOAuthRouter.js";
import { createSocialOAuthRouter } from "../api/socialOAuthRouter.js";
import { loadConfiguredSecretManager, isSecretManagerConfigured } from "../credentials/oauthSecretManagerAdapter.js";
import { setYouTubeOAuthRuntime, getYouTubeOAuthRuntime, YouTubeOAuthService } from "./youtubeOAuthService.js";
import { setSocialOAuthRuntime } from "./socialOAuthService.js";
import { executeYouTubePublish } from "../publishing/youtubePublishExecution.js";
import { createHermesRouter } from "../api/hermesRouter.js";
import { createDirectorScheduleRouter } from "../api/directorScheduleRouter.js";
import { createCanonicalDirectorRouter } from "./canonicalDirectorServer.js";
import { enforceOperationalActive } from "./canonicalDirectorLifecycle.js";
import { lifecycleRefusalCode } from "./directorLifecycle.js";
import { DirectorScheduleRepository } from "./scheduleRepository.js";
import {
  createBackgroundSchedulerTrigger,
  runAllDirectorScheduleTicks,
  parseSchedulerIntervalMinutes,
  SCHEDULE_TRIGGER_ENABLED_ENV,
} from "../scheduling/backgroundSchedulerTrigger.js";
import { createOwnerControlRouter } from "../api/ownerControlRouter.js";
import { PostgresOwnerControlStore } from "../api/ownerControlStore.js";
import { createVoiceProfile, declareTtsProviderCapabilities } from "../media/ttsAdapter.js";
import { createVisualStyleProfile, declareVisualProviderCapabilities } from "../media/visualAdapter.js";
import { ProductionRepository, isKnownPlatform, isValidChannelSlug } from "../catalog/productionRepository.js";
import { DirectorWorkspaceRepository } from "../catalog/directorWorkspaceRepository.js";
import { evaluatePublishGate, runEpisodePipeline } from "../pipeline/episodePipeline.js";
import { generateStudioEpisodePackage } from "../pipeline/studioProductionEngine.js";
import { localMotionEnabled } from "../pipeline/motionStage.js";
import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { generateSanitizedWorkerContext } from "./creativeCharter.js";
import { ForgeControlPlane } from "../forge/forgeControlPlane.js";
import { createForgeControlRouter } from "../forge/forgeControlRouter.js";
import { PostgresForgeRepository } from "../forge/postgresForgeRepository.js";
import {
  NOTIFICATION_KIND,
  PostgresPublishingApprovalRepository,
  ownerNotificationDedupeKey,
} from "../publishing/publishingApprovalRepository.js";
import { DemoPublishingApprovalRepository } from "../publishing/demoPublishingApprovalRepository.js";
import {
  PublishingApprovalDeadlineWorker,
  buildOwnerApprovalRequestNotification,
  createOwnerInboxNotifier,
} from "../publishing/publishingApprovalDeadlineWorker.js";
import { approvalDto, createPublishingApprovalRouter } from "../api/publishingApprovalRouter.js";
import { PostgresNotificationRepository } from "../notifications/notificationRepository.js";
import { createChannelRegistry } from "../notifications/notificationChannels.js";
import { NotificationDeliveryWorker } from "../notifications/notificationDeliveryWorker.js";
import { PostgresDailyReportRepository } from "../reporting/dailyReportRepository.js";
import { DailyReportService } from "../reporting/dailyReportService.js";
import { DailyReportSchedulerWorker } from "../reporting/dailyReportScheduler.js";
import { createNotificationRouter } from "../api/notificationRouter.js";
import { createForgeReportRouter } from "../api/forgeReportRouter.js";
import { createFleetRouter } from "../api/fleetRouter.js";
import { PostgresDirectorFleetRepository } from "../fleet/fleetRepository.js";
import { HermesFleetManager } from "../fleet/hermesFleetManager.js";
import { FleetHealthService } from "../fleet/fleetHealthService.js";
import { PostgresDirectorWorkerRepository } from "../fleet/workerRepository.js";
import { PostgresContentPackageReadRepository } from "../fleet/contentPackageReadRepository.js";
import { PostgresDirectorBrainRepository } from "../fleet/directorBrainRepository.js";
import {
  CANONICAL_50_DIRECTORS,
  SPECIALIST_WORKER_MODES,
  GOVERNANCE_ROLES,
  REFERENCE_PILOT_DIRECTOR_ID,
  CANONICAL_50_DIRECTOR_IDS,
} from "../fleet/directorBrainTemplate.js";
import { PUBLISHING_DESTINATIONS } from "../publishing/destinationCatalog.js";
import { createStageHandlerRegistry } from "../worker/stageHandlers.js";
import { createDirectorWorkerRuntime } from "../worker/workerRuntime.js";
import { createDirectorCommunicationRouter } from "../communication/directorCommunicationRouter.js";
import { DirectorCommunicationService } from "../communication/directorCommunicationService.js";
import { PostgresConversationRepository } from "../communication/postgresConversationRepository.js";
import { createEccQueueRouter } from "../api/eccQueueRouter.js";
import { PostgresEccQueueRepository } from "../forge/postgresEccQueueRepository.js";
import { createCommercialRouter } from "../api/commercialRouter.js";
import { PostgresCommercialRepository } from "../commercial/postgresCommercialRepository.js";
import { createTelemetryRouter } from "../api/telemetryRouter.js";
import { PostgresTelemetryRepository } from "../production/postgresTelemetryRepository.js";
import { createContinuityRouter } from "../api/continuityRouter.js";
import { PostgresContinuityRepository } from "../characters/postgresContinuityRepository.js";
import { isObjectStorageConfigured } from "../storage/objectStorage.js";
import { createDashboardAnalyticsRouter } from "../api/dashboardAnalyticsRouter.js";
import { createDistributionProfilesRouter } from "../api/distributionProfilesRouter.js";
import { PostgresDistributionProfileRepository } from "../publishing/postgresDistributionProfileRepository.js";
import { createSharedQuotaRouter } from "../api/sharedQuotaRouter.js";
import { PostgresSharedQuotaRepository } from "../quotas/postgresSharedQuotaRepository.js";
import { createLocalizationRouter } from "../api/localizationRouter.js";
import { PostgresLocalizationRepository } from "../localization/postgresLocalizationRepository.js";

const app = express();
app.disable("x-powered-by");
app.set("trust proxy", Number.parseInt(process.env.TRUST_PROXY_HOPS || "0", 10));

let postgres = null;
let storageMode = "postgres";
let ownerControlStore = null;
let productionWorker = null;
// Opt-in background scheduler trigger (sql/029): claims scheduled slots
// durably without a human in the loop. Default OFF — enabling it is a
// deployment decision recorded through the explicit env gate.
let scheduleTrigger = null;
// Operator-wired external secret manager for the OAuth boundary (Issue #208).
// null until configureRuntime() resolves the declared adapter — the OAuth
// routes then degrade honestly (503) instead of ever faking custody.
let oauthSecretManager = null;

/**
 * Compose the REAL-media executor-runner factory (Issue #187 wiring).
 * One binding per Director, carrying the production transports (array-args
 * spawn, real file bytes), the release-scoped media roots, and the FREE-FIRST
 * provider registries (Phase 3: "choose and configure a permitted, free-first
 * provider"). Exported so the wiring itself is verifiable without a live
 * database: a regression that dropped the transports or the registries would
 * make every real stage fail closed with `<STAGE>_SPAWN_FAILED` /
 * `WAITING_FOR_QUOTA` again.
 *
 * Free-first capacity wired here (all keyless — no credentials, Rule 17):
 *   - Voice: the SINGLE local open-source emergency engine `espeak-ng`
 *     (GPL-3.0 tool, no model weights to license, Hindi + English, reads
 *     narration from STDIN). Provisioned by the deployment environment like
 *     ffmpeg; nothing about it is simulated.
 *   - Visual: the tier-1 free primary `pollinations`, executed through the
 *     repository-shipped keyless adapter (`scripts/providers/
 *     visual-pollinations.mjs`) invoked as `node <script>` — array args only,
 *     no shell, no exec bit required on the deployed filesystem.
 * Credentialed remote providers remain owner-gated (Rule 16): the worker never
 * sees a key, and a deployment that adds one does so through Secrets &
 * Connections, out of band of this factory.
 */
/** Runner-capacity validation failure (stable, fail-closed code). */
function capacityError() {
  const error = new Error("RUNNER_CAPACITY_INVALID");
  error.code = "RUNNER_CAPACITY_INVALID";
  return error;
}

/**
 * The ONLY provider ids a governed capacity source may touch: the frozen
 * keyless free-first chain entries. A credentialed remote provider can never
 * be introduced through this seam (Rules 16/35: the automatic production
 * chain stays keyless and free, and credentials stay in Secrets &
 * Connections, resolved out of band).
 */
export const FREE_FIRST_CAPACITY_PROVIDER_IDS = Object.freeze([
  "edge-tts",
  "espeak-ng",
  "pollinations",
  "local-sd",
]);

/**
 * Validate an operator capacity snapshot. Accepts ONLY:
 *   { tts?: { [keylessProviderId]: { quotaExhausted?: boolean } },
 *     visual?: { ... } }
 * Unknown provider ids are IGNORED (never invented); unknown fields and
 * non-boolean quota flags fail closed with RUNNER_CAPACITY_INVALID; null is
 * not a valid snapshot (a declared-but-unresolvable source must throw, never
 * silently disable itself).
 */
export function sanitizeProviderCapacity(raw) {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) throw capacityError();
  const capacity = { tts: {}, visual: {} };
  for (const kind of ["tts", "visual"]) {
    const source = raw[kind];
    if (source === undefined) continue;
    if (source === null || typeof source !== "object" || Array.isArray(source)) throw capacityError();
    for (const [providerId, entry] of Object.entries(source)) {
      if (!FREE_FIRST_CAPACITY_PROVIDER_IDS.includes(providerId)) continue;
      if (entry === null || typeof entry !== "object" || Array.isArray(entry)) throw capacityError();
      for (const key of Object.keys(entry)) {
        if (key !== "quotaExhausted") throw capacityError();
      }
      const slot = {};
      if (entry.quotaExhausted !== undefined) {
        if (typeof entry.quotaExhausted !== "boolean") throw capacityError();
        slot.quotaExhausted = entry.quotaExhausted;
      }
      capacity[kind][providerId] = Object.freeze(slot);
    }
  }
  return Object.freeze({ tts: Object.freeze(capacity.tts), visual: Object.freeze(capacity.visual) });
}

/** Merge validated capacity onto one registry copy; built-in slots keep every field. */
export function mergeProviderCapacity(registry, capacityByProvider = {}) {
  const merged = { ...registry };
  for (const [providerId, capacity] of Object.entries(capacityByProvider)) {
    merged[providerId] = Object.freeze({ ...registry[providerId], ...capacity });
  }
  return Object.freeze(merged);
}

export async function createRealMediaRunnerFactory({ bindProductionRunner, transports, mediaPaths, providerScripts = {}, capacitySource = null }) {
  const visualAdapterScript = typeof providerScripts.visual === "string" && providerScripts.visual.length > 0
    ? providerScripts.visual
    : "scripts/providers/visual-pollinations.mjs";
  const ttsDeclared = declareTtsProviderCapabilities({
    adapterId: "espeak-ng-cli",
    languages: ["hi", "en"],
    voices: [
      { voiceId: "hi", language: "hi", supportsEmotion: false },
      { voiceId: "en", language: "en", supportsEmotion: false },
    ],
  });
  const visualDeclared = declareVisualProviderCapabilities({
    adapterId: "pollinations-http",
    modalities: ["image", "still_acquisition"],
    aspectRatios: ["16:9", "9:16", "1:1", "4:5"],
  });
  // Binding is async now: the capacity source is awaited once per Director so
  // quota metadata from Secrets & Connections reaches provider selection at
  // binding time, never mid-run.
  return async ({ agentId }) => {
    let capacity = { tts: {}, visual: {} };
    if (capacitySource !== null) {
      if (typeof capacitySource !== "function") throw capacityError();
      capacity = sanitizeProviderCapacity(await capacitySource({ agentId }));
    }
    return bindProductionRunner({
    agentId,
    spawnImpl: transports.spawnImpl,
    readFileImpl: transports.readFileImpl,
    // Bounded operational-file writer (the motion stage's concat frame list,
    // Issue #241). Media outputs are still rendered by the executors.
    writeFileImpl: transports.writeFileImpl,
    paths: mediaPaths,
      tts: {
      profile: createVoiceProfile({
        agentId,
        language: "hi",
        provider: {
          providerId: "espeak-ng",
          providerRole: "local_open_source_emergency",
          modelIdentifier: "espeak-ng-cli",
          voiceId: "hi",
        },
      }),
      registry: mergeProviderCapacity({ "espeak-ng": { declared: ttsDeclared } }, capacity.tts),
    },
    visual: {
      profile: createVisualStyleProfile({
        agentId,
        styleSummary: "Cinematic series key art and establishing stills",
        aspectRatio: "16:9",
      }),
      registry: mergeProviderCapacity({
        pollinations: {
          declared: visualDeclared,
          command: "node",
          argvPrefix: [visualAdapterScript],
          modelIdentifier: "flux",
        },
      }, capacity.visual),
    },
    });
  };
}

/** Test/diagnostic hook: resets the operator secret-manager wiring. */
export function __resetOauthSecretManagerForTests() {
  oauthSecretManager = null;
  setYouTubeOAuthRuntime({ secretManagerFactory: null });
  setSocialOAuthRuntime({ secretManagerFactory: null });
}

/** Diagnostic surface: is an operator secret-manager adapter bound? */
export function getOauthSecretManagerStatus() {
  return {
    declared: isSecretManagerConfigured(),
    bound: oauthSecretManager !== null,
    nonDurable: oauthSecretManager?.nonDurable === true,
    label: oauthSecretManager?.label ?? null,
  };
}

/** Test/diagnostic hook: exposes the active demo adapter (null in postgres mode). */
export let __demoAdapterForDiagnostics = null;

export async function configureRuntime() {
  const wantsDemo = process.env.STPH_DEMO_STORAGE === "1";
  const strictPostgres = process.env.STPH_STRICT_POSTGRES === "1";
  const isProduction = process.env.NODE_ENV === "production";
  const hasDbConfig = Boolean(process.env.DATABASE_URL || process.env.POSTGRES_URL || process.env.PGHOST || process.env.POSTGRES_HOST);

  // Production custody guard (Rule 3/17): a non-durable adapter must never be
  // SILENTLY chosen as production custody. In production this fails closed:
  // with STPH_DEMO_STORAGE=1 the boot is refused outright; without a database
  // configuration the runtime boots honestly DEGRADED ("unconfigured") —
  // /api/health stays truthful, no custody is faked, and the never-fake-nondurable
  // demo fallback does not exist in production at all.
  if (wantsDemo && isProduction) {
    console.warn(
      JSON.stringify({
        level: "error",
        code: "PRODUCTION_DEMO_STORAGE_REFUSED",
        message: "STPH_DEMO_STORAGE=1 with NODE_ENV=production refuses to boot: non-durable custody can never serve production. Configure DATABASE_URL instead.",
      })
    );
    throw new Error("PRODUCTION_DEMO_STORAGE_REFUSED");
  }

  if (wantsDemo || (!hasDbConfig && !strictPostgres && !isProduction)) {
    // Labeled demo storage: NON-DURABLE, process-local, and always surfaced
    // truthfully by /api/health (storage:"demo"). Production sets DATABASE_URL
    // (or STPH_STRICT_POSTGRES=1 to refuse fallback).
    if (!wantsDemo) {
      console.warn(
        JSON.stringify({
          level: "warn",
          code: "DEMO_STORAGE_FALLBACK",
          message: "No DATABASE_URL configured; using labeled NON-DURABLE demo storage.",
        })
      );
    }
    storageMode = "demo";
    postgres = createDemoStorageAdapter();
    __demoAdapterForDiagnostics = postgres;
  } else if (!hasDbConfig) {
    // Honest degraded boot: strict mode or production, no DB configured.
    // Same result shape as the other branches so health/status surfaces never
    // have to special-case the degraded boot.
    storageMode = "unconfigured";
    postgres = null;
    return { storageMode, oauthSecretManager: false };
  } else {
    storageMode = "postgres";
    postgres = createPostgresAdapter();
  }

  configureRepositoryAdapter(postgres);

  // Migrations run in BOTH modes: the demo adapter interprets the DDL subset
  // (tables + column defaults) so demo data lands in correctly-shaped tables.
  const { runMigrations } = await import("../db/index.js");
  await runMigrations(postgres);

  // H2: consume BOOTSTRAP_OWNER_EMAIL/PASSWORD at boot, before the HTTP
  // surface is reachable, so a fresh deployment has no unauthenticated
  // first-owner claim window. No-op when unset; warns (without secrets) to
  // remove the variables once an owner exists. A half-configured or invalid
  // bootstrap fails the boot honestly instead of falling back to open
  // registration.
  const bootstrap = await bootstrapOwner({ adapter: postgres });

  ownerControlStore = new PostgresOwnerControlStore(postgres, new EvidenceLedgerRepository());

  // Operator-opt-in external secret-manager wiring for the OAuth boundary
  // (Issue #208). Declared via STPH_SECRET_MANAGER_ADAPTER (+ optional
  // STPH_SECRET_MANAGER_ADAPTER_MODULE / STPH_SECRET_MANAGER_ENV_SEED).
  // Nothing declared → nothing wired: the OAuth routes keep returning their
  // honest 503s. A DECLARED adapter that fails to load is a loud boot error
  // (fail closed) — never silent degradation into placeholder custody.
  if (isSecretManagerConfigured()) {
    try {
      const adapter = await loadConfiguredSecretManager();
      if (adapter) {
        oauthSecretManager = adapter;
        setYouTubeOAuthRuntime({ secretManagerFactory: () => oauthSecretManager });
        // Section 6: the SAME owner-scoped secret-manager custody backs the
        // generic social account-connection lifecycle (facebook/instagram/
        // snapchat/bilibili). One adapter, one custody boundary.
        setSocialOAuthRuntime({ secretManagerFactory: () => oauthSecretManager });
        // Custody honesty (Issue #210): a NON-durable adapter must never
        // silently become production custody in postgres mode.
        if (storageMode === "postgres" && adapter.nonDurable === true) {
          console.warn(
            JSON.stringify({
              level: "warn",
              code: "NON_DURABLE_SECRET_CUSTODY_IN_PRODUCTION",
              message: "A non-durable secret-manager adapter is bound in postgres storage mode. OAuth token custody will be lost on restart. Wire a durable adapter (STPH_SECRET_MANAGER_ADAPTER=vault-http or custom).",
            })
          );
        }
      }
    } catch (error) {
      oauthSecretManager = null;
      logInternalError("OAUTH_SECRET_MANAGER_WIRING_FAILED", error);
      throw error;
    }
  }

  return { storageMode, oauthSecretManager: oauthSecretManager !== null, bootstrap: bootstrap.status };
}

/**
 * One-time boot finalization (called by server.js after listen): in demo mode
 * seeds labeled demo data; in any mode starts the opt-in production worker.
 * Failures are logged honestly and never fake a healthy state.
 */
export async function finalizeRuntimeStartup() {
  if (storageMode === "demo") {
    try {
      await seedDemoData();
    } catch (error) {
      logInternalError("DEMO_SEED_FAILED", error);
    }
  }
  // FORGE durable runtime (D3): reconcile unfinished durable state on boot.
  // No authoritative GitHub client exists server-side, so the probe is absent:
  // uncertain operations stay IN_FLIGHT and an uncertain PR slot is never
  // released. Every decision is recorded, including "unverified".
  if (getForgeControlPlane().isDurable()) {
    try {
      const reconciliation = await getForgeControlPlane().reconcileOnBoot({
        instanceId: process.env.STPH_INSTANCE_ID || `forge-${process.pid}`,
      });
      console.log(
        JSON.stringify({
          level: reconciliation.durable ? "info" : "warn",
          code: "FORGE_BOOT_RECONCILED",
          durable: reconciliation.durable,
          decisions: (reconciliation.decisions ?? []).map((decision) => decision.code),
          degradedReason: reconciliation.degradedReason ?? null,
        })
      );
    } catch (error) {
      logInternalError("FORGE_BOOT_RECONCILIATION_FAILED", error);
    }
  }

  // D5: durable deadline worker. The interval only triggers a cycle; every
  // deadline and transition is re-checked in PostgreSQL, so a missed tick or a
  // restart never changes the outcome.
  if (storageMode === "postgres" && postgres?.pool && process.env.STPH_APPROVAL_WORKER !== "disabled") {
    try {
      const runtime = getPublishingApprovals();
      const intervalMs = Number(process.env.STPH_APPROVAL_WORKER_INTERVAL_MS) || 30_000;
      runtime.worker.start({ intervalMs });
      console.log(
        JSON.stringify({
          level: "info",
          code: "PUBLISHING_APPROVAL_WORKER_STARTED",
          intervalMs,
        })
      );
    } catch (error) {
      logInternalError("PUBLISHING_APPROVAL_WORKER_START_FAILED", error);
    }
  }

  // D6: durable notification delivery + daily report scheduler. Intervals only
  // trigger cycles; all due decisions and transitions are re-checked in
  // PostgreSQL, so a missed tick or a restart never changes the outcome.
  if (storageMode === "postgres" && postgres?.pool && process.env.STPH_NOTIFICATION_WORKER !== "disabled") {
    try {
      const runtime = getNotificationRuntime();
      if (runtime) {
        runtime.worker.start({
          intervalMs: Number(process.env.STPH_NOTIFICATION_WORKER_INTERVAL_MS) || 15_000,
        });
        const reportSchedulerEnabled = process.env.STPH_REPORT_SCHEDULER !== "disabled";
        if (reportSchedulerEnabled) {
          runtime.scheduler.start({
            intervalMs: Number(process.env.STPH_REPORT_SCHEDULER_INTERVAL_MS) || 60_000,
          });
        }
        console.log(
          JSON.stringify({
            level: "info",
            code: "NOTIFICATION_WORKERS_STARTED",
            notificationIntervalMs: Number(process.env.STPH_NOTIFICATION_WORKER_INTERVAL_MS) || 15_000,
            reportScheduler: reportSchedulerEnabled,
          })
        );
      }
    } catch (error) {
      logInternalError("NOTIFICATION_WORKER_START_FAILED", error);
    }
  }

  // Day 6: the Director worker runtime. Opt-in (STPH_DIRECTOR_WORKERS=1) because
  // it executes real stages. Registration is durable and the heartbeat is a real
  // database write; a failure here degrades honestly and never fakes a worker.
  if (process.env.STPH_DIRECTOR_WORKERS === "1" && storageMode === "postgres" && postgres?.pool) {
    try {
      const started = await startDirectorWorkerRuntime();
      console.log(JSON.stringify({ level: started.started ? "info" : "warn", code: "DIRECTOR_WORKER_RUNTIME", ...started }));
    } catch (error) {
      logInternalError("DIRECTOR_WORKER_START_FAILED", error);
    }
  }

  if (process.env.STPH_ENABLE_WORKERS === "1" && postgres) {
    try {
      const { ProductionWorkerLoop } = await import("../pipeline/workerLoop.js");
      const { AgentRepository } = await import("./repositories.js");
      const agentsRepo = new AgentRepository();
      // Real media (Issue #187): opt-in production runner binding. Default
      // OFF — without STPH_ENABLE_REAL_MEDIA=1 the worker runs the
      // deterministic pipeline exactly as before.
      let executorRunnerFactory = null;
      if (process.env.STPH_ENABLE_REAL_MEDIA === "1") {
        const { bindProductionRunner } = await import("../pipeline/productionExecutorRunner.js");
        const { createNodeMediaTransports } = await import("../media/nodeMediaTransport.js");
        // Real transports (array-args spawn, shell:false, bounded capture;
        // real file bytes for descriptor hashing). Without them every real
        // media stage fails closed with *_SPAWN_FAILED — a binary is never
        // simulated, so the media tooling itself is the only source of bytes.
        const transports = createNodeMediaTransports();
        const mediaRoot = typeof process.env.STPH_MEDIA_ROOT === "string" && process.env.STPH_MEDIA_ROOT.length > 0
          ? process.env.STPH_MEDIA_ROOT
          : path.join(process.cwd(), "artifacts", "media");
        const mediaPaths = {
          audio: path.join(mediaRoot, "audio"),
          visual: path.join(mediaRoot, "visuals"),
          motion: path.join(mediaRoot, "motion"),
          episode: path.join(mediaRoot, "episodes"),
          thumbnail: path.join(mediaRoot, "thumbnails"),
          runPrefix: "episode",
        };
        // Executors write with ffmpeg, which never creates missing output
        // directories: create the real media roots or fail honestly here.
        const { mkdir } = await import("node:fs/promises");
        await mkdir(mediaPaths.audio, { recursive: true });
        await mkdir(mediaPaths.visual, { recursive: true });
        await mkdir(mediaPaths.motion, { recursive: true });
        await mkdir(mediaPaths.episode, { recursive: true });
        await mkdir(mediaPaths.thumbnail, { recursive: true });
        // The factory resolves per-Director governed provider capacity, so it is
        // async: without the await this variable holds a Promise, which
        // ProductionWorkerLoop rejects as WORKER_EXECUTOR_RUNNER_FACTORY_INVALID
        // and the worker never starts (observed as WORKER_START_FAILED).
        executorRunnerFactory = await createRealMediaRunnerFactory({ bindProductionRunner, transports, mediaPaths });
      }
      if (localMotionEnabled() && process.env.STPH_ENABLE_REAL_MEDIA !== "1") {
        console.warn(
          JSON.stringify({
            level: "warn",
            code: "MOTION_STAGE_IGNORED_WITHOUT_REAL_MEDIA",
            message: "STPH_ENABLE_LOCAL_MOTION=1 has no effect without STPH_ENABLE_REAL_MEDIA=1: the deterministic pipeline has no motion stage.",
          })
        );
      }
      productionWorker = new ProductionWorkerLoop({
        jobsRepository: new JobRepository(),
        productionRepository: new ProductionRepository(postgres),
        evidenceLedger: new EvidenceLedgerRepository(),
        enabledAgentsProvider: async () => (await agentsRepo.list()).filter((a) => a.enabled !== false),
        executorRunnerFactory,
        // Per-Director schedule (sql/029): the worker resolves each claimed
        // job's Director configuration so the configured episode duration
        // reaches the real render target and QC window.
        directorScheduleProvider: ({ ownerId, agentId }) => readDirectorSchedule(ownerId, agentId),
        // Creative identity (DCIIS wiring): the SAME opt-in flag as the Hermes
        // bridge, so one switch enables identity context end to end.
        creativeContextProvider: ({ agentId }) => generateSanitizedWorkerContext(agentId),
        creativeContextEnabled: process.env.HERMES_CREATIVE_CONTEXT === "enabled",
        // Local motion stage (Issue #241): opt-in only. The stage is part of
        // the REAL executor pipeline, so the flag is only meaningful with
        // STPH_ENABLE_REAL_MEDIA=1; the combination is reported honestly
        // below instead of silently doing nothing.
        motionEnabled: localMotionEnabled(),
      });
      productionWorker.start();
    } catch (error) {
      logInternalError("WORKER_START_FAILED", error);
    }
  }
  // Durable background scheduler trigger (sql/029): maps the last documented
  // offline gap in `docs/production/DIRECTOR_EPISODE_SCHEDULE.md`. It reuses
  // the EXACT same durable tick as the owner route — scheduled slots are
  // claimed idempotently across all owners; nothing is published and the
  // owner approval gate (Rule 7) is never touched. Off unless the operator
  // opts in; startup failures degrade honestly instead of faking a timer.
  if (process.env[SCHEDULE_TRIGGER_ENABLED_ENV] === "1" && postgres) {
    try {
      const intervalMinutes = parseSchedulerIntervalMinutes(process.env.STPH_SCHEDULER_TICK_MINUTES);
      scheduleTrigger = createBackgroundSchedulerTrigger({
        intervalMinutes,
        tick: () => runAllDirectorScheduleTicks({
          db: postgres,
          productionRepository: getProductionRepository(),
          listJobStatuses: async (ownerId, agentId) => {
            const result = await postgres.query(
              "SELECT status FROM jobs WHERE owner_id = $1 AND agent_id = $2 LIMIT 100;",
              [ownerId, agentId],
            );
            return result.rows.map((row) => row.status);
          },
          recordAuditEvent,
          now: () => new Date(),
        }),
      });
      scheduleTrigger.start();
      console.log(JSON.stringify({ level: "info", code: "SCHEDULE_TRIGGER_STARTED", intervalMinutes }));
    } catch (error) {
      logInternalError("SCHEDULE_TRIGGER_START_FAILED", error);
    }
  }
  return { storageMode, workerStarted: productionWorker !== null, scheduleTriggerStarted: scheduleTrigger !== null };
}

/** Exposed for graceful shutdown and tests. */
export function getProductionWorker() {
  return productionWorker;
}

/** Exposed for graceful shutdown and tests. */
export function getScheduleTrigger() {
  return scheduleTrigger;
}/** Demo-mode bootstrap: seed canonical agents + a demo owner + starter channels. */
export async function seedDemoData() {
  if (storageMode !== "demo") return { seeded: false };
  const agentsRepo = new AgentRepository();
  const ownersRepo = new OwnerRepository();
  const jobsRepo = new JobRepository();
  const evidenceRepo = new EvidenceLedgerRepository();

  const existingAgents = await agentsRepo.list();
  const existingAgentIds = new Set(existingAgents.map((item) => item.id));

  for (const agent of AGENT_SEED) {
    if (existingAgentIds.has(agent.id)) continue;
    try {
      await agentsRepo.add(agent);
      existingAgentIds.add(agent.id);
    } catch (error) {
      if (error.message !== "DUPLICATE_AGENT_IDENTITY" && error.message !== "AGENT_CAP_REACHED") throw error;
    }
  }
  for (const canonical of CANONICAL_50_DIRECTORS) {
    if (existingAgentIds.has(canonical.id)) continue;
    try {
      await agentsRepo.add({
        id: canonical.id,
        name: canonical.internalName,
        namespace: canonical.namespace,
      });
      existingAgentIds.add(canonical.id);
    } catch (error) {
      if (error.message !== "DUPLICATE_AGENT_IDENTITY" && error.message !== "AGENT_CAP_REACHED") throw error;
    }
  }

  // Ensure DemoStorageAdapter holds all 50 × 6 = 300 unconfigured primary destination slots cleanly.
  const existingSocialRes = await postgres.query(
    "SELECT agent_id, platform FROM agent_social_accounts WHERE is_primary = true;"
  );
  const existingSocialPairs = new Set(
    (existingSocialRes.rows ?? []).map((r) => `${r.agent_id}::${String(r.platform ?? "").toLowerCase()}`)
  );
  for (const canonical of CANONICAL_50_DIRECTORS) {
    for (const platform of PUBLISHING_DESTINATIONS) {
      const pair = `${canonical.id}::${platform}`;
      if (existingSocialPairs.has(pair)) continue;
      await postgres.query(
        `INSERT INTO agent_social_accounts (agent_id, platform, connection_status, is_primary)
         VALUES ($1, $2, 'unconfigured', true)`,
        [canonical.id, platform]
      );
      existingSocialPairs.add(pair);
    }
  }

  const demoEmail = "owner@stproduction.demo";
  let owner = await ownersRepo.findByEmail(demoEmail);
  if (!owner) {
    const { hashPassword } = await import("./ownerAuthentication.js");
    const passwordHash = await hashPassword(process.env.STPH_DEMO_OWNER_PASSWORD || "demo-production-house-2026");
    owner = await ownersRepo.create({
      email: demoEmail,
      passwordHash,
      role: "owner",
      status: "authenticated",
    });
  }

  for (const channel of CHANNEL_SEED) {
    const slugTaken = await postgres.query("SELECT 1 FROM channels WHERE slug = $1 LIMIT 1", [channel.slug]);
    if (slugTaken.rows.length > 0) continue;
    await postgres.query(
      `INSERT INTO channels (id, owner_id, slug, display_name, tagline, language, agent_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [randomUUID(), owner.id, channel.slug, channel.displayName, channel.tagline, channel.language, channel.agentId]
    );
  }

  for (const spec of DEMO_JOB_SEED) {
    const existingJob = await postgres.query("SELECT 1 FROM jobs WHERE idempotency_key = $1 LIMIT 1", [`demo-${spec.capability}-${spec.agentId}`]);
    if (existingJob.rows.length > 0) continue;
    await jobsRepo.create({
      agentId: spec.agentId,
      capability: spec.capability,
      idempotency_key: `demo-${spec.capability}-${spec.agentId}`,
      status: spec.status,
      owner_id: owner.id,
      payload: { demo: true, note: spec.note },
    });
  }

  const evidenceCount = await postgres.query("SELECT count(*) AS count FROM evidence_events");
  if (Number(evidenceCount.rows[0]?.count ?? 0) === 0) {
    await evidenceRepo.append({
      subjectId: "demo-bootstrap",
      kind: "system_demo_seed",
      classification: "labeled_demo_data",
      payload: { seededAt: new Date().toISOString(), storage: "demo" },
    });
  }
  return { seeded: true };
}

const AGENT_SEED = [
  { id: "agent-01", name: "JARVIS", namespace: "st.agent.jarvis" },
  { id: "agent-02", name: "SHERLOCK", namespace: "st.agent.sherlock" },
  { id: "agent-03", name: "LAKME", namespace: "st.agent.lakme" },
  { id: "agent-04", name: "PANCHI", namespace: "st.agent.panchi" },
  { id: "agent-05", name: "VEDA", namespace: "st.agent.veda" },
  { id: "agent-06", name: "BYTE", namespace: "st.agent.byte" },
  { id: "agent-07", name: "CHANAKYA", namespace: "st.agent.chanakya" },
  { id: "agent-08", name: "KABIR", namespace: "st.agent.kabir" },
  { id: "agent-09", name: "SHAKTI", namespace: "st.agent.shakti" },
  { id: "agent-10", name: "ROHAN", namespace: "st.agent.rohan" },
  { id: "agent-11", name: "MAYA", namespace: "st.agent.maya" },
  { id: "agent-12", name: "AAROHI", namespace: "st.agent.aarohi" },
  { id: "agent-13", name: "VIKRAM", namespace: "st.agent.vikram" },
  { id: "agent-14", name: "TARA", namespace: "st.agent.tara" },
  { id: "agent-15", name: "ANANYA", namespace: "st.agent.ananya" },
  { id: "agent-16", name: "KARAN", namespace: "st.agent.karan" },
  { id: "agent-17", name: "DEV", namespace: "st.agent.dev" },
  { id: "agent-18", name: "AANYA", namespace: "st.agent.aanya" },
  { id: "agent-19", name: "ARJUN", namespace: "st.agent.arjun" },
  { id: "agent-20", name: "NISHA", namespace: "st.agent.nisha" },
  { id: "agent-21", name: "NEWTON", namespace: "st.agent.newton" },
];

const CHANNEL_SEED = [
  { slug: "midnight-horror-hindi", displayName: "Midnight Horror Studios", tagline: "Connected horror cinematic universe — Hindi & Hinglish", language: "Hindi / Hinglish", agentId: "agent-01", launchTitle: "Nightfall Ward 7 — Pilot" },
  { slug: "mythology-epics", displayName: "Epic Mythology Labs", tagline: "Hindu mythology epics with narrator-led storytelling", language: "Hindi", agentId: "agent-03", launchTitle: "Samay Ke Paar — Season 1 Premiere" },
  { slug: "detective-anime", displayName: "Case Notes Anime", tagline: "Detective drama shorts, weekly cadence", language: "Hinglish", agentId: "agent-02", launchTitle: "The Alibi Engine — Case 001" },
  { slug: "science-explainers", displayName: "Newton Explains", tagline: "Science & engineering explainers for young viewers", language: "English", agentId: "agent-21", launchTitle: "Why Bridges Sing — Ep 1" },
];

const DEMO_JOB_SEED = [
  { agentId: "agent-01", capability: "story_plan", status: "queued", note: "Pilot episode story beats" },
  { agentId: "agent-01", capability: "visual_scene_plan", status: "running", note: "Scene planning for Nightfall Ward 7" },
  { agentId: "agent-03", capability: "narration_plan", status: "succeeded", note: "Narration pass complete" },
  { agentId: "agent-02", capability: "subtitle_plan", status: "failed", note: "Subtitle timing drift — needs owner retry" },
];

// ---------------------------------------------------------------------------
// Middleware
// ---------------------------------------------------------------------------
const ALLOWED_FRAME_ANCESTORS =
  process.env.STPH_FRAME_ANCESTORS ||
  (process.env.NODE_ENV !== "production"
    ? "'self' https://aistudio.google.com https://*.aistudio.google.com https://*.corp.google.com"
    : "'none'");

app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  const isApi = req.path.startsWith("/api/");
  const frameAncestors = isApi ? "'none'" : ALLOWED_FRAME_ANCESTORS;
  if (frameAncestors === "'none'") {
    res.setHeader("X-Frame-Options", "DENY");
  }
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  res.setHeader(
    "Content-Security-Policy",
    isApi
      ? "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'"
      : `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; frame-ancestors ${frameAncestors}`
  );
  next();
});
app.use(express.json({ limit: "100kb" }));

// ---------------------------------------------------------------------------
// Rate limiting (fixed: real client IP via trust proxy, bounded map, periodic sweep)
// ---------------------------------------------------------------------------
const rateBuckets = new Map();
const RATE_WINDOW_MS = 60_000;
const RATE_MAX = Number.parseInt(process.env.RATE_LIMIT_PER_MINUTE || "240", 10);
const AUTH_RATE_MAX = Number.parseInt(process.env.AUTH_RATE_LIMIT_PER_MINUTE || "10", 10);
const MAX_RATE_KEYS = 10_000;

setInterval(() => {
  const cutoff = Date.now() - RATE_WINDOW_MS * 2;
  for (const [key, bucket] of rateBuckets) {
    if (bucket.updatedAt < cutoff) rateBuckets.delete(key);
  }
}, RATE_WINDOW_MS).unref();

let rateLimiterSequence = 0;
function rateLimit(maxRequests) {
  // Each limiter keeps its own buckets. Sharing one map per client address made
  // every limiter count every other limiter's requests, so a tight per-route
  // limit (for example Director communication) also throttled unrelated routes.
  const limiterKey = `limiter-${++rateLimiterSequence}`;
  return (req, res, next) => {
    const ip = req.ip || "unknown";
    const bucketKey = `${limiterKey}:${ip}`;
    const now = Date.now();
    let bucket = rateBuckets.get(bucketKey);
    if (!bucket || now - bucket.windowStart > RATE_WINDOW_MS) {
      bucket = { count: 1, windowStart: now, updatedAt: now };
      rateBuckets.set(bucketKey, bucket);
    } else {
      bucket.count += 1;
      bucket.updatedAt = now;
    }
    if (rateBuckets.size > MAX_RATE_KEYS) {
      rateBuckets.clear();
    }
    if (bucket.count > maxRequests) {
      res.setHeader("Retry-After", Math.ceil((bucket.windowStart + RATE_WINDOW_MS - now) / 1000));
      return res.status(429).json({ error: "TOO_MANY_REQUESTS_TRY_AGAIN_LATER" });
    }
    next();
  };
}

const generalLimiter = rateLimit(RATE_MAX);
const authLimiter = rateLimit(AUTH_RATE_MAX);
// Director communication spends provider quota per message, so it gets its own
// tighter bucket (per client address, same window) on top of the global limit.
const DIRECTOR_COMM_RATE_MAX = (() => {
  const parsed = Number.parseInt(process.env.DIRECTOR_COMM_RATE_LIMIT_PER_MINUTE || "30", 10);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : 30;
})();
const directorCommLimiter = rateLimit(DIRECTOR_COMM_RATE_MAX);
app.use("/api", generalLimiter);

function publicError(error, fallback = "REQUEST_FAILED") {
  return PUBLIC_ERROR_CODES.has(error?.message) ? error.message : fallback;
}

function logInternalError(code, error) {
  const sanitized = sanitizeError(error);
  console.warn(JSON.stringify({ level: "error", code, errorName: sanitized.name || "Error" }));
}

function hasOnlyFields(value, allowed) {
  return value && typeof value === "object" && !Array.isArray(value) &&
    Object.keys(value).every((key) => allowed.includes(key));
}

function parseCookies(cookieHeader) {
  const cookies = {};
  if (!cookieHeader) return cookies;
  for (const part of cookieHeader.split(";")) {
    const eqIdx = part.indexOf("=");
    if (eqIdx > 0) {
      cookies[part.slice(0, eqIdx).trim()] = decodeURIComponent(part.slice(eqIdx + 1).trim());
    }
  }
  return cookies;
}

async function authenticateOwner(req, res, next) {
  try {
    let token = null;
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.toLowerCase().startsWith("bearer ")) {
      token = authHeader.slice(7).trim();
    }
    if (!token && req.headers.cookie) {
      token = parseCookies(req.headers.cookie).session_token ?? null;
    }
    if (!token) {
      return res.status(401).json({ error: "SESSION_TOKEN_REQUIRED" });
    }
    const session = await validateAndRetrieveSession(token);
    req.sessionToken = token;
    req.session = session;
    req.ownerId = session.ownerId;
    // H1: MFA is enforced here, not only in the console. A password-only
    // session for an MFA-enabled owner may only read /api/auth/me, complete
    // the MFA challenge, or log out; every other route is 403 until the
    // session is elevated to high assurance.
    if (session.mfaAssuranceLevel !== "high_assurance") {
      const owner = await ownersRepo.findById(session.ownerId);
      if (!owner) {
        return res.status(401).json({ error: "AUTHENTICATION_FAILED" });
      }
      if (isMfaAssuranceRequired(owner, session)) {
        let pathname = req.path || "";
        try {
          pathname = new URL(req.originalUrl || req.url || "", "http://internal").pathname;
        } catch {
          // keep req.path
        }
        if (!isPasswordOnlySessionRouteAllowed(req.method, pathname)) {
          return res.status(403).json({ error: "MFA_ASSURANCE_REQUIRED" });
        }
      }
    }
    next();
  } catch (err) {
    const status = /EXPIRED|REVOCATION_EPOCH/.test(err.message) || ["INVALID_SESSION_TOKEN", "SESSION_REVOKED"].includes(err.message) ? 401 : 403;
    return res.status(status).json({ error: publicError(err, "AUTHENTICATION_FAILED") });
  }
}

async function requireCsrf(req, res, next) {
  const mutative = ["POST", "PUT", "DELETE", "PATCH"].includes(req.method);
  if (!mutative) return next();
  const cookies = parseCookies(req.headers.cookie);
  // H6: a request carrying the ambient session cookie always needs the CSRF
  // token. Merely adding an Authorization header must not exempt it — the
  // exemption is only for non-browser clients that present no cookie at all.
  if (cookies.session_token) {
    try {
      if (!req.session?.id) {
        return res.status(403).json({ error: "SESSION_ID_REQUIRED_FOR_CSRF" });
      }
      await verifyCsrfToken(req.session.id, req.headers["x-csrf-token"]);
    } catch (err) {
      return res.status(403).json({ error: publicError(err, "CSRF_REJECTED") });
    }
  }
  next();
}

/**
 * FORGE Owner-session gate (control plane only).
 *
 * The identity is taken exclusively from the session that `authenticateOwner`
 * already validated (`req.ownerId`). Nothing supplied by the client — body
 * fields, `x-owner-*` headers or query parameters — is ever consulted, so a
 * caller cannot claim to be another Owner.
 *
 * Only the `owner` role may operate the control plane; `operator` and `viewer`
 * sessions are refused with 403. An unknown/deleted Owner fails closed with 401.
 */
export function createForgeOwnerSessionGate({ findOwnerById } = {}) {
  if (typeof findOwnerById !== "function") {
    throw new Error("OWNER_LOOKUP_REQUIRED");
  }
  return async function forgeOwnerSessionGate(req, res, next) {
    try {
      if (!req.ownerId) {
        return res.status(401).json({
          code: "UNAUTHORIZED",
          message: "Authenticated Owner session required.",
        });
      }
      const owner = await findOwnerById(req.ownerId);
      if (!owner) {
        return res.status(401).json({
          code: "UNAUTHORIZED",
          message: "Authenticated Owner session required.",
        });
      }
      if (owner.role !== "owner") {
        return res.status(403).json({
          code: "FORBIDDEN",
          message: "Owner role required for the FORGE control plane.",
        });
      }
      req.forgeSession = {
        authenticated: true,
        role: owner.role,
        id: owner.id,
      };
      return next();
    } catch (err) {
      logInternalError("FORGE_OWNER_SESSION_LOOKUP_FAILED", err);
      return res.status(503).json({
        code: "FORGE_SESSION_UNAVAILABLE",
        message: "Owner session could not be verified.",
      });
    }
  };
}

/**
 * CSRF for FORGE mutations.
 *
 * Uses the same per-session token validation as every other Owner route
 * (`verifyCsrfToken`), but does not take the bearer-token exemption: control
 * plane writes must always present the session's CSRF token. The router then
 * only accepts the request when this guard recorded a successful validation.
 */
async function forgeCsrfGuard(req, res, next) {
  if (!["POST", "PUT", "PATCH", "DELETE"].includes(req.method)) return next();
  try {
    if (!req.session?.id) {
      return res.status(403).json({ error: "SESSION_ID_REQUIRED_FOR_CSRF" });
    }
    await verifyCsrfToken(req.session.id, req.headers["x-csrf-token"]);
    req.forgeCsrfVerified = true;
    return next();
  } catch (err) {
    return res.status(403).json({ error: publicError(err, "CSRF_REJECTED") });
  }
}

export function secureCookieHeader(name, value, maxAgeSeconds, req = null) {
  // H5: SameSite=Lax unconditionally — never weakened to None. Secure comes
  // from configuration (production / FORCE_SECURE_COOKIES) or req.secure,
  // which Express derives from the socket and, only when trust proxy is
  // configured, x-forwarded-proto. Origin/Referer and raw forwarded headers
  // are spoofable and must never flip cookie attributes.
  const secure =
    process.env.NODE_ENV === "production" ||
    process.env.FORCE_SECURE_COOKIES === "1" ||
    req?.secure === true;
  return `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}${secure ? "; Secure" : ""}`;
}

// ---------------------------------------------------------------------------
// Public endpoints
// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
// Static UI root resolution — one answer for the whole process.
//
// The React Owner Console is built by Vite into `dist/` (git-ignored);
// `public/` holds the legacy static dashboard. A built console always wins so
// `node server.js` serves the UI and the API from ONE origin (no /api 404s
// behind a separate web server); a source checkout without a build keeps the
// legacy dashboard, so the runtime never claims a build that does not exist.
// The resolved root is logged once at boot as DASHBOARD_STATIC_ROOT.
// ---------------------------------------------------------------------------
const publicDir = fileURLToPath(new URL("../../public", import.meta.url));
const builtConsoleDir = fileURLToPath(new URL("../../dist", import.meta.url));
const builtConsoleIndex = path.join(builtConsoleDir, "index.html");
const useBuiltConsole = existsSync(builtConsoleIndex);
const dashboardDir = useBuiltConsole ? builtConsoleDir : publicDir;
console.log(
  JSON.stringify({
    code: "DASHBOARD_STATIC_ROOT",
    source: useBuiltConsole ? "dist" : "public",
  })
);

app.get("/", (req, res) => {
  // Root is the console when it has been built; otherwise the documented JSON
  // discovery payload that points at the legacy dashboard.
  if (useBuiltConsole) return res.sendFile(builtConsoleIndex);
  return res.json({
    service: "ST Production House Unified",
    status: storageMode === "unconfigured" ? "degraded" : "healthy",
    storage: storageMode,
    timestamp: new Date().toISOString(),
    dashboard: "/index.html",
    endpoints: {
      health: "/api/health",
      ready: "/api/ready",
      auth: "/api/auth/*",
      agents: "/api/agents",
      channels: "/api/channels",
      scheduling: "/api/scheduling/*",
      evidence: "/api/evidence",
      contentRuns: "/api/content-runs",
      control: "/api/control/*",
      metrics: "/api/metrics",
      youtubeOAuth: "/api/youtube/*",
    },
  });
});

async function isBootstrapAvailable() {
  if (!postgres || storageMode === "unconfigured") return false;
  try {
    const res = await postgres.query(
      "SELECT id, email, last_success_at FROM owners LIMIT 2"
    );
    if (res.rows.length === 0) return true;
    if (
      storageMode === "demo" &&
      process.env.NODE_ENV !== "production" &&
      res.rows.length === 1 &&
      res.rows[0].email === "owner@stproduction.demo" &&
      res.rows[0].last_success_at == null
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

app.get("/api/health", async (req, res) => {
  // H2: never advertise an unclaimed-owner window to unauthenticated
  // callers in production. The flag is only surfaced for the local demo
  // first-run flow, where registration is explicitly a dev/demo feature.
  const exposeBootstrap =
    storageMode === "demo" && process.env.NODE_ENV !== "production";
  const bootstrapAvailable = exposeBootstrap
    ? await isBootstrapAvailable()
    : undefined;
  res.json({
    status: storageMode === "unconfigured" ? "degraded" : "healthy",
    storage: storageMode,
    isDemoStorage: storageMode === "demo",
    ...(exposeBootstrap ? { bootstrapAvailable } : {}),
    // Issue #208: truthful OAuth secret-manager wiring state (no locator,
    // no kind secrets — presence and durability class only).
    oauthSecretManager: {
      declared: isSecretManagerConfigured(),
      bound: oauthSecretManager !== null,
      nonDurable: oauthSecretManager?.nonDurable === true,
    },
    objectStorage: {
      configured: isObjectStorageConfigured(),
    },
    runtimePlanes: {
      workersEnabled: process.env.STPH_ENABLE_WORKERS === "1",
      directorWorkersEnabled: process.env.STPH_DIRECTOR_WORKERS === "1",
      scheduleTriggerEnabled: process.env[SCHEDULE_TRIGGER_ENABLED_ENV] === "1",
    },
    timestamp: new Date().toISOString(),
  });
});

app.get("/api/ready", async (req, res) => {
  if (!postgres) {
    return res.status(503).json({ status: "not_ready", database: { status: "unconfigured" } });
  }
  try {
    await postgres.query("SELECT 1");
    return res.json({ status: "ready", database: { status: "healthy" }, storage: storageMode });
  } catch (error) {
    logInternalError("DATABASE_NOT_READY", error);
    return res.status(503).json({ status: "not_ready", database: { status: "unavailable" } });
  }
});

// ---------------------------------------------------------------------------
// Auth
// ---------------------------------------------------------------------------
const ownersRepo = new OwnerRepository();
const sessionsRepo = new SessionRepository();
const agentsRepo = new AgentRepository();
const jobsRepo = new JobRepository();
const publishingRepo = new PublishingRepository();
const evidenceRepo = new EvidenceLedgerRepository();
const auditRepo = new AuditRepository();

const PUBLIC_ERROR_CODES = new Set([
  "EMAIL_AND_PASSWORD_REQUIRED", "INVALID_EMAIL_OR_PASSWORD", "ACCOUNT_TEMPORARILY_LOCKED",
  "SESSION_TOKEN_REQUIRED", "INVALID_SESSION_TOKEN", "SESSION_REVOKED",
  "SESSION_ABSOLUTE_EXPIRED", "SESSION_IDLE_EXPIRED", "SESSION_REVOKED_BY_REVOCATION_EPOCH",
  "CSRF_TOKEN_REQUIRED", "INVALID_CSRF_TOKEN", "MFA_ASSURANCE_REQUIRED",
  "MFA_ENROLLMENT_NOT_FOUND", "MFA_NOT_ENROLLED", "INVALID_TOTP_CODE",
  "REPLAYED_TOTP_CODE_REJECTED", "INVALID_OR_ALREADY_USED_RECOVERY_CODE",
  "INSUFFICIENT_PRIVILEGES", "AGENT_NOT_FOUND", "AGENT_CAP_REACHED",
  "DUPLICATE_AGENT_IDENTITY", "REQUEST_VALIDATION_FAILED", "OWNER_BOOTSTRAP_ALREADY_COMPLETED",
  "CHANNEL_NOT_FOUND", "PRODUCTION_VALIDATION_FAILED", "REGISTRATION_OPEN_ONLY_FOR_FIRST_OWNER",
  "CHANNEL_SLUG_EXISTS", "AGENT_DISABLED", "RELEASE_NOT_READY_FOR_PUBLISH", "PUBLISH_DESTINATION_REQUIRED",
  "PUBLIC_PUBLISHING_IDENTITY_REQUIRED", "RELEASE_NOT_FOUND", "RELEASE_ALREADY_PUBLISHED",
  "PRODUCTION_JOB_NOT_CLAIMABLE", "PRODUCTION_RUN_FAILED",
  "MESSAGE_VALIDATION_FAILED", "ROADMAP_VALIDATION_FAILED", "ROADMAP_ITEM_NOT_FOUND", "MEMORY_VALIDATION_FAILED",
  // YouTube OAuth lifecycle (Issue #206): honest failure codes only.
  "OAUTH_NOT_CONFIGURED", "SECRET_MANAGER_NOT_CONFIGURED", "OAUTH_CALLBACK_INVALID",
  "OAUTH_STATE_INVALID", "OAUTH_STATE_EXPIRED", "OAUTH_STATE_REPLAYED", "OAUTH_STATE_MISMATCH",
  "OAUTH_OWNER_DENIED", "OAUTH_TOKEN_EXCHANGE_FAILED", "OAUTH_TOKEN_RESPONSE_MALFORMED",
  "OAUTH_PROVIDER_UNREACHABLE", "OAUTH_YOUTUBE_CHANNEL_NOT_FOUND", "OAUTH_YOUTUBE_VERIFICATION_FAILED",
  "OAUTH_YOUTUBE_IDENTITY_REQUIRED", "OAUTH_SECRET_WRITE_FAILED", "SECRET_MANAGER_LOCATOR_INVALID",
  "SECRET_MANAGER_ENTRY_NOT_FOUND", "OAUTH_REVOKE_FAILED", "OAUTH_SECRET_READ_FAILED", "SECRET_CLEANUP_FAILED",
  "CSRF_TOKEN_INVALID", "PASSWORD_TOO_SHORT_MUST_BE_AT_LEAST_12_CHARACTERS",
  "PASSWORD_EXCEEDS_MAX_LENGTH", "PASSWORD_IS_COMMON_OR_COMPROMISED",
  "DUPLICATE_OWNER_EMAIL_REJECTED", "EMAIL_REQUIRED",
  "OWNER_BOOTSTRAP_REGISTRATION_DISABLED", "BOOTSTRAP_TOKEN_INVALID",
]);

function safePayloadParse(value) {
  if (value && typeof value === "object") return value;
  if (typeof value !== "string") return null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

/**
 * H2 production gate for first-owner registration. In production the
 * endpoint is disabled unless the operator configured a one-time
 * BOOTSTRAP_OWNER_TOKEN and the caller presents it in the
 * `x-bootstrap-token` header (compared in constant time over hashes).
 * The normal production path is BOOTSTRAP_OWNER_EMAIL/PASSWORD consumed at
 * boot; this token exists only for operators who prefer manual claiming.
 * Demo/dev keep the explicit local first-run flow.
 */
function productionBootstrapGate(req) {
  if (process.env.NODE_ENV !== "production") return null;
  const configured = process.env.BOOTSTRAP_OWNER_TOKEN;
  if (!configured) return "OWNER_BOOTSTRAP_REGISTRATION_DISABLED";
  const presented = req.headers["x-bootstrap-token"];
  if (typeof presented !== "string" || presented.length === 0) {
    return "BOOTSTRAP_TOKEN_INVALID";
  }
  const expectedHash = createHash("sha256").update(configured).digest();
  const presentedHash = createHash("sha256").update(presented).digest();
  return timingSafeEqual(expectedHash, presentedHash)
    ? null
    : "BOOTSTRAP_TOKEN_INVALID";
}

app.post("/api/auth/register", authLimiter, async (req, res) => {
  try {
    if (!hasOnlyFields(req.body, ["email", "password"])) {
      return res.status(400).json({ error: "REQUEST_VALIDATION_FAILED" });
    }
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ error: "EMAIL_AND_PASSWORD_REQUIRED" });
    }
    if (storageMode === "unconfigured") {
      return res.status(503).json({ error: "STORAGE_NOT_CONFIGURED" });
    }
    const gateError = productionBootstrapGate(req);
    if (gateError) {
      await recordAuditEvent(null, "registration_blocked_bootstrap_gate", {
        attemptedEmail: normalizeEmail(email),
      });
      return res.status(403).json({ error: gateError });
    }
    // First owner bootstraps (demo/dev, or production with the bootstrap
    // token); afterwards registration is closed to prevent public takeover
    // of a single-owner production house.
    const count = await postgres.query("SELECT count(*)::integer AS count FROM owners");
    if (Number(count.rows[0]?.count ?? 0) > 0) {
      if (await isBootstrapAvailable()) {
        const { hashPassword } = await import("./ownerAuthentication.js");
        const normEmail = normalizeEmail(email);
        if (!normEmail) throw new Error("EMAIL_REQUIRED");
        const pwdHash = await hashPassword(password);
        const nowIso = new Date().toISOString();
        const claimed = await postgres.query(
          `UPDATE owners
              SET email = $1,
                  password_hash = $2,
                  password_changed_at = $3,
                  failed_login_attempts = 0,
                  lockout_until = NULL,
                  status = 'anonymous',
                  updated_at = $3
            WHERE email = 'owner@stproduction.demo'
              AND last_success_at IS NULL
          RETURNING id, email, role, status, created_at`,
          [normEmail, pwdHash, nowIso]
        );
        if (claimed.rows[0]) {
          const row = claimed.rows[0];
          await recordAuditEvent(row.id, "owner_registered", {
            email: row.email,
            claimedPreviewBootstrap: true,
          });
          delete process.env.BOOTSTRAP_OWNER_TOKEN;
          return res.status(201).json({
            id: row.id,
            email: row.email,
            role: row.role,
            status: row.status,
            createdAt: new Date(row.created_at).toISOString(),
          });
        }
      }
      await recordAuditEvent(null, "registration_blocked_after_bootstrap", { attemptedEmail: normalizeEmail(email) });
      return res.status(403).json({ error: "OWNER_BOOTSTRAP_ALREADY_COMPLETED" });
    }
    const owner = await registerOwner(email, password, "owner");
    await recordAuditEvent(owner.id, "owner_registered", { email: owner.email });
    // One-time token: consumed by the successful claim.
    delete process.env.BOOTSTRAP_OWNER_TOKEN;
    return res.status(201).json({ id: owner.id, email: owner.email, role: owner.role, status: owner.status, createdAt: owner.createdAt });
  } catch (err) {
    return res.status(400).json({ error: publicError(err) });
  }
});

app.post("/api/auth/login", authLimiter, async (req, res) => {
  try {
    if (!hasOnlyFields(req.body, ["email", "password"])) {
      return res.status(400).json({ error: "REQUEST_VALIDATION_FAILED" });
    }
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ error: "EMAIL_AND_PASSWORD_REQUIRED" });
    }
    const { owner, session } = await loginOwner(email, password);
    const csrfToken = await generateCsrfToken(session.session.id);
    res.setHeader("Set-Cookie", secureCookieHeader("session_token", session.token, 86400, req));
    return res.json({
      status: "success",
      owner: { id: owner.id, email: owner.email, role: owner.role, status: owner.status, mfaEnabled: owner.mfaEnabled },
      csrfToken,
      session: {
        id: session.session.id,
        mfaAssuranceLevel: session.session.mfaAssuranceLevel,
        absoluteExpiresAt: session.session.absoluteExpiresAt,
        idleExpiresAt: session.session.idleExpiresAt,
      },
    });
  } catch (err) {
    return res.status(401).json({ error: publicError(err, "INVALID_EMAIL_OR_PASSWORD") });
  }
});

app.post("/api/auth/logout", authenticateOwner, requireCsrf, async (req, res) => {
  try {
    await logoutSession(req.sessionToken);
    res.setHeader("Set-Cookie", secureCookieHeader("session_token", "", 0, req));
    return res.json({ status: "success", message: "Successfully logged out" });
  } catch (err) {
    return res.status(400).json({ error: publicError(err) });
  }
});

app.get("/api/auth/me", authenticateOwner, async (req, res) => {
  try {
    const owner = await ownersRepo.findById(req.ownerId);
    if (!owner) return res.status(404).json({ error: "OWNER_NOT_FOUND" });
    // The per-session CSRF token is returned only to the holder of this session,
    // so the owner console can perform the double-submit check on mutations.
    const csrfToken = req.session?.id ? await generateCsrfToken(req.session.id) : null;
    return res.json({
      id: owner.id,
      email: owner.email,
      role: owner.role,
      status: owner.status,
      mfaEnabled: owner.mfaEnabled,
      csrfToken,
      session: req.session?.id
        ? { id: req.session.id, mfaAssuranceLevel: req.session.mfaAssuranceLevel }
        : null,
    });
  } catch (err) {
    logInternalError("OWNER_LOOKUP_FAILED", err);
    return res.status(500).json({ error: "INTERNAL_SERVER_ERROR" });
  }
});

app.get("/api/auth/sessions", authenticateOwner, async (req, res) => {
  try {
    const list = await sessionsRepo.listActive(req.ownerId);
    return res.json(list);
  } catch (err) {
    logInternalError("SESSION_LIST_FAILED", err);
    return res.status(500).json({ error: "INTERNAL_SERVER_ERROR" });
  }
});

app.delete("/api/auth/sessions/:id", authenticateOwner, requireCsrf, async (req, res) => {
  try {
    const revoked = await sessionsRepo.revoke(req.params.id, req.ownerId);
    if (!revoked) return res.status(404).json({ error: "SESSION_NOT_FOUND" });
    await recordAuditEvent(req.ownerId, "session_revoked_manually", { sessionId: req.params.id });
    return res.json({ status: "success", message: `Session ${req.params.id} revoked` });
  } catch (err) {
    return res.status(400).json({ error: publicError(err) });
  }
});

app.delete("/api/auth/sessions/other", authenticateOwner, requireCsrf, async (req, res) => {
  try {
    await sessionsRepo.revokeAllOtherSessions(req.ownerId, req.session.id);
    await recordAuditEvent(req.ownerId, "other_sessions_revoked", {});
    return res.json({ status: "success", message: "All other sessions revoked successfully" });
  } catch (err) {
    return res.status(400).json({ error: publicError(err) });
  }
});

app.post("/api/auth/mfa/enroll", authenticateOwner, requireCsrf, async (req, res) => {
  try {
    return res.json(await enrollTotpMfa(req.ownerId, req.sessionToken));
  } catch (err) {
    return res.status(400).json({ error: publicError(err) });
  }
});

app.post("/api/auth/mfa/confirm", authenticateOwner, requireCsrf, async (req, res) => {
  try {
    const { enrollmentId, totpCode } = req.body;
    if (!enrollmentId || !totpCode) {
      return res.status(400).json({ error: "ENROLLMENT_ID_AND_TOTP_CODE_REQUIRED" });
    }
    return res.json(await confirmTotpMfa(req.ownerId, enrollmentId, totpCode));
  } catch (err) {
    return res.status(400).json({ error: publicError(err) });
  }
});

app.post("/api/auth/mfa/verify", authenticateOwner, requireCsrf, async (req, res) => {
  try {
    const { totpCode } = req.body;
    if (!totpCode) return res.status(400).json({ error: "TOTP_CODE_REQUIRED" });
    const elevated = await verifyTotpAndElevateSession(req.ownerId, req.sessionToken, totpCode);
    const csrfToken = await generateCsrfToken(elevated.session.id);
    res.setHeader("Set-Cookie", secureCookieHeader("session_token", elevated.token, 86400, req));
    return res.json({
      status: "success",
      csrfToken,
      session: {
        id: elevated.session.id,
        mfaAssuranceLevel: elevated.session.mfaAssuranceLevel,
        absoluteExpiresAt: elevated.session.absoluteExpiresAt,
        idleExpiresAt: elevated.session.idleExpiresAt,
      },
    });
  } catch (err) {
    return res.status(400).json({ error: publicError(err) });
  }
});

// ---------------------------------------------------------------------------
// Agents
// ---------------------------------------------------------------------------
app.get("/api/agents", authenticateOwner, async (req, res) => {
  try {
    return res.json(await agentsRepo.list());
  } catch (err) {
    logInternalError("AGENT_LIST_FAILED", err);
    return res.status(500).json({ error: "INTERNAL_SERVER_ERROR" });
  }
});

app.get("/api/agents/:id", authenticateOwner, async (req, res) => {
  try {
    const agent = await agentsRepo.get(req.params.id);
    if (!agent) return res.status(404).json({ error: "AGENT_NOT_FOUND" });
    return res.json(agent);
  } catch (err) {
    logInternalError("AGENT_LOOKUP_FAILED", err);
    return res.status(500).json({ error: "INTERNAL_SERVER_ERROR" });
  }
});

app.post("/api/agents", authenticateOwner, requireCsrf, async (req, res) => {
  try {
    if (!hasOnlyFields(req.body, ["id", "name", "namespace", "enabled"])) {
      return res.status(400).json({ error: "REQUEST_VALIDATION_FAILED" });
    }
    await requireOwnerRole(req.ownerId, "owner");
    const { id, name, namespace, enabled } = req.body;
    if (!id || !name || !namespace) return res.status(400).json({ error: "AGENT_ID_NAME_AND_NAMESPACE_REQUIRED" });
    if (!/^agent-[a-z0-9-]{1,40}$/.test(id) ||
        !/^[A-Z][A-Z0-9_-]{1,49}$/.test(name) ||
        !/^st\.agent\.[a-z0-9-]{2,60}$/.test(namespace) ||
        (enabled !== undefined && typeof enabled !== "boolean")) {
      return res.status(400).json({ error: "REQUEST_VALIDATION_FAILED" });
    }
    const result = await agentsRepo.add({ id, name, namespace, enabled });
    await recordAuditEvent(req.ownerId, "agent_added", { agentId: id, name });
    return res.status(201).json(result);
  } catch (err) {
    return res.status(400).json({ error: publicError(err) });
  }
});

// ---------------------------------------------------------------------------
// Channels & productions (multi-channel anime production house)
// ---------------------------------------------------------------------------
function getProductionRepository() {
  if (!postgres) throw new Error("STORAGE_NOT_CONFIGURED");
  return new ProductionRepository(postgres);
}

/**
 * Per-Director persisted schedule (sql/029) as a planner input.
 *
 * Used by the owner production route and the Hermes execution bridge so a
 * queued episode always carries the Director's OWN configured duration.
 * Returns null when the Director has no persisted schedule yet (the caller
 * then keeps the documented default) — never an invented configuration.
 */
async function readDirectorSchedule(ownerId, agentId) {
  if (!postgres) throw new Error("STORAGE_NOT_CONFIGURED");
  const repo = new DirectorScheduleRepository(postgres);
  const records = await repo.listScheduleRecords(ownerId, { agentIds: [agentId] });
  if (records.length === 0) return null;
  return records[0].settings;
}

export { readDirectorSchedule };

app.get("/api/channels", authenticateOwner, async (req, res) => {
  try {
    const channels = await getProductionRepository().listChannels(req.ownerId);
    return res.json({ count: channels.length, channels });
  } catch (err) {
    logInternalError("CHANNEL_LIST_FAILED", err);
    return res.status(500).json({ error: "INTERNAL_SERVER_ERROR" });
  }
});

app.post("/api/channels", authenticateOwner, requireCsrf, async (req, res) => {
  try {
    if (!hasOnlyFields(req.body, ["slug", "displayName", "tagline", "language", "agentId"])) {
      return res.status(400).json({ error: "REQUEST_VALIDATION_FAILED" });
    }
    const { slug, displayName, tagline, language, agentId } = req.body;
    if (typeof slug !== "string" || !isValidChannelSlug(slug) ||
        typeof displayName !== "string" || displayName.trim().length < 2 || displayName.length > 120 ||
        (tagline !== undefined && tagline !== null && (typeof tagline !== "string" || tagline.length > 300)) ||
        (language !== undefined && (typeof language !== "string" || language.length > 60))) {
      return res.status(400).json({ error: "REQUEST_VALIDATION_FAILED" });
    }
    const agent = await agentsRepo.get(agentId);
    if (!agent) return res.status(400).json({ error: "AGENT_NOT_FOUND" });
    const repo = getProductionRepository();
    if (await repo.channelSlugExists(req.ownerId, slug)) {
      return res.status(409).json({ error: "CHANNEL_SLUG_EXISTS" });
    }
    const channel = await repo.createChannel(req.ownerId, {
      slug, displayName: displayName.trim(), tagline: tagline ?? null, language, agentId,
    });
    await recordAuditEvent(req.ownerId, "channel_created", { channelId: channel.id, slug });
    return res.status(201).json(channel);
  } catch (err) {
    logInternalError("CHANNEL_CREATE_FAILED", err);
    return res.status(500).json({ error: "INTERNAL_SERVER_ERROR" });
  }
});

app.get("/api/channels/:id", authenticateOwner, async (req, res) => {
  try {
    const channel = await getProductionRepository().getChannel(req.ownerId, req.params.id);
    if (!channel) return res.status(404).json({ error: "CHANNEL_NOT_FOUND" });
    const [releases, destinations] = await Promise.all([
      getProductionRepository().listReleasesForChannel(req.ownerId, req.params.id),
      getProductionRepository().listDestinations(req.ownerId, req.params.id),
    ]);
    // Public-facing fields only. The internal agent name stays server-side
    // (Rule 15): the dashboard uses agentId, never agentInternalName.
    return res.json({
      id: channel.id,
      slug: channel.slug,
      displayName: channel.displayName,
      tagline: channel.tagline,
      language: channel.language,
      agentId: channel.agentId,
      agentEnabled: channel.agentEnabled,
      releases,
      destinations,
    });
  } catch (err) {
    logInternalError("CHANNEL_LOOKUP_FAILED", err);
    return res.status(500).json({ error: "INTERNAL_SERVER_ERROR" });
  }
});

app.get("/api/productions", authenticateOwner, async (req, res) => {
  try {
    const productions = await getProductionRepository().listReleases(req.ownerId);
    return res.json({ count: productions.length, productions });
  } catch (err) {
    logInternalError("PRODUCTION_LIST_FAILED", err);
    return res.status(500).json({ error: "INTERNAL_SERVER_ERROR" });
  }
});

app.post("/api/productions", authenticateOwner, requireCsrf, async (req, releaseEpRes) => {
  try {
    if (!hasOnlyFields(req.body, ["channelId", "title", "season", "episode"])) {
      return releaseEpRes.status(400).json({ error: "REQUEST_VALIDATION_FAILED" });
    }
    const { channelId, title, season, episode } = req.body;
    if (typeof title !== "string" || title.trim().length < 1 || title.length > 200) {
      return releaseEpRes.status(400).json({ error: "PRODUCTION_VALIDATION_FAILED" });
    }
    const seasonNum = Number(season);
    const episodeNum = Number(episode);
    if (!Number.isSafeInteger(seasonNum) || seasonNum < 1 || seasonNum > 100 ||
        !Number.isSafeInteger(episodeNum) || episodeNum < 1 || episodeNum > 2000) {
      return releaseEpRes.status(400).json({ error: "PRODUCTION_VALIDATION_FAILED" });
    }
    const repo = getProductionRepository();
    const channel = await repo.getChannel(req.ownerId, channelId);
    if (!channel) return releaseEpRes.status(404).json({ error: "CHANNEL_NOT_FOUND" });
    if (channel.agentEnabled === false) {
      return releaseEpRes.status(409).json({ error: "AGENT_DISABLED" });
    }

    // Canonical lifecycle (retirement) enforcement: the authoritative production-
    // eligibility state is the Director's canonical mapping (sql/032), not only the
    // row-level enabled flag. A retired or suspended Director cannot queue work.
    try {
      await enforceOperationalActive(postgres, channel.agentId);
    } catch (err) {
      const refusal = lifecycleRefusalCode(err);
      if (refusal) {
        return releaseEpRes.status(409).json({ error: refusal });
      }
      throw err;
    }

    // The Director's configured episode duration is stamped on the queued job
    // (sql/029) so the pipeline renders and QC-checks the configured length.
    let directorSchedule = null;
    try {
      directorSchedule = await readDirectorSchedule(req.ownerId, channel.agentId);
    } catch {
      // Storage/schedule lookup failure must not fake a configuration: the
      // documented default applies and the run records it honestly.
      directorSchedule = null;
    }
    const { release, jobId, conflict } = await repo.createReleaseWithJob(req.ownerId, {
      channelId, agentId: channel.agentId, title: title.trim(), season: seasonNum, episode: episodeNum,
      episodeDurationSeconds: directorSchedule?.episodeDurationSeconds ?? null,
    });
    if (conflict) return releaseEpRes.status(409).json({ error: "PRODUCTION_ALREADY_EXISTS" });

    await recordAuditEvent(req.ownerId, "production_queued", { releaseId: release.id, channelId, title });
    return releaseEpRes.status(201).json({ production: release, jobId });
  } catch (err) {
    logInternalError("PRODUCTION_CREATE_FAILED", err);
    return releaseEpRes.status(500).json({ error: "INTERNAL_SERVER_ERROR" });
  }
});

/**
 * POST /api/productions/:id/run — owner-triggered synchronous pipeline run.
 *
 * Uses the job lifecycle's legal transitions (sql/010 + sql/017):
 * queued → leased → running → succeeded|failed. A background worker
 * (STPH_ENABLE_WORKERS=1) claims jobs the same legal way; when one is
 * running, concurrent runs fail closed because the job is no longer queued.
 * A failed run leaves the job `failed`, retryable via
 * /api/control/jobs/:id/retry (failed → queued is trigger-legal).
 */
app.post("/api/productions/:id/run", authenticateOwner, requireCsrf, async (req, res) => {
  try {
    const repo = getProductionRepository();
    const release = await repo.getRelease(req.ownerId, req.params.id);
    if (!release) return res.status(404).json({ error: "NOT_FOUND" });
    if (release.status === "published") {
      return res.status(409).json({ error: "RELEASE_ALREADY_PUBLISHED" });
    }

    // Find the queued job for this release (owner-scoped, parameterized).
    const queuedJobs = await postgres.query(
      "SELECT id, payload FROM jobs WHERE owner_id = $1 AND capability = 'episode_production' ORDER BY created_at DESC LIMIT 200;",
      [req.ownerId]
    );
    const jobRow = queuedJobs.rows.find(
      (row) => row.payload?.releaseId === req.params.id || safePayloadParse(row.payload)?.releaseId === req.params.id
    );
    if (!jobRow) return res.status(404).json({ error: "NOT_FOUND" });

    // Trigger-legal claim: queued → leased → running (lease bounds the run).
    const channel = await repo.getChannel(req.ownerId, release.channelId);
    const leaseOwner = `api-run-${req.ownerId.slice(0, 8)}`;
    const leaseExpiresAt = new Date(Date.now() + 120_000);
    const claimed = await jobsRepo.claimLeaseById(
      jobRow.id,
      req.ownerId,
      leaseOwner,
      leaseExpiresAt
    );
    if (!claimed || claimed.id !== jobRow.id) {
      return res.status(409).json({ error: "PRODUCTION_JOB_NOT_CLAIMABLE" });
    }
    await jobsRepo.updateStatus(jobRow.id, "running");

    try {
      let directorSchedule = null;
      try {
        if (channel?.agentId) {
          directorSchedule = await readDirectorSchedule(req.ownerId, channel.agentId);
        }
      } catch {
        directorSchedule = null;
      }

      let brain = null;
      try {
        if (postgres && channel?.agentId) {
          const brainRes = await new PostgresDirectorBrainRepository(postgres).getDirectorBrain(
            req.ownerId,
            channel.agentId
          );
          brain = brainRes?.brain ?? null;
        }
      } catch {
        brain = null;
      }

      const studioPackage = await generateStudioEpisodePackage({
        release,
        channel,
        brain,
        targetDurationSeconds:
          directorSchedule?.episodeDurationSeconds ?? release.episodeDurationSeconds ?? undefined,
      });

      const result = await runEpisodePipeline({
        ownerId: req.ownerId,
        releaseId: req.params.id,
        production: repo,
        jobs: jobsRepo,
        evidenceLedger: evidenceRepo,
        directorSchedule,
        studioPackage,
      });

      await jobsRepo.updateStatus(jobRow.id, "succeeded").catch(() => {});

      const [updatedRelease, artifacts] = await Promise.all([
        repo.getRelease(req.ownerId, req.params.id),
        repo.listArtifactsForRelease(req.ownerId, req.params.id),
      ]);

      let approval = null;
      try {
        approval = await submitReleaseToApprovalQueue({
          ownerId: req.ownerId,
          release: updatedRelease ?? release,
          channel,
          brain,
          artifacts,
          studioPackage,
        });
      } catch {
        approval = null;
      }

      return res.json({
        production: updatedRelease,
        artifacts: result.artifacts.length,
        generationMode: studioPackage.generationMode,
        model: studioPackage.model,
        providerFallbackReason: studioPackage.providerFallbackReason,
        approval,
      });
    } catch (pipelineError) {
      // Pipeline recorded the failure; job → failed (legal from running).
      await jobsRepo.updateStatus(jobRow.id, "failed").catch(() => {});
      logInternalError("PRODUCTION_RUN_FAILED", pipelineError);
      return res.status(500).json({ error: "PRODUCTION_RUN_FAILED" });
    }
  } catch (err) {
    logInternalError("PRODUCTION_RUN_ROUTE_FAILED", err);
    return res.status(500).json({ error: "INTERNAL_SERVER_ERROR" });
  }
});

app.get("/api/productions/:id", authenticateOwner, async (req, res) => {
  try {
    const repo = getProductionRepository();
    const release = await repo.getRelease(req.ownerId, req.params.id);
    if (!release) return res.status(404).json({ error: "NOT_FOUND" });
    const [events, artifacts] = await Promise.all([
      repo.listPipelineEvents(req.ownerId, req.params.id),
      repo.listArtifactsForRelease(req.ownerId, req.params.id),
    ]);
    return res.json({ release, events, artifacts });
  } catch (err) {
    logInternalError("PRODUCTION_LOOKUP_FAILED", err);
    return res.status(500).json({ error: "INTERNAL_SERVER_ERROR" });
  }
});

app.get("/api/productions/:id/artifacts/:artifactId", authenticateOwner, async (req, res) => {
  try {
    const repo = getProductionRepository();
    const artifact = await repo.getArtifactWithContent(req.ownerId, req.params.id, req.params.artifactId);
    if (!artifact) return res.status(404).json({ error: "NOT_FOUND" });
    return res.json({ artifact });
  } catch (err) {
    logInternalError("PRODUCTION_ARTIFACT_LOOKUP_FAILED", err);
    return res.status(500).json({ error: "INTERNAL_SERVER_ERROR" });
  }
});

app.post("/api/productions/:id/submit-approval", authenticateOwner, requireCsrf, async (req, res) => {
  try {
    const repo = getProductionRepository();
    const release = await repo.getRelease(req.ownerId, req.params.id);
    if (!release) return res.status(404).json({ error: "NOT_FOUND" });
    if (release.status === "planned" || release.status === "published") {
      return res.status(409).json({
        code: "PRODUCTION_NOT_SUBMITTABLE",
        message: "Run the production pipeline before submitting for Owner approval.",
      });
    }
    const [artifacts, channel] = await Promise.all([
      repo.listArtifactsForRelease(req.ownerId, req.params.id),
      repo.getChannel(req.ownerId, release.channelId),
    ]);
    if (!Array.isArray(artifacts) || artifacts.length === 0) {
      return res.status(409).json({
        code: "PRODUCTION_ARTIFACTS_MISSING",
        message: "At least one completed pipeline artifact is required.",
      });
    }
    let brain = null;
    try {
      if (postgres && channel?.agentId) {
        const brainRes = await new PostgresDirectorBrainRepository(postgres).getDirectorBrain(
          req.ownerId,
          channel.agentId
        );
        brain = brainRes?.brain ?? null;
      }
    } catch {
      brain = null;
    }
    const runtime = getPublishingApprovals();
    if (!runtime) {
      return res.status(503).json({
        code: "PUBLISHING_APPROVALS_UNAVAILABLE",
        message: "Publishing approvals require configured persistence.",
      });
    }
    const approval = await submitReleaseToApprovalQueue({
      ownerId: req.ownerId,
      release,
      channel,
      brain,
      artifacts,
      studioPackage: null,
    });
    if (!approval) {
      return res.status(409).json({
        code: "PRODUCTION_ARTIFACT_HASH_MISSING",
        message: "A valid SHA-256 artifact digest is required to open an approval gate.",
      });
    }
    await recordAuditEvent(req.ownerId, "production_submitted_for_approval", {
      releaseId: release.id,
      approvalId: approval.approvalId,
      artifactSha256: approval.artifactSha256,
    });
    return res.status(201).json({ approval });
  } catch (err) {
    const status = Number(err?.status) || 500;
    if (status < 500 && err?.code) {
      return res.status(status).json({ code: err.code, message: err.message });
    }
    logInternalError("PRODUCTION_SUBMIT_APPROVAL_FAILED", err);
    return res.status(500).json({ error: "INTERNAL_SERVER_ERROR" });
  }
});

/**
 * Stable HTTP status for the wired YouTube upload path (Issue #217). Artifact
 * and approval gates are conflicts (409); unconfigured custody is 503; rate
 * limits surface as 429; provider-side failures stay truthful 502s; Rule 15
 * and private-first denials are 403. Unknown codes never claim success.
 */
const PUBLISH_UPLOAD_CONFLICTS = new Set([
  "ASSEMBLY_ARTIFACT_MISSING",
  "ARTIFACT_NOT_FFPROBE_VERIFIED",
  "ARTIFACT_MEDIA_UNAVAILABLE",
  "DIRECTOR_BINDING_MISSING",
  "YOUTUBE_MEDIA_SOURCE_INVALID",
  "YOUTUBE_MEDIA_SOURCE_UNREADABLE",
  "YOUTUBE_MEDIA_HASH_MISMATCH",
  "PUBLISHING_SNAPSHOT_INVALID",
  "OWNER_APPROVAL_REQUIRED",
  "APPROVAL_EXPIRED",
  "APPROVAL_ARTIFACT_MISMATCH",
  "APPROVAL_DESTINATION_MISMATCH",
  "PUBLISHING_REQUEST_UNAVAILABLE",
  "PUBLISHING_RECEIPT_UNAVAILABLE",
]);
const PUBLISH_UPLOAD_UNAVAILABLE = new Set([
  "STORAGE_NOT_CONFIGURED",
  "SECRET_MANAGER_NOT_CONFIGURED",
  "SECRET_MANAGER_ENTRY_NOT_FOUND",
  "SECRET_MANAGER_UNREACHABLE",
  "SECRET_MANAGER_AUTH_FAILED",
  "OAUTH_NOT_CONFIGURED",
  "OAUTH_ACCOUNT_NOT_FOUND",
  "OAUTH_ACCOUNT_NOT_CONNECTED",
  "OAUTH_SECRET_READ_FAILED",
  "OAUTH_SERVICE_UNAVAILABLE",
  "PUBLISHING_REPOSITORY_UNAVAILABLE",
]);
function statusForPublishUploadError(code) {
  if (PUBLISH_UPLOAD_CONFLICTS.has(code)) return 409;
  if (PUBLISH_UPLOAD_UNAVAILABLE.has(code)) return 503;
  if (code === "YOUTUBE_UPLOAD_RATE_LIMITED") return 429;
  if (code === "AGENT_NAME_LEAKAGE_DENIED" || code === "YOUTUBE_PUBLIC_UPLOAD_FORBIDDEN") return 403;
  if (code === "REQUEST_VALIDATION_FAILED" || code === "CAPTION_SNAPSHOT_INVALID") return 400;
  if (code.startsWith("YOUTUBE_")) return 502;
  if (code.startsWith("OAUTH_") || code.startsWith("SECRET_MANAGER_")) return 503;
  return 500;
}

/**
 * POST /api/productions/:id/publish (Rule 7 gate):
 * body { destinationId, captionSnapshot? } — marks a ready release published
 * to an owner-scoped destination with non-empty public attribution.
 *
 * YOUTUBE destinations execute the REAL private upload through the wired
 * publisher (Issue #217): Director binding → FFprobe-verified assembly
 * artifact → durable approval bound to the exact artifact hash →
 * Director-scoped OAuth token (secret-manager boundary only) → official
 * resumable upload → durable receipt + `platform_publish` evidence + audit.
 * The release flips to `published` only AFTER a real receipt exists; every
 * failure returns a stable code, leaves the release untouched, and never
 * fabricates a platform ID (Rules 1/2/7/17). Visibility is forced `private`;
 * the body cannot request public. Unconfigured custody fails closed (503) —
 * intent is never recorded as a substitute for a real upload.
 *
 * Other platforms are NOT wired on this release route. There is no official
 * publisher bound here for them, so the route REFUSES the request with
 * `501 PUBLISH_PLATFORM_NOT_WIRED` and leaves the release in `review`.
 * It previously recorded an "intent" and flipped the release to `published`,
 * which claimed a publication that never happened (Rules 1/2/7). The honest
 * private-first test for those platforms lives on
 * `POST /ops/publishing/:agentId/private-test`, where a real publisher must
 * return a genuine receipt.
 */
app.post("/api/productions/:id/publish", authenticateOwner, requireCsrf, async (req, res) => {
  try {
    if (!hasOnlyFields(req.body, ["destinationId", "captionSnapshot"])) {
      return res.status(400).json({ error: "REQUEST_VALIDATION_FAILED" });
    }
    let captionSnapshot;
    if (req.body.captionSnapshot !== undefined) {
      const snapshot = req.body.captionSnapshot;
      if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot) ||
          Buffer.byteLength(JSON.stringify(snapshot), "utf8") > 4096) {
        return res.status(400).json({ error: "CAPTION_SNAPSHOT_INVALID" });
      }
      captionSnapshot = snapshot;
    }
    const repo = getProductionRepository();
    const release = await repo.getRelease(req.ownerId, req.params.id);
    if (!release) return res.status(404).json({ error: "NOT_FOUND" });
    const destination = await repo.getDestination(req.ownerId, req.body.destinationId);
    const gate = evaluatePublishGate({ release, destination });
    if (!gate.ok) {
      return res.status(gate.code === "RELEASE_NOT_FOUND" ? 404 : 409).json({ error: gate.code });
    }

    // ---- Wired YouTube path (Issue #217): real private upload, receipt-first.
    // `youtube_shorts` reuses the Director's own YouTube OAuth connection without duplicating secrets.
    if (destination.platform === "youtube" || destination.platform === "youtube_shorts") {
      let upload;
      try {
        const oauthService = new YouTubeOAuthService({ db: postgres });
        upload = await executeYouTubePublish({
          ownerId: req.ownerId,
          release,
          destination,
          artifacts: await repo.listArtifactsForRelease(req.ownerId, req.params.id),
          captionSnapshot,
          publishingRepo,
          evidenceLedger: evidenceRepo,
          oauthService,
          publishTransport: getYouTubeOAuthRuntime().publishTransport ?? null,
        });
      } catch (error) {
        const code = typeof error?.code === "string" && error.code.length <= 80
          ? error.code
          : "PUBLISH_UPLOAD_FAILED";
        logInternalError("PRODUCTION_PUBLISH_FAILED", error);
        try {
          await recordAuditEvent(req.ownerId, "production_publish_recorded", {
            releaseId: req.params.id,
            destinationId: destination.id,
            outcome: "platform_upload_failed",
            errorCode: code,
          });
        } catch (auditError) {
          logInternalError("PUBLISH_AUDIT_FAILED", auditError);
        }
        return res.status(statusForPublishUploadError(code)).json({ error: code });
      }

      const published = await repo.updateReleaseStatus(req.ownerId, req.params.id, "published");
      await repo.recordPipelineEvent({
        releaseId: req.params.id,
        ownerId: req.ownerId,
        stage: "complete",
        status: "succeeded",
        detail: {
          publishIntentRecorded: true,
          platformUpload: {
            platform: destination.platform,
            accountPlatform: "youtube",
            destinationId: destination.id,
            platformPostId: upload.platformPostId,
            visibility: upload.visibility,
            duplicate: upload.duplicate === true,
          },
        },
      });
      await recordAuditEvent(req.ownerId, "production_publish_recorded", {
        releaseId: req.params.id,
        destinationId: destination.id,
        outcome: "platform_upload_succeeded",
        platformPostId: upload.platformPostId,
        visibility: upload.visibility,
        duplicate: upload.duplicate === true,
      });
      return res.json({
        production: published,
        destination: { id: destination.id, platform: destination.platform, handle: destination.handle },
        receipt: {
          platform: "youtube",
          platformPostId: upload.platformPostId,
          platformUrl: upload.platformUrl,
          providerResponseSha256: upload.providerResponseSha256,
          visibility: upload.visibility,
          publishingRequestId: upload.publishingRequestId,
          duplicate: upload.duplicate === true,
        },
      });
    }

    // ---- Other platforms: no release publisher is wired here. Refuse rather
    // than record an "intent" and mark the release published: that claimed a
    // publication which never occurred (Rules 1/2/7). The release is left
    // untouched, so it can still be published once a real integration exists.
    await recordAuditEvent(req.ownerId, "production_publish_rejected", {
      releaseId: req.params.id,
      destinationId: destination.id,
      platform: destination.platform,
      outcome: "platform_not_wired",
      errorCode: "PUBLISH_PLATFORM_NOT_WIRED",
    });
    return res.status(501).json({
      error: "PUBLISH_PLATFORM_NOT_WIRED",
      platform: destination.platform,
      message:
        "No release publisher is wired for this platform; nothing was published and the release is unchanged.",
    });
  } catch (err) {
    logInternalError("PRODUCTION_PUBLISH_FAILED", err);
    return res.status(500).json({ error: "INTERNAL_SERVER_ERROR" });
  }
});

// ---------------------------------------------------------------------------
// Publish destinations
// ---------------------------------------------------------------------------
app.get("/api/channels/:id/destinations", authenticateOwner, async (req, res) => {
  try {
    const destinations = await getProductionRepository().listDestinations(req.ownerId, req.params.id);
    return res.json({ count: destinations.length, destinations });
  } catch (err) {
    logInternalError("DESTINATION_LIST_FAILED", err);
    return res.status(500).json({ error: "INTERNAL_SERVER_ERROR" });
  }
});

app.post("/api/channels/:id/destinations", authenticateOwner, requireCsrf, async (req, res) => {
  try {
    if (!hasOnlyFields(req.body, ["platform", "handle", "isPrimary", "publicAttribution"])) {
      return res.status(400).json({ error: "REQUEST_VALIDATION_FAILED" });
    }
    const { platform, handle, isPrimary, publicAttribution } = req.body;
    if (!isKnownPlatform(platform) ||
        typeof handle !== "string" || handle.trim().length < 2 || handle.length > 120 ||
        typeof publicAttribution !== "string" || publicAttribution.trim().length < 2 || publicAttribution.length > 200) {
      return res.status(400).json({ error: "REQUEST_VALIDATION_FAILED" });
    }
    const repo = getProductionRepository();
    const channel = await repo.getChannel(req.ownerId, req.params.id);
    if (!channel) return res.status(404).json({ error: "CHANNEL_NOT_FOUND" });
    const destination = await repo.createDestination(req.ownerId, {
      channelId: req.params.id,
      platform,
      handle: handle.trim(),
      isPrimary: isPrimary === true,
      publicAttribution: publicAttribution.trim(),
    });
    await recordAuditEvent(req.ownerId, "destination_created", { channelId: req.params.id, destinationId: destination.id, platform });
    return res.status(201).json(destination);
  } catch (err) {
    logInternalError("DESTINATION_CREATE_FAILED", err);
    return res.status(500).json({ error: "INTERNAL_SERVER_ERROR" });
  }
});

// ---------------------------------------------------------------------------
// Director workspace (persistent communication window, roadmap, memory)
// ---------------------------------------------------------------------------

function getDirectorWorkspaceRepository() {
  if (!postgres) throw new Error("STORAGE_NOT_CONFIGURED");
  return new DirectorWorkspaceRepository(postgres);
}

/** Resolves :agentId to an existing agent; returns the agent or sends 404. */
async function resolveAgentOr404(req, res, agentId) {
  const agent = await agentsRepo.get(agentId);
  if (!agent) {
    res.status(404).json({ error: "AGENT_NOT_FOUND" });
    return null;
  }
  return agent;
}

/**
 * GET /api/directors/:agentId/conversation — the persistent communication
 * window (lazily created; Director #50 gets the same window as #01).
 */
app.get("/api/directors/:agentId/conversation", authenticateOwner, async (req, res) => {
  try {
    if (!(await resolveAgentOr404(req, res, req.params.agentId))) return;
    const repo = getDirectorWorkspaceRepository();
    const conversation = await repo.getOrCreateConversation(req.ownerId, req.params.agentId);
    const messages = await repo.listMessages(req.ownerId, req.params.agentId);
    return res.json({ conversation, messages });
  } catch (err) {
    logInternalError("DIRECTOR_CONVERSATION_FAILED", err);
    return res.status(500).json({ error: "INTERNAL_SERVER_ERROR" });
  }
});

/**
 * POST /api/directors/:agentId/conversation — append a message with explicit
 * execution semantics (conversation | proposal | instruction | decision).
 * Recording NEVER triggers production or publishing: conversation is not
 * execution (Blueprint §10). Decisions are evidence, not side effects.
 */
app.post("/api/directors/:agentId/conversation", authenticateOwner, requireCsrf, async (req, res) => {
  try {
    if (!hasOnlyFields(req.body, ["sender", "kind", "body"])) {
      return res.status(400).json({ error: "REQUEST_VALIDATION_FAILED" });
    }
    if (!(await resolveAgentOr404(req, res, req.params.agentId))) return;
    const repo = getDirectorWorkspaceRepository();
    const message = await repo.appendMessage(req.ownerId, req.params.agentId, req.body);
    await recordAuditEvent(req.ownerId, "director_message_recorded", {
      agentId: req.params.agentId,
      messageId: message.id,
      kind: message.kind,
      sender: message.sender,
    });
    return res.status(201).json(message);
  } catch (err) {
    if (err.message === "MESSAGE_VALIDATION_FAILED") {
      return res.status(400).json({ error: "MESSAGE_VALIDATION_FAILED" });
    }
    logInternalError("DIRECTOR_MESSAGE_FAILED", err);
    return res.status(500).json({ error: "INTERNAL_SERVER_ERROR" });
  }
});

/** GET /api/directors/:agentId/roadmap — long-term roadmap, optional ?bucket=. */
app.get("/api/directors/:agentId/roadmap", authenticateOwner, async (req, res) => {
  try {
    if (!(await resolveAgentOr404(req, res, req.params.agentId))) return;
    const bucket = req.query.bucket === undefined ? null : String(req.query.bucket);
    const items = await getDirectorWorkspaceRepository().listRoadmap(req.ownerId, req.params.agentId, { bucket });
    return res.json({ count: items.length, items });
  } catch (err) {
    if (err.message === "ROADMAP_VALIDATION_FAILED") {
      return res.status(400).json({ error: "ROADMAP_VALIDATION_FAILED" });
    }
    logInternalError("DIRECTOR_ROADMAP_LIST_FAILED", err);
    return res.status(500).json({ error: "INTERNAL_SERVER_ERROR" });
  }
});

/** POST /api/directors/:agentId/roadmap — add a roadmap item to a bucket. */
app.post("/api/directors/:agentId/roadmap", authenticateOwner, requireCsrf, async (req, res) => {
  try {
    if (!hasOnlyFields(req.body, ["bucket", "title", "detail"])) {
      return res.status(400).json({ error: "REQUEST_VALIDATION_FAILED" });
    }
    if (!(await resolveAgentOr404(req, res, req.params.agentId))) return;
    const item = await getDirectorWorkspaceRepository().addRoadmapItem(req.ownerId, req.params.agentId, req.body);
    await recordAuditEvent(req.ownerId, "director_roadmap_item_added", {
      agentId: req.params.agentId,
      itemId: item.id,
      bucket: item.bucket,
    });
    return res.status(201).json(item);
  } catch (err) {
    if (err.message === "ROADMAP_VALIDATION_FAILED") {
      return res.status(400).json({ error: "ROADMAP_VALIDATION_FAILED" });
    }
    logInternalError("DIRECTOR_ROADMAP_ADD_FAILED", err);
    return res.status(500).json({ error: "INTERNAL_SERVER_ERROR" });
  }
});

/** PATCH /api/directors/roadmap/:itemId — move an item through its lifecycle. */
app.patch("/api/directors/roadmap/:itemId", authenticateOwner, requireCsrf, async (req, res) => {
  try {
    if (!hasOnlyFields(req.body, ["status"])) {
      return res.status(400).json({ error: "REQUEST_VALIDATION_FAILED" });
    }
    const updated = await getDirectorWorkspaceRepository().updateRoadmapItemStatus(req.ownerId, req.params.itemId, req.body.status);
    if (!updated) return res.status(404).json({ error: "ROADMAP_ITEM_NOT_FOUND" });
    await recordAuditEvent(req.ownerId, "director_roadmap_item_updated", {
      itemId: req.params.itemId,
      status: updated.status,
    });
    return res.json(updated);
  } catch (err) {
    if (err.message === "ROADMAP_VALIDATION_FAILED") {
      return res.status(400).json({ error: "ROADMAP_VALIDATION_FAILED" });
    }
    logInternalError("DIRECTOR_ROADMAP_UPDATE_FAILED", err);
    return res.status(500).json({ error: "INTERNAL_SERVER_ERROR" });
  }
});

/** GET /api/directors/:agentId/memory — isolated memory for one director. */
app.get("/api/directors/:agentId/memory", authenticateOwner, async (req, res) => {
  try {
    if (!(await resolveAgentOr404(req, res, req.params.agentId))) return;
    const entries = await getDirectorWorkspaceRepository().listMemory(req.ownerId, req.params.agentId);
    return res.json({ count: entries.length, entries });
  } catch (err) {
    logInternalError("DIRECTOR_MEMORY_LIST_FAILED", err);
    return res.status(500).json({ error: "INTERNAL_SERVER_ERROR" });
  }
});

/** PUT /api/directors/:agentId/memory/:category — upsert one memory category. */
app.put("/api/directors/:agentId/memory/:category", authenticateOwner, requireCsrf, async (req, res) => {
  try {
    if (!hasOnlyFields(req.body, ["content"])) {
      return res.status(400).json({ error: "REQUEST_VALIDATION_FAILED" });
    }
    if (!(await resolveAgentOr404(req, res, req.params.agentId))) return;
    const entry = await getDirectorWorkspaceRepository().saveMemory(req.ownerId, req.params.agentId, {
      category: req.params.category,
      content: req.body.content,
    });
    await recordAuditEvent(req.ownerId, "director_memory_saved", {
      agentId: req.params.agentId,
      category: entry.category,
    });
    return res.json(entry);
  } catch (err) {
    if (err.message === "MEMORY_VALIDATION_FAILED") {
      return res.status(400).json({ error: "MEMORY_VALIDATION_FAILED" });
    }
    logInternalError("DIRECTOR_MEMORY_SAVE_FAILED", err);
    return res.status(500).json({ error: "INTERNAL_SERVER_ERROR" });
  }
});

// ---------------------------------------------------------------------------
// Evidence & audit
// ---------------------------------------------------------------------------
app.get("/api/evidence", authenticateOwner, async (req, res) => {
  try {
    return res.json(await evidenceRepo.list());
  } catch (err) {
    logInternalError("EVIDENCE_LIST_FAILED", err);
    return res.status(500).json({ error: "INTERNAL_SERVER_ERROR" });
  }
});

app.get("/api/audit", authenticateOwner, async (req, res) => {
  try {
    return res.json(await listAuditEvents());
  } catch (err) {
    logInternalError("AUDIT_LIST_FAILED", err);
    return res.status(500).json({ error: "INTERNAL_SERVER_ERROR" });
  }
});

// ---------------------------------------------------------------------------
// Metrics (monitoring hook — Prometheus/Grafana scrape target)
// ---------------------------------------------------------------------------
app.get("/api/metrics", authenticateOwner, async (req, res) => {
  try {
    const [agents, jobs, evidence, sessions, channels] = await Promise.all([
      postgres.query("SELECT count(*)::integer AS count FROM agents"),
      postgres.query("SELECT status, count(*)::integer AS count FROM jobs GROUP BY status"),
      postgres.query("SELECT count(*)::integer AS count FROM evidence_events"),
      postgres.query("SELECT count(*)::integer AS count FROM owner_sessions WHERE revoked_at IS NULL"),
      postgres.query("SELECT count(*)::integer AS count FROM channels WHERE owner_id = $1", [req.ownerId]),
    ]);
    const jobsByStatus = {};
    for (const row of jobs.rows) jobsByStatus[row.status] = Number(row.count);
    return res.json({
      timestamp: new Date().toISOString(),
      storage: storageMode,
      agents: Number(agents.rows[0]?.count ?? 0),
      jobsByStatus,
      evidenceEvents: Number(evidence.rows[0]?.count ?? 0),
      activeSessions: Number(sessions.rows[0]?.count ?? 0),
      channels: Number(channels.rows[0]?.count ?? 0),
      process: {
        uptimeSeconds: Math.round(process.uptime()),
        memoryRssMb: Math.round(process.memoryUsage().rss / 1024 / 1024),
        nodeVersion: process.version,
      },
    });
  } catch (err) {
    logInternalError("METRICS_FAILED", err);
    return res.status(500).json({ error: "INTERNAL_SERVER_ERROR" });
  }
});

// Evidence-ledger dashboard analytics (4 live charts + Director × Platform matrix)
app.use(
  "/api/dashboard",
  authenticateOwner,
  createDashboardAnalyticsRouter({
    db: () => postgres,
    evidenceRepo,
    agentsRepo,
    productionRepo: () => getProductionRepository(),
    getStorageInfo: () => ({ storageMode, isDemoStorage: storageMode === "demo" }),
  })
);

// ---------------------------------------------------------------------------
// Owner dashboard routers (content runs + control mutations)
// ---------------------------------------------------------------------------
app.use("/api/content-runs", authenticateOwner, createContentRunsRouter({
  packageRunStore: {
    async listRuns(ownerId) {
      const rows = await postgres.query("SELECT * FROM jobs WHERE owner_id = $1 ORDER BY created_at DESC LIMIT 100", [ownerId]);
      return rows.rows.map((row) => ({
        packageTaskId: row.id,
        orchestrator: "job_queue",
        agentId: row.agent_id,
        ownerId: row.owner_id,
        readiness: row.status === "succeeded" ? "ready" : "pending",
        reasonCode: null,
        stagesCompleted: [],
        publication: { requested: false, status: null },
        provenance: { generationMode: "queue", providerCalls: Number(row.attempts ?? 0), networkCalls: 0, generatedMediaCount: 0, mediaStatus: null },
      }));
    },
    async getRun(ownerId, packageTaskId) {
      const rows = await postgres.query("SELECT * FROM jobs WHERE id = $1 AND owner_id = $2", [packageTaskId, ownerId]);
      if (rows.rows.length === 0) return null;
      const row = rows.rows[0];
      return {
        packageTaskId: row.id,
        orchestrator: "job_queue",
        agentId: row.agent_id,
        ownerId: row.owner_id,
        readiness: row.status === "succeeded" ? "ready" : "pending",
        reasonCode: null,
        stages: [{ stage: "job", status: row.status, taskId: row.id, jobType: row.capability }],
        plans: {},
        stagesCompleted: [],
        publication: { requested: false, status: null },
        provenance: { generationMode: "queue", providerCalls: Number(row.attempts ?? 0), networkCalls: 0, generatedMediaCount: 0, mediaStatus: null },
      };
    },
  },
  evidenceLedger: {
    list: () => evidenceRepo.list(),
  },
}));

const control = createOwnerControlRouter({
  sessions: new Map(),
  jobControlStore: null,
  evidenceLedger: null,
  resilienceRepository: null,
  dbAdapter: postgres,
});
app.use("/api/control", authenticateOwner, control);

// ---------------------------------------------------------------------------
// Secrets & Connections (Issue #164): provider catalog + per-director
// connections. Owner routes: authenticated session, CSRF on mutations,
// server-authoritative scoping, audit events, safe DTOs (Rules 5/6/15/17).
// ---------------------------------------------------------------------------
app.use("/api/providers", authenticateOwner, createProviderCatalogRouter());
app.use("/api/connections", authenticateOwner, createDirectorConnectionsRouter({
  db: () => postgres,
  recordAuditEvent,
}));

// YouTube OAuth lifecycle (Issue #206): owner-scoped start/callback/status/
// revoke behind the same session auth, CSRF-on-mutations, audit events, and
// safe DTOs. Tokens travel ONLY to the injected external secret-manager
// adapter; PostgreSQL stores an opaque locator (Rule 17). Without a wired
// secret-manager adapter every connect/revoke degrades HONESTLY (503).
app.use("/api/youtube", authenticateOwner, createYouTubeOAuthRouter({
  db: () => postgres,
  recordAuditEvent,
}));

// Generic per-Director SOCIAL account connections (Section 6): facebook /
// instagram / snapchat / bilibili behind the identical security contract as
// YouTube — session auth, CSRF on mutations, single-use expiring hashed
// state, official endpoints, provider identity verification, opaque
// secret-manager custody, and honest Director-scoped status/revocation.
// Without app config or a wired secret-manager adapter every route degrades
// HONESTLY (503/501) — nothing is faked (Rules 1, 3, 17).
app.use("/api/social", authenticateOwner, createSocialOAuthRouter({
  db: () => postgres,
  recordAuditEvent,
}));

// Hermes manager command center (Issue #166): auditable decision layer.
// Decision authority without secret access — the evidence lookup below is
// the only bridge to the ledger, returning a found/verified boolean only.
// Canonical Director registry lifecycle (Phase 2): the single authoritative
// lifecycle state for the ten canonical Directors, with the active-only cap.
app.use("/api/canonical-directors", authenticateOwner, createCanonicalDirectorRouter({
  db: () => postgres,
  recordAuditEvent,
}));

app.use("/api/hermes", authenticateOwner, createHermesRouter({
  recordAuditEvent,
  // Phase 2C: the manager and its execution bridge both consult the canonical
  // Director mapping before any production work is queued.
  canonicalGuard: {
    assertActive: (agentId) => enforceOperationalActive(postgres, agentId),
  },
  // Durable decision store (Issue #172): PostgresHermesDecisionStore over
  // sql/023 — lazy adapter resolution; honest 503 before configureRuntime.
  db: () => postgres,
  fetchEvidence: async (receiptId) => {
    try {
      const events = await evidenceRepo.list();
      return events.some((event) => event?.receiptId === receiptId || event?.id === receiptId)
        ? { found: true }
        : { found: false };
    } catch {
      return { found: false };
    }
  },
  // Issue #168: execution bridge dependencies — lazy so module load order
  // (configureRuntime) cannot break mounting; the real evidence ledger is
  // the same append-only chain every worker writes to.
  productionRepository: () => getProductionRepository(),
  evidenceLedger: evidenceRepo,
  // Master prompt §5: Hermes plans against each Director's OWN persisted
  // schedule — the configured episode duration is stamped on the queued job.
  directorScheduleProvider: ({ ownerId, agentId }) => readDirectorSchedule(ownerId, agentId),
  // Creative identity (DCIIS Phase 2 wiring): OPT-IN. When
  // HERMES_CREATIVE_CONTEXT=enabled, Hermes attaches the Director's allowlisted
  // charter context to the queued decision; otherwise the result and evidence
  // shapes are byte-identical to before.
  directorIdentityProvider: ({ agentId }) => generateSanitizedWorkerContext(agentId),
  creativeContextEnabled: process.env.HERMES_CREATIVE_CONTEXT === "enabled",
}));

// Per-Director episode duration & daily production schedule (sql/029).
// Owner routes: authenticated session + CSRF on mutations + audit events.
app.use("/api/scheduling", authenticateOwner, createDirectorScheduleRouter({
  db: () => postgres,
  recordAuditEvent,
  productionRepository: () => getProductionRepository(),
}));

// FORGE Private Control Plane & Permission Gateway (Phase 2.7, v1.2).
//
// Every route requires the real Owner session (`authenticateOwner`), the
// `owner` role resolved from that session's Owner record, and a cryptographically
// validated CSRF token on mutations. The router is handed the resolved session
// and a verifier that only passes when the guard above actually validated the
// token — there is no unconditional bypass.
//
// Durable state (D3): the control plane is bound to the PostgreSQL repository
// whenever a real pool exists. Demo mode keeps the explicitly labelled
// local-memory adapter. In production a missing pool fails closed with 503 —
// durable-looking operation is never served from memory.
// Lazy: this module is evaluated before `configureRuntime()` chooses the
// storage adapter, so the control plane is created on first use and bound to
// whatever pool actually exists at that moment.
let forgeControlPlane = null;
function getForgeControlPlane() {
  if (!forgeControlPlane) {
    forgeControlPlane = new ForgeControlPlane({
      repository: postgres?.pool ? new PostgresForgeRepository(postgres.pool) : null,
    });
  }
  return forgeControlPlane;
}

/**
 * Fail closed: a production runtime without durable FORGE persistence must not
 * accept control-plane calls at all (no silent memory fallback).
 */
export function createForgePersistenceGuard({ isProduction, isDurable }) {
  return function forgePersistenceGuard(req, res, next) {
    const durable = typeof isDurable === "function" ? isDurable() : isDurable;
    if (isProduction && !durable) {
      return res.status(503).json({
        code: "FORGE_PERSISTENCE_UNAVAILABLE",
        message: "FORGE requires durable PostgreSQL persistence and it is not available.",
      });
    }
    return next();
  };
}

app.use(
  "/api/forge",
  createForgePersistenceGuard({
    isProduction: process.env.NODE_ENV === "production",
    isDurable: () => getForgeControlPlane().isDurable(),
  }),
  authenticateOwner,
  createForgeOwnerSessionGate({ findOwnerById: (id) => ownersRepo.findById(id) }),
  forgeCsrfGuard,
  (req, res, next) => getForgeControlRouter()(req, res, next)
);

// The router is built once, against the control plane that exists after the
// runtime was configured (never against a pre-configuration memory instance).
let forgeControlRouter = null;
function getForgeControlRouter() {
  if (!forgeControlRouter) {
    forgeControlRouter = createForgeControlRouter({
      controlPlane: getForgeControlPlane(),
      authenticateSession: (req) => req.forgeSession ?? null,
      verifyCsrf: (req) => req.forgeCsrfVerified === true,
    });
  }
  return forgeControlRouter;
}

// HERMES -> ECC Durable Engineering Request Queue (Blueprint §19.5, Gap G11).
// Strict separation from the production job queue: all engineering requests
// between HERMES and ECC enter here with idempotency, authority enforcement,
// and evidence-backed closure. Fails closed (503) without a Postgres pool.
let eccQueueRouter = null;
function getEccQueueRouter() {
  if (!eccQueueRouter) {
    if (!postgres?.pool) return null;
    eccQueueRouter = createEccQueueRouter({
      repository: new PostgresEccQueueRepository(postgres.pool),
      verifyCsrf: (req) => req.forgeCsrfVerified === true,
      getOwnerId: (req) => req.forgeSession?.id ?? null,
      recordAuditEvent,
    });
  }
  return eccQueueRouter;
}

app.use(
  "/api/ecc",
  (req, res, next) => {
    if (process.env.NODE_ENV === "production" && !postgres?.pool) {
      return res.status(503).json({
        error: "ECC_QUEUE_STORAGE_UNAVAILABLE",
      });
    }
    return next();
  },
  authenticateOwner,
  createForgeOwnerSessionGate({ findOwnerById: (id) => ownersRepo.findById(id) }),
  forgeCsrfGuard,
  (req, res, next) => {
    const router = getEccQueueRouter();
    if (!router) {
      return res.status(503).json({ error: "ECC_QUEUE_STORAGE_UNAVAILABLE" });
    }
    return router(req, res, next);
  }
);

// Commercial Operations & 9-Class Financial Ledger (Blueprint §11, §19.2, Gap G2).
let commercialRouter = null;
function getCommercialRouter() {
  if (!commercialRouter) {
    if (!postgres?.pool) return null;
    commercialRouter = createCommercialRouter({
      repository: new PostgresCommercialRepository(postgres.pool),
      verifyCsrf: (req) => req.forgeCsrfVerified === true,
      getOwnerId: (req) => req.forgeSession?.id ?? null,
      recordAuditEvent,
    });
  }
  return commercialRouter;
}

app.use(
  "/api/commercial",
  (req, res, next) => {
    if (process.env.NODE_ENV === "production" && !postgres?.pool) {
      return res.status(503).json({
        error: "COMMERCIAL_STORAGE_UNAVAILABLE",
      });
    }
    return next();
  },
  authenticateOwner,
  createForgeOwnerSessionGate({ findOwnerById: (id) => ownersRepo.findById(id) }),
  forgeCsrfGuard,
  (req, res, next) => {
    const router = getCommercialRouter();
    if (!router) {
      return res.status(503).json({ error: "COMMERCIAL_STORAGE_UNAVAILABLE" });
    }
    return router(req, res, next);
  }
);

// Render, Compute, Storage, Quota & Cost Telemetry (Blueprint §19.3, §19.8 M11, Gap G10).
let telemetryRouter = null;
function getTelemetryRouter() {
  if (!telemetryRouter) {
    if (!postgres?.pool) return null;
    telemetryRouter = createTelemetryRouter({
      repository: new PostgresTelemetryRepository(postgres.pool),
      verifyCsrf: (req) => req.forgeCsrfVerified === true,
      getOwnerId: (req) => req.forgeSession?.id ?? null,
      recordAuditEvent,
    });
  }
  return telemetryRouter;
}

app.use(
  "/api/telemetry",
  (req, res, next) => {
    if (process.env.NODE_ENV === "production" && !postgres?.pool) {
      return res.status(503).json({
        error: "TELEMETRY_STORAGE_UNAVAILABLE",
      });
    }
    return next();
  },
  authenticateOwner,
  createForgeOwnerSessionGate({ findOwnerById: (id) => ownersRepo.findById(id) }),
  forgeCsrfGuard,
  (req, res, next) => {
    const router = getTelemetryRouter();
    if (!router) {
      return res.status(503).json({ error: "TELEMETRY_STORAGE_UNAVAILABLE" });
    }
    return router(req, res, next);
  }
);

// Character Reference Sets & World Continuity Store (Blueprint §19.3, §19.8 M3, Gaps G6 & G7).
let continuityRouter = null;
function getContinuityRouter() {
  if (!continuityRouter) {
    if (!postgres?.pool) return null;
    continuityRouter = createContinuityRouter({
      repository: new PostgresContinuityRepository(postgres.pool),
      verifyCsrf: (req) => req.forgeCsrfVerified === true,
      getOwnerId: (req) => req.forgeSession?.id ?? null,
    });
  }
  return continuityRouter;
}

app.use(
  "/api/continuity",
  (req, res, next) => {
    if (process.env.NODE_ENV === "production" && !postgres?.pool) {
      return res.status(503).json({
        error: "CONTINUITY_STORAGE_UNAVAILABLE",
      });
    }
    return next();
  },
  authenticateOwner,
  createForgeOwnerSessionGate({ findOwnerById: (id) => ownersRepo.findById(id) }),
  forgeCsrfGuard,
  (req, res, next) => {
    const router = getContinuityRouter();
    if (!router) {
      return res.status(503).json({ error: "CONTINUITY_STORAGE_UNAVAILABLE" });
    }
    return router(req, res, next);
  }
);

// Distribution Profiles, Platform Capability Matrix, Compliance Audits & Credential Lifecycle (G1, G3, G5).
const distributionProfilesRouter = createDistributionProfilesRouter({
  getRepository: () => (postgres ? new PostgresDistributionProfileRepository(postgres) : null),
  verifyCsrf: (req) => req.forgeCsrfVerified === true,
  getOwnerId: (req) => req.forgeSession?.id ?? null,
  recordAuditEvent,
});

app.use(
  "/api/distribution-profiles",
  (req, res, next) => {
    if (process.env.NODE_ENV === "production" && !postgres?.pool) {
      return res.status(503).json({ error: "DISTRIBUTION_STORAGE_UNAVAILABLE" });
    }
    return next();
  },
  authenticateOwner,
  createForgeOwnerSessionGate({ findOwnerById: (id) => ownersRepo.findById(id) }),
  forgeCsrfGuard,
  distributionProfilesRouter
);

// Shared Platform Quota Pools & Fair-Share Isolation (G4).
const sharedQuotaRouter = createSharedQuotaRouter({
  getRepository: () => (postgres ? new PostgresSharedQuotaRepository(postgres) : null),
  verifyCsrf: (req) => req.forgeCsrfVerified === true,
  getOwnerId: (req) => req.forgeSession?.id ?? null,
});

app.use(
  "/api/quotas/shared-pool",
  (req, res, next) => {
    if (process.env.NODE_ENV === "production" && !postgres?.pool) {
      return res.status(503).json({ error: "SHARED_QUOTA_STORAGE_UNAVAILABLE" });
    }
    return next();
  },
  authenticateOwner,
  createForgeOwnerSessionGate({ findOwnerById: (id) => ownersRepo.findById(id) }),
  forgeCsrfGuard,
  sharedQuotaRouter
);

// Multi-Language Localization & Sibling Packages (G9, §6.1).
const localizationRouter = createLocalizationRouter({
  getRepository: () => (postgres ? new PostgresLocalizationRepository(postgres) : null),
  verifyCsrf: (req) => req.forgeCsrfVerified === true,
  getOwnerId: (req) => req.forgeSession?.id ?? null,
});

app.use(
  "/api/localization",
  (req, res, next) => {
    if (process.env.NODE_ENV === "production" && !postgres?.pool) {
      return res.status(503).json({ error: "LOCALIZATION_STORAGE_UNAVAILABLE" });
    }
    return next();
  },
  authenticateOwner,
  createForgeOwnerSessionGate({ findOwnerById: (id) => ownersRepo.findById(id) }),
  forgeCsrfGuard,
  localizationRouter
);

// ---------------------------------------------------------------------------
// HERMES five-hour Owner publishing approvals (D5).
//
// The five-hour clock, the decision and the notification outbox are durable
// PostgreSQL state. The interval below only TRIGGERS a cycle; the deadline is
// always re-read from the database inside the finalizing transaction.
//
// Evidence is gathered from real tables only (the canonical artifacts row and
// its ffprobe verification). Every check the platform cannot verify stays
// unverified — HERMES then rejects rather than treating absence as a pass.
async function loadPublishingEvidence({ request }) {
  const checks = {};
  if (!postgres) return checks;
  let rows = [];
  if (postgres.pool) {
    const result = await postgres.pool.query(
      `SELECT sha256, ffprobe_verified
         FROM artifacts
        WHERE sha256 = $1
        ORDER BY created_at DESC
        LIMIT 1`,
      [request.artifactSha256]
    );
    rows = result.rows ?? [];
  } else if (postgres.isDemoStorage === true) {
    const result = await postgres.query(
      "SELECT sha256, ffprobe_verified FROM artifacts WHERE sha256 = $1 LIMIT 1",
      [request.artifactSha256]
    );
    rows = result.rows ?? [];
  }
  const artifact = rows[0];
  if (artifact && artifact.sha256 === request.artifactSha256) {
    checks.artifactIntegrity = {
      passed: true,
      evidence: `artifacts:sha256:${artifact.sha256}`,
    };
    checks.productionQc = artifact.ffprobe_verified === true
      ? { passed: true, evidence: `artifacts:ffprobe_verified:${artifact.sha256}` }
      : { passed: false, reasonCode: "FFPROBE_NOT_VERIFIED" };
  }
  // Checks without a durable source in this repository (rights, disclosures,
  // metadata, platform policy, duplicate protection, owner restrictions) are
  // intentionally absent: absence is a REJECT, never an implicit pass.
  return checks;
}

let publishingApprovals = null;
function getPublishingApprovals() {
  if (publishingApprovals) return publishingApprovals;
  if (!postgres) return null;
  if (process.env.NODE_ENV === "production" && !postgres.pool) return null;
  if (!postgres.pool && postgres.isDemoStorage !== true) return null;

  const isDemo = !postgres.pool && postgres.isDemoStorage === true;
  const repository = isDemo
    ? new DemoPublishingApprovalRepository(postgres)
    : new PostgresPublishingApprovalRepository(postgres.pool);
  const worker = new PublishingApprovalDeadlineWorker({
    repository,
    checksProvider: loadPublishingEvidence,
    notifier: createOwnerInboxNotifier({ repository }),
    instanceId: process.env.STPH_INSTANCE_ID || `approval-${process.pid}`,
  });
  const router = createPublishingApprovalRouter({
    repository,
    worker,
    verifyCsrf: (req) => req.forgeCsrfVerified === true,
    getOwnerId: (req) => req.forgeSession?.id ?? null,
    appendEvidence: (event) => evidenceRepo.append(event),
    allowDemoTimeoutSimulation: isDemo && process.env.NODE_ENV !== "production",
  });
  publishingApprovals = { repository, worker, router };
  return publishingApprovals;
}

async function submitReleaseToApprovalQueue({
  ownerId,
  release,
  channel,
  brain = null,
  artifacts = [],
  studioPackage = null,
}) {
  const runtime = getPublishingApprovals();
  if (!runtime || !ownerId || !release) return null;
  const { repository, worker } = runtime;

  const primaryArtifact =
    artifacts.find((a) => a.stage === "assembly" && /^[a-f0-9]{64}$/.test(String(a.sha256 || ""))) ??
    artifacts.find((a) => a.stage === "packaging" && /^[a-f0-9]{64}$/.test(String(a.sha256 || ""))) ??
    [...artifacts].reverse().find((a) => /^[a-f0-9]{64}$/.test(String(a.sha256 || "")));
  if (!primaryArtifact?.sha256) return null;

  const policy = await repository.getPolicy("pol-default-publishing");
  const hasLivePolicy =
    Boolean(policy) &&
    policy.active === true &&
    policy.permitsLivePublishing === true &&
    (!policy.expiresAt || Date.parse(policy.expiresAt) > Date.now());

  const slotDestinations = Array.isArray(brain?.platformSlots)
    ? brain.platformSlots
        .map((slot) => String(slot?.destination || "").toLowerCase())
        .filter((d) => PUBLISHING_DESTINATIONS.includes(d))
    : [];
  const destinations =
    slotDestinations.length > 0 ? [...new Set(slotDestinations)].slice(0, 6) : [...PUBLISHING_DESTINATIONS];

  const generationMode =
    studioPackage?.generationMode ??
    (typeof artifacts[0]?.generationMode === "string" ? artifacts[0].generationMode : null);

  const created = await repository.createRequest({
    idempotencyKey: `release-${release.id}-${primaryArtifact.sha256.slice(0, 12)}`,
    ownerId,
    directorId: channel?.agentId || release.agentId || "agent-01",
    universeId: release.channelId || null,
    packageId: release.id,
    artifactSha256: primaryArtifact.sha256,
    destinations,
    captionSnapshot: {
      title: release.title ?? null,
      channelName: channel?.displayName ?? null,
      season: release.season ?? null,
      episode: release.episode ?? null,
      generationMode,
    },
    policyVersion: policy ? String(policy.policyVersion) : "0",
    delegatedPolicyId: hasLivePolicy ? policy.policyId : null,
  });

  if (!created.deduplicated || created.request.status === "PENDING_NOTIFICATION") {
    const queued = await repository.queueNotification({
      approvalId: created.request.id,
      kind: NOTIFICATION_KIND.OWNER_APPROVAL_REQUEST,
      dedupeKey: ownerNotificationDedupeKey(created.request.id),
      body: buildOwnerApprovalRequestNotification(created.request),
    });
    await worker.deliver(queued.notification);
  }

  const latest = (await repository.getRequest(created.request.id)) ?? created.request;
  const [notifications, decisions] = await Promise.all([
    repository.listNotifications(latest.id),
    repository.listDecisions(latest.id),
  ]);
  return approvalDto(latest, notifications, decisions);
}

app.use(
  "/api/publishing-approvals",
  (req, res, next) => {
    if (process.env.NODE_ENV === "production" && !postgres?.pool) {
      return res.status(503).json({
        code: "PUBLISHING_APPROVALS_UNAVAILABLE",
        message: "Publishing approvals require durable PostgreSQL persistence.",
      });
    }
    return next();
  },
  authenticateOwner,
  createForgeOwnerSessionGate({ findOwnerById: (id) => ownersRepo.findById(id) }),
  forgeCsrfGuard,
  (req, res, next) => {
    let runtime;
    try {
      runtime = getPublishingApprovals();
    } catch (error) {
      logInternalError("PUBLISHING_APPROVALS_WIRING_FAILED", error);
      return res.status(503).json({ code: "PUBLISHING_APPROVALS_UNAVAILABLE" });
    }
    if (!runtime) {
      return res.status(503).json({
        code: "PUBLISHING_APPROVALS_UNAVAILABLE",
        message: "Publishing approvals require durable PostgreSQL persistence.",
      });
    }
    return runtime.router(req, res, next);
  }
);

// ---------------------------------------------------------------------------
// Durable notifications + autonomous daily FORGE report (sql/044).
//
// Two Owner-only surfaces share one lazy runtime: the notification outbox
// worker (inbox delivery, bounded retries, dead letters) and the daily report
// scheduler (08:00 Asia/Kolkata by default, database-time due decisions).
// Both are mounted behind the same authenticated session, Owner-role gate and
// CSRF guard as every other Owner route, and both fail closed (503) when
// durable PostgreSQL is not configured.
// ---------------------------------------------------------------------------
let notificationRuntime = null;
function getNotificationRuntime() {
  if (notificationRuntime) return notificationRuntime;
  if (!postgres?.pool) return null;
  const instanceBase = process.env.STPH_INSTANCE_ID || `stph-${process.pid}`;
  const repository = new PostgresNotificationRepository(postgres.pool);
  const channels = createChannelRegistry({ repository });
  const worker = new NotificationDeliveryWorker({
    repository,
    channels,
    instanceId: `${instanceBase}-notify`,
  });
  const reportRepository = new PostgresDailyReportRepository(postgres.pool);
  const service = new DailyReportService({ pool: postgres.pool, reportRepository });
  const scheduler = new DailyReportSchedulerWorker({
    reportRepository,
    service,
    notifier: worker,
    instanceId: `${instanceBase}-report`,
  });
  const ownerOptions = {
    verifyCsrf: (req) => req.forgeCsrfVerified === true,
    getOwnerId: (req) => req.forgeSession?.id ?? null,
  };
  notificationRuntime = {
    repository,
    worker,
    channels,
    reportRepository,
    service,
    scheduler,
    notificationRouter: createNotificationRouter({ repository, worker, channels, ...ownerOptions }),
    reportRouter: createForgeReportRouter({ reportRepository, service, scheduler, ...ownerOptions }),
  };
  return notificationRuntime;
}

function notificationUnavailable(res) {
  return res.status(503).json({
    code: "NOTIFICATIONS_UNAVAILABLE",
    message: "Notifications and daily reports require durable PostgreSQL persistence.",
  });
}

app.use(
  "/api/notifications",
  (req, res, next) => {
    if (process.env.NODE_ENV === "production" && !postgres?.pool) return notificationUnavailable(res);
    return next();
  },
  authenticateOwner,
  createForgeOwnerSessionGate({ findOwnerById: (id) => ownersRepo.findById(id) }),
  forgeCsrfGuard,
  (req, res, next) => {
    const runtime = getNotificationRuntime();
    if (!runtime) return notificationUnavailable(res);
    return runtime.notificationRouter(req, res, next);
  }
);

app.use(
  "/api/forge-reports",
  (req, res, next) => {
    if (process.env.NODE_ENV === "production" && !postgres?.pool) return notificationUnavailable(res);
    return next();
  },
  authenticateOwner,
  createForgeOwnerSessionGate({ findOwnerById: (id) => ownersRepo.findById(id) }),
  forgeCsrfGuard,
  (req, res, next) => {
    const runtime = getNotificationRuntime();
    if (!runtime) return notificationUnavailable(res);
    return runtime.reportRouter(req, res, next);
  }
);

// ---------------------------------------------------------------------------
// Director Fleet management (Day 5, sql/045).
//
// HERMES coordinates independently owned Director universes over durable
// PostgreSQL records. Mounted behind the same Owner session, Owner-role gate and
// CSRF guard as every other Owner route; fails closed (503) without a pool.
// Fleet health escalations reuse the Day 4 notification outbox when it is
// available, and are persisted durably even when it is not.
// ---------------------------------------------------------------------------
let fleetRuntime = null;
let directorWorkerRuntime = null;
function getFleetRuntime() {
  if (fleetRuntime) return fleetRuntime;
  if (!postgres?.pool) return null;
  const repository = new PostgresDirectorFleetRepository(postgres.pool);
  const workerRepository = new PostgresDirectorWorkerRepository(postgres.pool, { fleet: repository });
  const contentPackageReads = new PostgresContentPackageReadRepository(postgres.pool);
  const manager = new HermesFleetManager({ repository });
  let notifier = null;
  try {
    notifier = getNotificationRuntime()?.worker ?? null;
  } catch {
    // Delivery is optional; the escalation itself is always persisted.
    notifier = null;
  }
  const healthService = new FleetHealthService({ repository, notifier });
  const brainRepository = new PostgresDirectorBrainRepository(postgres);
  fleetRuntime = {
    repository,
    workerRepository,
    contentPackageReads,
    brainRepository,
    manager,
    healthService,
    router: null,
  };
  fleetRuntime.router = createFleetRouter({
    repository,
    manager,
    healthService,
    workerRepository,
    contentPackageReads,
    brainRepository,
    workerRuntimeProvider: () => directorWorkerRuntime,
    verifyCsrf: (req) => req.forgeCsrfVerified === true,
    getOwnerId: (req) => req.forgeSession?.id ?? null,
  });
  return fleetRuntime;
}

/**
 * Start the real Director worker runtime. Awaiting registration means a failed
 * registration is reported to the caller instead of being hidden by a timer.
 */
export async function startDirectorWorkerRuntime({
  workerKey = process.env.STPH_WORKER_KEY || `stph-director-worker-${process.pid}`,
  stageTypes = (process.env.STPH_WORKER_STAGES || "RESEARCH,SCRIPT,CHARACTERS").split(",").map((value) => value.trim()).filter(Boolean),
  capabilities = (process.env.STPH_WORKER_CAPABILITIES || "document.structure,metadata.validation").split(",").map((value) => value.trim()).filter(Boolean),
  directorScope = (process.env.STPH_WORKER_DIRECTORS || "").split(",").map((value) => value.trim()).filter(Boolean),
  concurrency = Number(process.env.STPH_WORKER_CONCURRENCY) || 1,
} = {}) {
  const runtime = getFleetRuntime();
  if (!runtime) return { started: false, reason: "STORAGE_NOT_CONFIGURED" };
  if (directorWorkerRuntime) {
    return { started: false, reason: "ALREADY_RUNNING", workerKey: directorWorkerRuntime.workerKey };
  }
  const environment = process.env.NODE_ENV === "test" ? "TEST" : "PRODUCTION";
  const registry = createStageHandlerRegistry({
    artifactsRoot: process.env.STPH_WORKER_ARTIFACTS_ROOT || null,
    environment,
    ffprobeAvailable: process.env.STPH_WORKER_FFPROBE === "0" ? false : null,
  });
  directorWorkerRuntime = createDirectorWorkerRuntime({
    repository: runtime.workerRepository,
    fleet: runtime.repository,
    registry,
    workerKey,
    instanceId: process.env.STPH_INSTANCE_ID || `runtime-${process.pid}`,
    stageTypes,
    capabilities,
    directorScope,
    concurrency,
    leaseSeconds: Number(process.env.STPH_WORKER_LEASE_SECONDS) || 60,
    heartbeatSeconds: Number(process.env.STPH_WORKER_HEARTBEAT_SECONDS) || 20,
    pollIntervalMs: Number(process.env.STPH_WORKER_POLL_MS) || 1000,
    artifactsRoot: process.env.STPH_WORKER_ARTIFACTS_ROOT || null,
    environment,
    testFixture: false,
  });
  // Registration is awaited (a failure must surface at boot); the loop itself is
  // a long-lived process, so it is not awaited here.
  await directorWorkerRuntime.register();
  void directorWorkerRuntime.start().catch((error) => {
    logInternalError("DIRECTOR_WORKER_LOOP_FAILED", error);
  });
  return { started: true, workerKey, stageTypes, concurrency, environment };
}

export function getDirectorWorkerRuntimeStatus() {
  return directorWorkerRuntime ? directorWorkerRuntime.status() : null;
}

function fleetUnavailable(res) {
  return res.status(503).json({
    code: "DIRECTOR_FLEET_UNAVAILABLE",
    message: "Director fleet management requires durable PostgreSQL persistence.",
  });
}

function isBrainTemplateSubpath(reqPath) {
  return (
    reqPath === "/brain-template" ||
    reqPath === "/worker-modes" ||
    reqPath === "/destination-slots/summary" ||
    /^\/directors\/[^/]+\/brain$/.test(reqPath)
  );
}

let brainFallbackRouter = null;
function getBrainFallbackRouter() {
  if (brainFallbackRouter) return brainFallbackRouter;
  if (!postgres) return null;
  const brainRepo = new PostgresDirectorBrainRepository(postgres);
  const sub = express.Router();
  sub.use(express.json({ limit: "64kb" }));

  sub.get("/brain-template", (_req, res) => res.status(200).json(brainRepo.getBrainTemplateSpec()));
  sub.get("/worker-modes", (_req, res) =>
    res.status(200).json({
      executionModel: "shared_worker_modes",
      liveRuntimeProcesses: 1,
      maxDirectors: CANONICAL_50_DIRECTOR_IDS.length,
      modesCount: SPECIALIST_WORKER_MODES.length,
      theoreticalRoleCombinations: CANONICAL_50_DIRECTOR_IDS.length * SPECIALIST_WORKER_MODES.length,
      referencePilotDirectorId: REFERENCE_PILOT_DIRECTOR_ID,
      modes: SPECIALIST_WORKER_MODES,
      ownership: GOVERNANCE_ROLES,
    })
  );
  sub.get("/destination-slots/summary", async (req, res) => {
    try {
      return res.status(200).json(await brainRepo.summarizeDestinationSlots(req.forgeSession?.id));
    } catch (error) {
      const status = Number(error?.status ?? error?.httpStatus) || 500;
      return res.status(status).json({ code: error?.code ?? "DESTINATION_SLOTS_FAILED", message: error?.message ?? "Failed" });
    }
  });
  sub.get("/directors/:directorId/brain", async (req, res) => {
    try {
      return res.status(200).json(await brainRepo.getDirectorBrain(req.forgeSession?.id, req.params.directorId));
    } catch (error) {
      const status = Number(error?.status ?? error?.httpStatus) || 500;
      return res.status(status).json({ code: error?.code ?? "DIRECTOR_BRAIN_FAILED", message: error?.message ?? "Failed" });
    }
  });
  sub.put("/directors/:directorId/brain", async (req, res) => {
    if (req.forgeCsrfVerified !== true) {
      return res.status(403).json({ code: "CSRF_REJECTED", message: "A valid CSRF token is required for mutations." });
    }
    try {
      return res.status(200).json(
        await brainRepo.upsertDirectorBrain(req.forgeSession?.id, req.params.directorId, req.body ?? {})
      );
    } catch (error) {
      const status = Number(error?.status ?? error?.httpStatus) || 500;
      return res.status(status).json({ code: error?.code ?? "DIRECTOR_BRAIN_SAVE_FAILED", message: error?.message ?? "Failed" });
    }
  });

  brainFallbackRouter = sub;
  return brainFallbackRouter;
}

app.use(
  "/api/fleet",
  (req, res, next) => {
    if (process.env.NODE_ENV === "production" && !postgres?.pool) return fleetUnavailable(res);
    return next();
  },
  authenticateOwner,
  createForgeOwnerSessionGate({ findOwnerById: (id) => ownersRepo.findById(id) }),
  forgeCsrfGuard,
  (req, res, next) => {
    let runtime;
    try {
      runtime = getFleetRuntime();
    } catch (error) {
      logInternalError("DIRECTOR_FLEET_WIRING_FAILED", error);
      return fleetUnavailable(res);
    }
    if (!runtime) {
      if (postgres && isBrainTemplateSubpath(req.path)) {
        const brainRouter = getBrainFallbackRouter();
        if (brainRouter) return brainRouter(req, res, next);
      }
      return fleetUnavailable(res);
    }
    return runtime.router(req, res, next);
  }
);

// Director Communication Studio (Owner -> Director AI via server-side Gemini).
// Mounted behind the SAME Owner session and CSRF controls as every other Owner
// route, plus a dedicated limiter: an unauthenticated caller must never read a
// Director conversation or spend the Owner's provider quota. The router itself
// resolves every :agentId against the agents repository and fails closed (404)
// for unknown Directors; charter/channel context is loaded server-side.
let directorCommRouter = null;
function getDirectorCommRouter() {
  if (directorCommRouter) return directorCommRouter;
  if (!postgres) throw new Error("STORAGE_NOT_CONFIGURED");
  // Durable custody in postgres mode. The demo adapter is explicitly
  // NON-DURABLE and process-local, and is never used as a silent local file.
  const repository =
    storageMode === "postgres" ? new PostgresConversationRepository(postgres) : null;
  directorCommRouter = createDirectorCommunicationRouter({
    service: new DirectorCommunicationService({ repository }),
    resolveDirector: (agentId) => agentsRepo.get(agentId),
    loadDirectorContext: async (ownerId, agentId) => {
      const agent = await agentsRepo.get(agentId);
      let channel = null;
      let memoryEntries = [];
      try {
        if (postgres) {
          const channels = await getProductionRepository().listChannels(ownerId);
          channel = channels.find((c) => c.agentId === agentId) ?? null;
          memoryEntries = await getDirectorWorkspaceRepository().listMemory(ownerId, agentId);
        }
      } catch {
        // Degrade safely to catalog-only context without leaking errors
      }
      const memoryByCategory = Object.fromEntries(
        memoryEntries.map((m) => [m.category, m.content])
      );
      const charter =
        channel || memoryEntries.length > 0
          ? {
              universeName: channel?.displayName ?? null,
              tagline: channel?.tagline ?? null,
              language: channel?.language ?? null,
              universeBible: memoryByCategory.universe_bible ?? null,
              storyRules: memoryByCategory.story_rules ?? null,
              visualIdentity: memoryByCategory.visual_identity ?? null,
              voiceIdentity: memoryByCategory.voice_identity ?? null,
              audienceInsights: memoryByCategory.audience_insights ?? null,
            }
          : null;
      return {
        channelName: channel?.displayName ?? agent?.name ?? null,
        charter,
      };
    },
    csrf: requireCsrf,
    onOutcome: (event) => {
      // Structured outcome record: no message bodies, no provider payload, no
      // credentials. Correlation id links the HTTP request to the provider call.
      console.log(JSON.stringify({ level: "info", code: "DIRECTOR_COMM_OUTCOME", ...event }));
    },
  });
  return directorCommRouter;
}

app.use(
  "/api/director-comm",
  authenticateOwner,
  directorCommLimiter,
  (req, res, next) => {
    let handler;
    try {
      handler = getDirectorCommRouter();
    } catch (error) {
      logInternalError("DIRECTOR_COMM_UNAVAILABLE", error);
      return res.status(503).json({ error: "STORAGE_NOT_CONFIGURED" });
    }
    return handler(req, res, next);
  }
);

// ---------------------------------------------------------------------------
// Static dashboard + SPA fallback
// ---------------------------------------------------------------------------
const dashboardRouter = express.Router();
dashboardRouter.use(express.static(dashboardDir, { index: "index.html", maxAge: "1h", setHeaders: (res, filePath) => { if (filePath.endsWith(".html")) res.setHeader("Cache-Control", "no-cache"); } }));
dashboardRouter.get(/^\/(?!api\/).*/, (req, res) => {
  res.sendFile(path.join(dashboardDir, "index.html"));
});
app.use(dashboardRouter);

// 404 for unknown API routes (never leak route inventory publicly)
app.use((req, res) => {
  res.status(404).json({ error: "NOT_FOUND" });
});

// Error handling middleware: no stack traces or secrets
app.use((err, req, res, next) => {
  if (err?.type === "entity.parse.failed" || err?.type === "entity.too.large") {
    return res.status(err.status === 413 ? 413 : 400).json({ error: "REQUEST_BODY_INVALID" });
  }
  logInternalError("UNHANDLED_API_ERROR", err);
  res.status(500).json({ error: "INTERNAL_SERVER_ERROR" });
});

/** Graceful shutdown helper for tests and the entrypoint. */
export async function closeRuntime() {
  try {
    if (notificationRuntime) {
      notificationRuntime.worker.stop();
      notificationRuntime.scheduler.stop();
    }
  } catch {
    // already stopped
  }
  try {
    if (directorWorkerRuntime) {
      await directorWorkerRuntime.stop({ reason: "Server shutdown" });
      directorWorkerRuntime = null;
    }
  } catch {
    // already stopped
  }
  try {
    if (scheduleTrigger) scheduleTrigger.stop();
  } catch {
    // already stopped
  }
  try {
    if (productionWorker) productionWorker.stop();
  } catch {
    // already stopped
  }
  try {
    if (postgres && typeof postgres.closePool === "function") {
      await postgres.closePool();
    }
  } catch {
    // already closed
  }
}

export default app;
