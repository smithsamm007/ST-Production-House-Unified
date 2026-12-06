/**
 * ST Production House — Character Reference & World Continuity Router
 * (Blueprint §19.3, §19.8 M3, Gaps G6 & G7).
 *
 * Routes (mounted behind authenticateOwner + Owner session gate + CSRF):
 *   GET  /worlds
 *   POST /worlds
 *   GET  /character-references
 *   POST /character-references
 *   POST /scene-bindings
 *   POST /evaluate-m3
 */

import express, { Router } from "express";
import { isValidContinuityDirectorId } from "../characters/worldAndCharacterReferenceStore.js";

function logRouterError(event, err) {
  console.error(JSON.stringify({ event, error: err?.code ?? err?.message ?? "UNKNOWN" }));
}

function handleContinuityError(res, err, logEvent) {
  const code = err?.code;
  if (
    typeof code === "string" &&
    (code.startsWith("CONTINUITY_") || code.startsWith("CHARACTER_") || code.startsWith("M3_"))
  ) {
    const status = Number.isInteger(err.httpStatus) ? err.httpStatus : 400;
    return res.status(status).json({ error: code });
  }
  logRouterError(logEvent, err);
  return res.status(500).json({ error: "INTERNAL_SERVER_ERROR" });
}

export function createContinuityRouter({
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
    req.continuityOwnerId = ownerId;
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
      return res.status(503).json({ error: "CONTINUITY_STORAGE_UNAVAILABLE" });
    }
    req.continuityRepo = repo;
    return next();
  });

  router.get("/worlds", async (req, res) => {
    try {
      const directorId =
        typeof req.query.directorId === "string" && req.query.directorId !== ""
          ? req.query.directorId
          : null;
      const worldKey =
        typeof req.query.worldKey === "string" && req.query.worldKey !== ""
          ? req.query.worldKey
          : null;
      if (directorId !== null && !isValidContinuityDirectorId(directorId)) {
        return res.status(400).json({ error: "CONTINUITY_DIRECTOR_INVALID" });
      }
      const worlds = await req.continuityRepo.listWorldBibles(req.continuityOwnerId, {
        directorId,
        worldKey,
      });
      return res.status(200).json({ worlds });
    } catch (err) {
      return handleContinuityError(res, err, "CONTINUITY_WORLDS_LIST_FAILED");
    }
  });

  router.post("/worlds", async (req, res) => {
    try {
      const world = await req.continuityRepo.saveWorldBible(req.continuityOwnerId, req.body);
      return res.status(201).json({ world });
    } catch (err) {
      return handleContinuityError(res, err, "CONTINUITY_WORLD_SAVE_FAILED");
    }
  });

  router.get("/character-references", async (req, res) => {
    try {
      const directorId =
        typeof req.query.directorId === "string" && req.query.directorId !== ""
          ? req.query.directorId
          : null;
      const characterKey =
        typeof req.query.characterKey === "string" && req.query.characterKey !== ""
          ? req.query.characterKey
          : null;
      if (directorId !== null && !isValidContinuityDirectorId(directorId)) {
        return res.status(400).json({ error: "CONTINUITY_DIRECTOR_INVALID" });
      }
      const references = await req.continuityRepo.listCharacterReferences(
        req.continuityOwnerId,
        { directorId, characterKey }
      );
      return res.status(200).json({ references });
    } catch (err) {
      return handleContinuityError(res, err, "CONTINUITY_CHAR_REF_LIST_FAILED");
    }
  });

  router.post("/character-references", async (req, res) => {
    try {
      const result = await req.continuityRepo.saveCharacterReference(
        req.continuityOwnerId,
        req.body
      );
      return res.status(result.deduplicated ? 200 : 201).json(result);
    } catch (err) {
      return handleContinuityError(res, err, "CONTINUITY_CHAR_REF_SAVE_FAILED");
    }
  });

  router.post("/scene-bindings", async (req, res) => {
    try {
      const result = await req.continuityRepo.bindSceneContinuity(
        req.continuityOwnerId,
        req.body ?? {}
      );
      return res.status(result.deduplicated ? 200 : 201).json(result);
    } catch (err) {
      return handleContinuityError(res, err, "CONTINUITY_SCENE_BIND_FAILED");
    }
  });

  router.post("/evaluate-m3", async (req, res) => {
    try {
      const verdict = await req.continuityRepo.evaluateRunContinuity(
        req.continuityOwnerId,
        req.body ?? {}
      );
      return res.status(200).json({ evaluation: verdict });
    } catch (err) {
      return handleContinuityError(res, err, "CONTINUITY_M3_EVALUATE_FAILED");
    }
  });

  return router;
}
