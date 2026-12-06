/**
 * ST Production House — Production Render, Compute, Storage, Quota & Cost Telemetry Router
 * (Blueprint §19.3 Measurement Duty, §19.8 M11, Gap G10).
 *
 * Routes (mounted behind authenticateOwner + Owner session gate + CSRF):
 *   GET  /         List per-Director telemetry records
 *   POST /         Record idempotent measured production telemetry
 *   GET  /summary  Aggregated measured resource & cost-per-completed-minute report
 */

import express, { Router } from "express";
import { isValidTelemetryDirectorId } from "../production/productionCostTelemetry.js";

function logRouterError(event, err) {
  console.error(JSON.stringify({ event, error: err?.code ?? err?.message ?? "UNKNOWN" }));
}

function handleTelemetryError(res, err, logEvent) {
  const code = err?.code;
  if (typeof code === "string" && code.startsWith("TELEMETRY_")) {
    const status = Number.isInteger(err.httpStatus) ? err.httpStatus : 400;
    return res.status(status).json({ error: code });
  }
  logRouterError(logEvent, err);
  return res.status(500).json({ error: "INTERNAL_SERVER_ERROR" });
}

export function createTelemetryRouter({
  repository = null,
  getRepository = null,
  verifyCsrf = async (req) => Boolean(req.headers["x-csrf-token"]),
  getOwnerId = (req) => req.owner?.id ?? req.ownerId ?? req.forgeSession?.id ?? null,
  recordAuditEvent = null,
} = {}) {
  const resolveRepo = () => (typeof getRepository === "function" ? getRepository() : repository);

  const router = Router();
  router.use(express.json({ limit: "64kb" }));

  router.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Cache-Control", "no-store");
    next();
  });

  router.use((req, res, next) => {
    const ownerId = getOwnerId(req);
    if (!ownerId || typeof ownerId !== "string") {
      return res.status(401).json({ error: "UNAUTHORIZED" });
    }
    req.telemetryOwnerId = ownerId;
    return next();
  });

  router.use(async (req, res, next) => {
    if (req.method !== "GET" && req.method !== "HEAD") {
      let csrfOk = false;
      try {
        csrfOk = (await verifyCsrf(req)) === true;
      } catch {
        csrfOk = false;
      }
      if (!csrfOk) {
        return res.status(403).json({ error: "CSRF_TOKEN_INVALID" });
      }
    }
    return next();
  });

  router.use((req, res, next) => {
    const repo = resolveRepo();
    if (!repo) {
      return res.status(503).json({ error: "TELEMETRY_STORAGE_UNAVAILABLE" });
    }
    req.telemetryRepo = repo;
    return next();
  });

  router.get("/", async (req, res) => {
    try {
      const directorId =
        typeof req.query.directorId === "string" && req.query.directorId !== ""
          ? req.query.directorId
          : null;
      const productionRunId =
        typeof req.query.productionRunId === "string" && req.query.productionRunId !== ""
          ? req.query.productionRunId
          : null;

      if (directorId !== null && !isValidTelemetryDirectorId(directorId)) {
        return res.status(400).json({ error: "TELEMETRY_DIRECTOR_ID_INVALID" });
      }

      const rawLimit = Number(req.query.limit);
      const limit = Number.isSafeInteger(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 200) : 50;
      const records = await req.telemetryRepo.listTelemetry(req.telemetryOwnerId, {
        directorId,
        productionRunId,
        limit,
      });
      return res.status(200).json({ records });
    } catch (err) {
      return handleTelemetryError(res, err, "TELEMETRY_LIST_FAILED");
    }
  });

  router.post("/", async (req, res) => {
    try {
      const result = await req.telemetryRepo.recordTelemetry(req.telemetryOwnerId, req.body);
      if (!result.deduplicated && typeof recordAuditEvent === "function") {
        await recordAuditEvent({
          ownerId: req.telemetryOwnerId,
          actor: req.telemetryOwnerId,
          action: "PRODUCTION_TELEMETRY_RECORDED",
          targetId: result.record.id ?? result.record.productionRunId,
          outcome: "recorded",
          metadata: {
            directorId: result.record.directorId,
            costBasis: result.record.costBasis,
            costPerCompletedMinuteStatus: result.record.costPerCompletedMinuteStatus,
          },
        }).catch(() => {});
      }
      return res.status(result.deduplicated ? 200 : 201).json(result);
    } catch (err) {
      return handleTelemetryError(res, err, "TELEMETRY_RECORD_FAILED");
    }
  });

  router.get("/summary", async (req, res) => {
    try {
      const directorId =
        typeof req.query.directorId === "string" && req.query.directorId !== ""
          ? req.query.directorId
          : null;
      if (directorId !== null && !isValidTelemetryDirectorId(directorId)) {
        return res.status(400).json({ error: "TELEMETRY_DIRECTOR_ID_INVALID" });
      }
      const summary = await req.telemetryRepo.summarizeTelemetry(req.telemetryOwnerId, { directorId });
      return res.status(200).json(summary);
    } catch (err) {
      return handleTelemetryError(res, err, "TELEMETRY_SUMMARY_FAILED");
    }
  });

  return router;
}
