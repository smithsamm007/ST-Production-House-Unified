/**
 * ST Production House — Independent Cloud Scheduler Plane Entrypoint (G12).
 * (Blueprint §8.1–§8.2, §19.7 Plane 1b / Plane 5 Scheduling)
 *
 * Runs as its own persistent service independent of the web control-plane HTTP
 * process and independent of the Owner's device/browser lifetime:
 *   - Background Director episode schedule tick (`runAllDirectorScheduleTicks`)
 *   - Publishing 5-hour HERMES deadline gate (`PublishingApprovalDeadlineWorker`)
 *   - Autonomous daily report scheduler (`DailyReportSchedulerWorker`)
 *   - Outbox notification delivery worker (`NotificationDeliveryWorker`)
 */

import { pathToFileURL } from "node:url";

import { assertValidRuntimeEnv } from "./envContract.js";
import { createPostgresAdapter } from "../db/index.js";
import { configureRepositoryAdapter, AuditRepository } from "../catalog/repositories.js";
import { ProductionRepository } from "../catalog/productionRepository.js";
import {
  createBackgroundSchedulerTrigger,
  parseSchedulerIntervalMinutes,
  runAllDirectorScheduleTicks,
} from "../scheduling/backgroundSchedulerTrigger.js";
import { PostgresPublishingApprovalRepository } from "../publishing/publishingApprovalRepository.js";
import {
  PublishingApprovalDeadlineWorker,
  createOwnerInboxNotifier,
} from "../publishing/publishingApprovalDeadlineWorker.js";
import { PostgresNotificationRepository } from "../notifications/notificationRepository.js";
import { createChannelRegistry } from "../notifications/notificationChannels.js";
import { NotificationDeliveryWorker } from "../notifications/notificationDeliveryWorker.js";
import { PostgresDailyReportRepository } from "../reporting/dailyReportRepository.js";
import { DailyReportService } from "../reporting/dailyReportService.js";
import { DailyReportSchedulerWorker } from "../reporting/dailyReportScheduler.js";

export async function runSchedulerCycle({
  db,
  productionRepository,
  recordAuditEvent = null,
  approvalWorker = null,
  notificationWorker = null,
  reportScheduler = null,
  now = () => new Date(),
  logger = console,
} = {}) {
  if (!db || typeof db.query !== "function") {
    const err = new Error("SCHEDULER_DATABASE_REQUIRED");
    err.code = "SCHEDULER_DATABASE_REQUIRED";
    throw err;
  }

  const scheduleTick = await runAllDirectorScheduleTicks({
    db,
    productionRepository,
    listJobStatuses: async (ownerId, agentId) => {
      const result = await db.query(
        "SELECT status FROM jobs WHERE owner_id = $1 AND agent_id = $2 LIMIT 100;",
        [ownerId, agentId]
      );
      return result.rows.map((row) => row.status);
    },
    recordAuditEvent,
    now,
  });

  const approvals = approvalWorker ? await approvalWorker.runOnce() : null;
  const reports = reportScheduler ? await reportScheduler.runOnce() : null;
  const notifications = notificationWorker ? await notificationWorker.runOnce() : null;

  const summary = Object.freeze({
    code: "CLOUD_SCHEDULER_CYCLE_COMPLETE",
    checkedAt: new Date().toISOString(),
    scheduleTotals: scheduleTick.totals,
    approvalsClaimed: approvals?.claimed ?? 0,
    reportsGenerated: reports?.generated ?? 0,
    notificationsProcessed: notifications?.attempted ?? 0,
  });
  logger?.log?.(JSON.stringify(summary));
  return summary;
}

export async function bootSchedulerPlane({ env = process.env, logger = console } = {}) {
  const envReport = assertValidRuntimeEnv({ role: "scheduler", env });
  const postgres = createPostgresAdapter();
  await postgres.query("SELECT 1");
  configureRepositoryAdapter(postgres);

  const instanceBase = env.STPH_INSTANCE_ID || `scheduler-${process.pid}`;
  const auditRepo = new AuditRepository();
  const productionRepository = new ProductionRepository(postgres);
  const approvalRepository = new PostgresPublishingApprovalRepository(postgres.pool);
  const approvalWorker = new PublishingApprovalDeadlineWorker({
    repository: approvalRepository,
    notifier: createOwnerInboxNotifier({ repository: approvalRepository }),
    instanceId: `${instanceBase}-approval`,
  });
  const notificationRepository = new PostgresNotificationRepository(postgres.pool);
  const channels = createChannelRegistry({ repository: notificationRepository });
  const notificationWorker = new NotificationDeliveryWorker({
    repository: notificationRepository,
    channels,
    instanceId: `${instanceBase}-notify`,
  });
  const reportRepository = new PostgresDailyReportRepository(postgres.pool);
  const reportService = new DailyReportService({ pool: postgres.pool, reportRepository });
  const reportScheduler = new DailyReportSchedulerWorker({
    reportRepository,
    service: reportService,
    notifier: notificationWorker,
    instanceId: `${instanceBase}-report`,
  });

  const intervalMinutes = parseSchedulerIntervalMinutes(env.STPH_SCHEDULER_TICK_MINUTES);
  const scheduleTrigger = createBackgroundSchedulerTrigger({
    intervalMinutes,
    runOnStart: true,
    tick: () =>
      runAllDirectorScheduleTicks({
        db: postgres,
        productionRepository,
        listJobStatuses: async (ownerId, agentId) => {
          const result = await postgres.query(
            "SELECT status FROM jobs WHERE owner_id = $1 AND agent_id = $2 LIMIT 100;",
            [ownerId, agentId]
          );
          return result.rows.map((row) => row.status);
        },
        recordAuditEvent: (ownerId, eventType, payload) =>
          auditRepo.recordEvent(ownerId, eventType, payload),
        now: () => new Date(),
      }),
  });

  scheduleTrigger.start();
  approvalWorker.start({ intervalMs: Number(env.STPH_APPROVAL_WORKER_INTERVAL_MS) || 30_000 });
  notificationWorker.start({ intervalMs: Number(env.STPH_NOTIFICATION_WORKER_INTERVAL_MS) || 15_000 });
  reportScheduler.start({ intervalMs: Number(env.STPH_REPORT_SCHEDULER_INTERVAL_MS) || 60_000 });

  logger.log(
    JSON.stringify({
      level: "info",
      code: "CLOUD_SCHEDULER_STARTED",
      instanceId: instanceBase,
      intervalMinutes,
      environment: envReport.environment,
    })
  );

  let closed = false;
  return {
    envReport,
    stop: async (reason = "Shutdown") => {
      if (closed) return;
      closed = true;
      scheduleTrigger.stop();
      approvalWorker.stop();
      notificationWorker.stop();
      reportScheduler.stop();
      await postgres.closePool();
      logger.log(JSON.stringify({ level: "info", code: "CLOUD_SCHEDULER_STOPPED", reason }));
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

  bootSchedulerPlane()
    .then((started) => {
      runtime = started;
      keepalive = setInterval(() => {}, 60_000);
    })
    .catch((err) => {
      console.error(
        JSON.stringify({
          level: "error",
          code: err?.code || "CLOUD_SCHEDULER_BOOT_FAILED",
          errorName: err?.name || "Error",
        })
      );
      process.exit(1);
    });
}
