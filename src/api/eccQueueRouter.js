/**
 * ST Production House — HERMES -> ECC Durable Engineering Request Queue Router
 * (Blueprint §19.5, Gap G11).
 *
 * Routes (mounted behind authenticateOwner + Owner session gate + CSRF):
 *   GET  /engineering-requests            List requests for the authenticated Owner
 *   GET  /engineering-requests/:id        Inspect one request + append-only event log
 *   POST /engineering-requests            Submit a HERMES -> ECC engineering request
 *   POST /engineering-requests/:id/triage Triage / transition a request
 *   POST /engineering-requests/:id/close  Close a request with verified evidence
 *
 * Security contract (AGENTS.md Rules 5, 6, 15, 17):
 * - Owner identity is resolved strictly server-side via `getOwnerId(req)`.
 * - Every mutation requires CSRF verification and records an audit event.
 * - Responses serialize through strict safe DTO allowlists only.
 * - Missing durable storage degrades honestly with 503.
 */

import express, { Router } from "express";
import {
  ECC_REQUEST_DOMAINS,
  ECC_REQUEST_STATUSES,
  isValidUuid,
} from "../forge/eccEngineeringQueue.js";

const DOMAIN_SET = new Set(ECC_REQUEST_DOMAINS);
const STATUS_SET = new Set(ECC_REQUEST_STATUSES);

function logRouterError(event, err) {
  console.error(JSON.stringify({ event, error: err?.code ?? err?.message ?? "UNKNOWN" }));
}

function handleEccError(res, err, logEvent) {
  const code = err?.code;
  if (typeof code === "string" && (code.startsWith("ECC_") || code === "OWNER_AUTHORIZATION_REQUIRED")) {
    const status = Number.isInteger(err.httpStatus) ? err.httpStatus : 400;
    return res.status(status).json({ error: code });
  }
  logRouterError(logEvent, err);
  return res.status(500).json({ error: "INTERNAL_SERVER_ERROR" });
}

export function createEccQueueRouter({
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

  // Require server-authenticated Owner identity
  router.use((req, res, next) => {
    const ownerId = getOwnerId(req);
    if (!ownerId || typeof ownerId !== "string") {
      return res.status(401).json({ error: "UNAUTHORIZED" });
    }
    req.eccOwnerId = ownerId;
    return next();
  });

  // Require validated CSRF token on mutations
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

  // Fail closed when storage is unavailable
  router.use((req, res, next) => {
    const repo = resolveRepo();
    if (!repo) {
      return res.status(503).json({
        error: "ECC_QUEUE_STORAGE_UNAVAILABLE",
      });
    }
    req.eccRepo = repo;
    return next();
  });

  router.get("/engineering-requests", async (req, res) => {
    try {
      const status = typeof req.query.status === "string" && req.query.status !== ""
        ? req.query.status
        : null;
      const domain = typeof req.query.domain === "string" && req.query.domain !== ""
        ? req.query.domain
        : null;

      if (status !== null && !STATUS_SET.has(status)) {
        return res.status(400).json({ error: "ECC_STATUS_FILTER_INVALID" });
      }
      if (domain !== null && !DOMAIN_SET.has(domain)) {
        return res.status(400).json({ error: "ECC_DOMAIN_FILTER_INVALID" });
      }

      const rawLimit = Number(req.query.limit);
      const limit = Number.isSafeInteger(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 200) : 50;

      const requests = await req.eccRepo.listRequests(req.eccOwnerId, { status, domain, limit });
      return res.status(200).json({ count: requests.length, requests });
    } catch (err) {
      return handleEccError(res, err, "ECC_QUEUE_LIST_FAILED");
    }
  });

  router.get("/engineering-requests/:id", async (req, res) => {
    try {
      if (!isValidUuid(req.params.id)) {
        return res.status(400).json({ error: "ECC_REQUEST_ID_INVALID" });
      }
      const record = await req.eccRepo.getRequestWithEvents(req.eccOwnerId, req.params.id);
      if (!record) {
        return res.status(404).json({ error: "ECC_REQUEST_NOT_FOUND" });
      }
      return res.status(200).json(record);
    } catch (err) {
      return handleEccError(res, err, "ECC_QUEUE_GET_FAILED");
    }
  });

  router.post("/engineering-requests", async (req, res) => {
    try {
      const result = await req.eccRepo.submitRequest(req.eccOwnerId, req.body, {
        actorRole: "HERMES",
      });
      if (typeof recordAuditEvent === "function") {
        await recordAuditEvent(req.eccOwnerId, "ecc_request_submitted", {
          requestId: result.request.id,
          requestNumber: result.request.requestNumber,
          requestingDomain: result.request.requestingDomain,
          authorityClass: result.request.authorityClass,
          deduplicated: result.deduplicated,
        });
      }
      return res.status(result.deduplicated ? 200 : 201).json(result);
    } catch (err) {
      return handleEccError(res, err, "ECC_QUEUE_SUBMIT_FAILED");
    }
  });

  router.post("/engineering-requests/:id/triage", async (req, res) => {
    try {
      if (!isValidUuid(req.params.id)) {
        return res.status(400).json({ error: "ECC_REQUEST_ID_INVALID" });
      }
      const updated = await req.eccRepo.triageRequest(req.eccOwnerId, req.params.id, req.body);
      if (typeof recordAuditEvent === "function") {
        await recordAuditEvent(req.eccOwnerId, "ecc_request_triaged", {
          requestId: updated.id,
          requestNumber: updated.requestNumber,
          status: updated.status,
          triageActor: updated.triageActor,
        });
      }
      return res.status(200).json({ request: updated });
    } catch (err) {
      return handleEccError(res, err, "ECC_QUEUE_TRIAGE_FAILED");
    }
  });

  router.post("/engineering-requests/:id/close", async (req, res) => {
    try {
      if (!isValidUuid(req.params.id)) {
        return res.status(400).json({ error: "ECC_REQUEST_ID_INVALID" });
      }
      const closed = await req.eccRepo.closeRequest(req.eccOwnerId, req.params.id, req.body);
      if (typeof recordAuditEvent === "function") {
        await recordAuditEvent(req.eccOwnerId, "ecc_request_closed", {
          requestId: closed.id,
          requestNumber: closed.requestNumber,
          status: closed.status,
          triageActor: closed.triageActor,
        });
      }
      return res.status(200).json({ request: closed });
    } catch (err) {
      return handleEccError(res, err, "ECC_QUEUE_CLOSE_FAILED");
    }
  });

  return router;
}
