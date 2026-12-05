/**
 * ST Production House — Commercial Operations & 9-Class Financial Ledger Router
 * (Blueprint §11, §19.2, Gap G2).
 *
 * Routes (mounted behind authenticateOwner + Owner session gate + CSRF):
 *   GET  /programs              List per-Director commercial programs
 *   POST /programs              Create idempotent commercial program
 *   POST /programs/:id/status   Transition program status (Owner approval & rights)
 *   GET  /ledger                List append-only 9-class financial ledger entries
 *   POST /ledger                Record idempotent financial ledger entry
 *   GET  /summary               Classified 9-class financial report by currency
 */

import express, { Router } from "express";
import {
  COMMERCIAL_STREAMS,
  COMMERCIAL_PROGRAM_STATUSES,
  LEDGER_ENTRY_CLASSES,
  isValidCommercialUuid,
  isValidDirectorId,
} from "../commercial/commercialLedger.js";

const STREAM_SET = new Set(COMMERCIAL_STREAMS);
const STATUS_SET = new Set(COMMERCIAL_PROGRAM_STATUSES);
const CLASS_SET = new Set(LEDGER_ENTRY_CLASSES);

function logRouterError(event, err) {
  console.error(JSON.stringify({ event, error: err?.code ?? err?.message ?? "UNKNOWN" }));
}

function handleCommercialError(res, err, logEvent) {
  const code = err?.code;
  if (typeof code === "string" && (code.startsWith("COMMERCIAL_") || code === "OWNER_APPROVAL_REQUIRED")) {
    const status = Number.isInteger(err.httpStatus) ? err.httpStatus : 400;
    return res.status(status).json({ error: code });
  }
  logRouterError(logEvent, err);
  return res.status(500).json({ error: "INTERNAL_SERVER_ERROR" });
}

export function createCommercialRouter({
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
    req.commercialOwnerId = ownerId;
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
      return res.status(503).json({ error: "COMMERCIAL_STORAGE_UNAVAILABLE" });
    }
    req.commercialRepo = repo;
    return next();
  });

  router.get("/programs", async (req, res) => {
    try {
      const directorId = typeof req.query.directorId === "string" && req.query.directorId !== ""
        ? req.query.directorId
        : null;
      const streamType = typeof req.query.streamType === "string" && req.query.streamType !== ""
        ? req.query.streamType
        : null;
      const status = typeof req.query.status === "string" && req.query.status !== ""
        ? req.query.status
        : null;

      if (directorId !== null && !isValidDirectorId(directorId)) {
        return res.status(400).json({ error: "COMMERCIAL_DIRECTOR_ID_INVALID" });
      }
      if (streamType !== null && !STREAM_SET.has(streamType)) {
        return res.status(400).json({ error: "COMMERCIAL_STREAM_INVALID" });
      }
      if (status !== null && !STATUS_SET.has(status)) {
        return res.status(400).json({ error: "COMMERCIAL_STATUS_INVALID" });
      }

      const rawLimit = Number(req.query.limit);
      const limit = Number.isSafeInteger(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 200) : 50;
      const programs = await req.commercialRepo.listPrograms(req.commercialOwnerId, {
        directorId,
        streamType,
        status,
        limit,
      });
      return res.status(200).json({ count: programs.length, programs });
    } catch (err) {
      return handleCommercialError(res, err, "COMMERCIAL_PROGRAMS_LIST_FAILED");
    }
  });

  router.post("/programs", async (req, res) => {
    try {
      const result = await req.commercialRepo.createProgram(req.commercialOwnerId, req.body);
      if (typeof recordAuditEvent === "function") {
        await recordAuditEvent(req.commercialOwnerId, "commercial_program_created", {
          programId: result.program.id,
          directorId: result.program.directorId,
          streamType: result.program.streamType,
          deduplicated: result.deduplicated,
        });
      }
      return res.status(result.deduplicated ? 200 : 201).json(result);
    } catch (err) {
      return handleCommercialError(res, err, "COMMERCIAL_PROGRAM_CREATE_FAILED");
    }
  });

  router.post("/programs/:id/status", async (req, res) => {
    try {
      if (!isValidCommercialUuid(req.params.id)) {
        return res.status(400).json({ error: "COMMERCIAL_PROGRAM_ID_INVALID" });
      }
      const updated = await req.commercialRepo.transitionProgramStatus(
        req.commercialOwnerId,
        req.params.id,
        req.body
      );
      if (typeof recordAuditEvent === "function") {
        await recordAuditEvent(req.commercialOwnerId, "commercial_program_status_updated", {
          programId: updated.id,
          directorId: updated.directorId,
          status: updated.status,
        });
      }
      return res.status(200).json({ program: updated });
    } catch (err) {
      return handleCommercialError(res, err, "COMMERCIAL_PROGRAM_STATUS_FAILED");
    }
  });

  router.get("/ledger", async (req, res) => {
    try {
      const directorId = typeof req.query.directorId === "string" && req.query.directorId !== ""
        ? req.query.directorId
        : null;
      const entryClass = typeof req.query.entryClass === "string" && req.query.entryClass !== ""
        ? req.query.entryClass
        : null;
      const currency = typeof req.query.currency === "string" && req.query.currency !== ""
        ? req.query.currency
        : null;

      if (directorId !== null && !isValidDirectorId(directorId)) {
        return res.status(400).json({ error: "COMMERCIAL_DIRECTOR_ID_INVALID" });
      }
      if (entryClass !== null && !CLASS_SET.has(entryClass)) {
        return res.status(400).json({ error: "COMMERCIAL_ENTRY_CLASS_INVALID" });
      }
      if (currency !== null && !/^[A-Z]{3}$/i.test(currency)) {
        return res.status(400).json({ error: "COMMERCIAL_CURRENCY_INVALID" });
      }

      const rawLimit = Number(req.query.limit);
      const limit = Number.isSafeInteger(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 500) : 100;

      const entries = await req.commercialRepo.listLedgerEntries(req.commercialOwnerId, {
        directorId,
        entryClass,
        currency,
        limit,
      });
      return res.status(200).json({ count: entries.length, entries });
    } catch (err) {
      return handleCommercialError(res, err, "COMMERCIAL_LEDGER_LIST_FAILED");
    }
  });

  router.post("/ledger", async (req, res) => {
    try {
      const result = await req.commercialRepo.recordLedgerEntry(req.commercialOwnerId, req.body);
      if (typeof recordAuditEvent === "function") {
        await recordAuditEvent(req.commercialOwnerId, "commercial_ledger_entry_recorded", {
          entryId: result.entry.id,
          directorId: result.entry.directorId,
          entryClass: result.entry.entryClass,
          currency: result.entry.currency,
          amountMinor: result.entry.amountMinor,
          deduplicated: result.deduplicated,
        });
      }
      return res.status(result.deduplicated ? 200 : 201).json(result);
    } catch (err) {
      return handleCommercialError(res, err, "COMMERCIAL_LEDGER_RECORD_FAILED");
    }
  });

  router.get("/summary", async (req, res) => {
    try {
      const directorId = typeof req.query.directorId === "string" && req.query.directorId !== ""
        ? req.query.directorId
        : null;
      if (directorId !== null && !isValidDirectorId(directorId)) {
        return res.status(400).json({ error: "COMMERCIAL_DIRECTOR_ID_INVALID" });
      }
      const summary = await req.commercialRepo.summarizeLedger(req.commercialOwnerId, { directorId });
      return res.status(200).json(summary);
    } catch (err) {
      return handleCommercialError(res, err, "COMMERCIAL_SUMMARY_FAILED");
    }
  });

  return router;
}
