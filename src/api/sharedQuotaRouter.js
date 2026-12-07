/**
 * ST Production House — Shared Platform Quota Pool Router (G4).
 *
 * Mounted behind authenticateOwner + Owner session gate + CSRF:
 *   GET  /
 *   PUT  /pools
 *   POST /reserve
 *   POST /reservations/:id/commit
 *   POST /reservations/:id/release
 */

import express, { Router } from "express";
import { QUOTA_PLATFORMS, isValidQuotaDirectorId } from "../quotas/sharedQuotaPool.js";
import { normalizePublishingDestination } from "../publishing/destinationCatalog.js";

const PLATFORM_SET = new Set(QUOTA_PLATFORMS);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function handleQuotaError(res, err, logEvent) {
  const code = err?.code;
  if (typeof code === "string" && code.startsWith("QUOTA_")) {
    const status = Number.isInteger(err.httpStatus) ? err.httpStatus : 400;
    return res.status(status).json({ error: code });
  }
  console.error(JSON.stringify({ event: logEvent, error: err?.code ?? err?.message ?? "UNKNOWN" }));
  return res.status(500).json({ error: "INTERNAL_SERVER_ERROR" });
}

export function createSharedQuotaRouter({
  repository = null,
  getRepository = null,
  verifyCsrf = async (req) => Boolean(req.headers["x-csrf-token"]),
  getOwnerId = (req) => req.owner?.id ?? req.ownerId ?? req.forgeSession?.id ?? null,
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
    req.quotaOwnerId = ownerId;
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
      return res.status(503).json({ error: "SHARED_QUOTA_STORAGE_UNAVAILABLE" });
    }
    req.quotaRepo = repo;
    return next();
  });

  router.get("/", async (req, res) => {
    try {
      const rawPlatform =
        typeof req.query.platform === "string" && req.query.platform !== ""
          ? req.query.platform.trim().toLowerCase()
          : null;
      const platform = rawPlatform ? normalizePublishingDestination(rawPlatform) ?? rawPlatform : null;
      const directorId =
        typeof req.query.directorId === "string" && req.query.directorId !== ""
          ? req.query.directorId.trim()
          : null;
      if (platform !== null && !PLATFORM_SET.has(platform)) {
        return res.status(400).json({ error: "QUOTA_PLATFORM_INVALID" });
      }
      if (directorId !== null && !isValidQuotaDirectorId(directorId)) {
        return res.status(400).json({ error: "QUOTA_DIRECTOR_ID_INVALID" });
      }
      const data = await req.quotaRepo.listPoolsAndReservations(req.quotaOwnerId, {
        platform,
        directorId,
      });
      return res.status(200).json(data);
    } catch (err) {
      return handleQuotaError(res, err, "SHARED_QUOTA_LIST_FAILED");
    }
  });

  router.put("/pools", async (req, res) => {
    try {
      const result = await req.quotaRepo.upsertPool(req.quotaOwnerId, req.body);
      return res.status(result.created ? 201 : 200).json(result);
    } catch (err) {
      return handleQuotaError(res, err, "SHARED_QUOTA_POOL_SAVE_FAILED");
    }
  });

  router.post("/reserve", async (req, res) => {
    try {
      const result = await req.quotaRepo.reserveUnits(req.quotaOwnerId, req.body);
      if (!result.allowed) {
        return res.status(429).json(result);
      }
      return res.status(result.deduplicated ? 200 : 201).json(result);
    } catch (err) {
      return handleQuotaError(res, err, "SHARED_QUOTA_RESERVE_FAILED");
    }
  });

  router.post("/reservations/:id/commit", async (req, res) => {
    try {
      if (!UUID_RE.test(req.params.id)) {
        return res.status(400).json({ error: "QUOTA_RESERVATION_ID_INVALID" });
      }
      const result = await req.quotaRepo.commitReservation(req.quotaOwnerId, req.params.id);
      return res.status(200).json(result);
    } catch (err) {
      return handleQuotaError(res, err, "SHARED_QUOTA_COMMIT_FAILED");
    }
  });

  router.post("/reservations/:id/release", async (req, res) => {
    try {
      if (!UUID_RE.test(req.params.id)) {
        return res.status(400).json({ error: "QUOTA_RESERVATION_ID_INVALID" });
      }
      const result = await req.quotaRepo.releaseReservation(req.quotaOwnerId, req.params.id);
      return res.status(200).json(result);
    } catch (err) {
      return handleQuotaError(res, err, "SHARED_QUOTA_RELEASE_FAILED");
    }
  });

  return router;
}
