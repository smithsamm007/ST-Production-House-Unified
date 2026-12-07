/**
 * ST Production House — Owner Console Evidence-Ledger Analytics Router
 *
 * Mounted at /api/dashboard behind authenticateOwner in src/catalog/server.js.
 * Serves the four evidence-ledger-derived charts + Director × Platform matrix
 * from durable database & ledger records using strict Rule 15/17 allowlists.
 */

import { Router } from "express";
import { loadEvidenceDashboardAnalytics } from "../analytics/evidenceDashboardAnalytics.js";
import { evaluateAcceptanceAndCapacity } from "../analytics/acceptanceEvaluator.js";

async function safeRows(adapter, sql, params = []) {
  try {
    const res = await adapter.query(sql, params);
    return Array.isArray(res?.rows) ? res.rows : [];
  } catch {
    return [];
  }
}

export function createDashboardAnalyticsRouter({
  db,
  evidenceRepo = null,
  agentsRepo = null,
  productionRepo = null,
  getStorageInfo = () => ({ storageMode: "unknown", isDemoStorage: true }),
}) {
  const resolveDb = typeof db === "function" ? db : () => db;
  const resolveProductionRepo = typeof productionRepo === "function" ? productionRepo : () => productionRepo;

  const router = Router();

  router.get("/ledger-charts", async (req, res) => {
    try {
      const adapter = resolveDb();
      if (!adapter || typeof adapter.query !== "function") {
        return res.status(503).json({ error: "STORAGE_NOT_CONFIGURED" });
      }
      const analytics = await loadEvidenceDashboardAnalytics({
        db: adapter,
        ownerId: req.ownerId,
        evidenceRepo,
        agentsRepo,
        productionRepo: resolveProductionRepo(),
      });
      res.setHeader("Cache-Control", "no-store");
      return res.status(200).json(analytics);
    } catch (err) {
      if (err?.code === "STORAGE_NOT_CONFIGURED") {
        return res.status(503).json({ error: "STORAGE_NOT_CONFIGURED" });
      }
      console.error(JSON.stringify({ event: "DASHBOARD_LEDGER_CHARTS_FAILED", error: err?.code ?? err?.message ?? "UNKNOWN" }));
      return res.status(500).json({ error: "INTERNAL_SERVER_ERROR" });
    }
  });

  router.get("/acceptance", async (req, res) => {
    try {
      const adapter = resolveDb();
      if (!adapter || typeof adapter.query !== "function") {
        return res.status(503).json({ error: "STORAGE_NOT_CONFIGURED" });
      }
      const ownerId = req.ownerId;
      const { storageMode, isDemoStorage } = getStorageInfo() ?? {
        storageMode: adapter.isDemoStorage ? "demo" : "postgres",
        isDemoStorage: Boolean(adapter.isDemoStorage),
      };

      const [
        agents,
        watchdogHeartbeats,
        telemetryRows,
        artifacts,
        approvalRequests,
        publishingReceipts,
        sharedPools,
        worldBibles,
        characterReferences,
        eccRequests,
        commercialPrograms,
        localizationPackages,
      ] = await Promise.all([
        agentsRepo ? agentsRepo.list().catch(() => []) : safeRows(adapter, "SELECT id FROM agents;"),
        safeRows(adapter, "SELECT id, checked_at FROM cloud_watchdog_heartbeats ORDER BY checked_at DESC LIMIT 500;"),
        safeRows(adapter, "SELECT id, director_id, completed_video_seconds FROM production_cost_telemetry WHERE owner_id = $1;", [ownerId]),
        safeRows(adapter, "SELECT id, ffprobe_verified FROM artifacts LIMIT 500;"),
        safeRows(adapter, "SELECT id, status FROM forge_publishing_approvals WHERE owner_id = $1;", [ownerId]),
        safeRows(adapter, "SELECT id, publishing_request_id FROM publishing_receipts LIMIT 500;"),
        safeRows(adapter, "SELECT * FROM shared_platform_quota_pools WHERE owner_id = $1;", [ownerId]),
        safeRows(adapter, "SELECT id FROM director_world_continuity WHERE owner_id = $1;", [ownerId]),
        safeRows(adapter, "SELECT id FROM director_character_references WHERE owner_id = $1;", [ownerId]),
        safeRows(adapter, "SELECT id, status FROM ecc_engineering_requests WHERE owner_id = $1;", [ownerId]),
        safeRows(adapter, "SELECT id, status FROM commercial_programs WHERE owner_id = $1;", [ownerId]),
        safeRows(adapter, "SELECT id FROM localization_packages WHERE owner_id = $1;", [ownerId]),
      ]);

      const evaluation = evaluateAcceptanceAndCapacity({
        storageMode,
        isDemoStorage,
        agentsCount: agents.length,
        watchdogHeartbeats,
        telemetryRows,
        artifacts,
        approvalRequests,
        publishingReceipts,
        sharedPools,
        worldBibles,
        characterReferences,
        eccRequests,
        commercialPrograms,
        localizationPackages,
      });

      res.setHeader("Cache-Control", "no-store");
      return res.status(200).json({ evaluation });
    } catch (err) {
      console.error(JSON.stringify({ event: "DASHBOARD_ACCEPTANCE_FAILED", error: err?.code ?? err?.message ?? "UNKNOWN" }));
      return res.status(500).json({ error: "INTERNAL_SERVER_ERROR" });
    }
  });

  return router;
}
