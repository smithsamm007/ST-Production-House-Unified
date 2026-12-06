/**
 * ST Production House — Owner Console Evidence-Ledger Analytics Router
 *
 * Mounted at /api/dashboard behind authenticateOwner in src/catalog/server.js.
 * Serves the four evidence-ledger-derived charts + Director × Platform matrix
 * from durable database & ledger records using strict Rule 15/17 allowlists.
 */

import { Router } from "express";
import { loadEvidenceDashboardAnalytics } from "../analytics/evidenceDashboardAnalytics.js";

export function createDashboardAnalyticsRouter({
  db,
  evidenceRepo = null,
  agentsRepo = null,
  productionRepo = null,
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

  return router;
}
