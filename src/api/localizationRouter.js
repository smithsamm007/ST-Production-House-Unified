/**
 * ST Production House — Multi-Language Localization & Sibling Package Router (G9).
 *
 * Mounted behind authenticateOwner + Owner session gate + CSRF:
 *   GET  /
 *   POST /packages
 */

import express, { Router } from "express";
import { isValidLocalizationDirectorId } from "../localization/localizationPlanner.js";

function handleLocalizationError(res, err, logEvent) {
  const code = err?.code;
  if (typeof code === "string" && code.startsWith("LOCALIZATION_")) {
    const status = Number.isInteger(err.httpStatus) ? err.httpStatus : 400;
    return res.status(status).json({ error: code });
  }
  console.error(JSON.stringify({ event: logEvent, error: err?.code ?? err?.message ?? "UNKNOWN" }));
  return res.status(500).json({ error: "INTERNAL_SERVER_ERROR" });
}

export function createLocalizationRouter({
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
    req.locOwnerId = ownerId;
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
      return res.status(503).json({ error: "LOCALIZATION_STORAGE_UNAVAILABLE" });
    }
    req.locRepo = repo;
    return next();
  });

  router.get("/", async (req, res) => {
    try {
      const directorId =
        typeof req.query.directorId === "string" && req.query.directorId !== ""
          ? req.query.directorId.trim()
          : null;
      const sourceReleaseId =
        typeof req.query.sourceReleaseId === "string" && req.query.sourceReleaseId !== ""
          ? req.query.sourceReleaseId.trim()
          : null;
      if (directorId !== null && !isValidLocalizationDirectorId(directorId)) {
        return res.status(400).json({ error: "LOCALIZATION_DIRECTOR_ID_INVALID" });
      }
      const packages = await req.locRepo.listPackages(req.locOwnerId, {
        directorId,
        sourceReleaseId,
      });
      return res.status(200).json({ count: packages.length, packages });
    } catch (err) {
      return handleLocalizationError(res, err, "LOCALIZATION_LIST_FAILED");
    }
  });

  router.post("/packages", async (req, res) => {
    try {
      const result = await req.locRepo.upsertPackage(req.locOwnerId, req.body);
      return res.status(result.created ? 201 : 200).json(result);
    } catch (err) {
      return handleLocalizationError(res, err, "LOCALIZATION_SAVE_FAILED");
    }
  });

  return router;
}
