/**
 * ST Production House — Distribution Profiles, Capabilities & Compliance Router
 * (G1, G3, G5).
 *
 * Mounted behind authenticateOwner + Owner session gate + CSRF:
 *   GET  /profiles
 *   PUT  /profiles
 *   POST /profiles/:directorId/:platform/transition
 *   POST /profiles/:directorId/:platform/credential-lifecycle
 *   GET  /audit
 *   GET  /capabilities
 *   PUT  /capabilities
 *   GET  /compliance-audits
 *   PUT  /compliance-audits
 */

import express, { Router } from "express";
import {
  DISTRIBUTION_PLATFORMS,
  isValidDistributionDirectorId,
} from "../publishing/distributionProfileService.js";

import { normalizePublishingDestination } from "../publishing/destinationCatalog.js";

const PLATFORM_SET = new Set(DISTRIBUTION_PLATFORMS);

function handleProfileError(res, err, logEvent) {
  const code = err?.code;
  if (
    typeof code === "string" &&
    (code.startsWith("PROFILE_") || code === "OWNER_APPROVAL_REQUIRED")
  ) {
    const status = Number.isInteger(err.httpStatus) ? err.httpStatus : 400;
    return res.status(status).json({ error: code });
  }
  console.error(JSON.stringify({ event: logEvent, error: err?.code ?? err?.message ?? "UNKNOWN" }));
  return res.status(500).json({ error: "INTERNAL_SERVER_ERROR" });
}

export function createDistributionProfilesRouter({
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
    req.distOwnerId = ownerId;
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
      return res.status(503).json({ error: "DISTRIBUTION_STORAGE_UNAVAILABLE" });
    }
    req.distRepo = repo;
    return next();
  });

  const parseFilters = (req, res) => {
    const directorId =
      typeof req.query.directorId === "string" && req.query.directorId !== ""
        ? req.query.directorId.trim()
        : null;
    const rawPlatform =
      typeof req.query.platform === "string" && req.query.platform !== ""
        ? req.query.platform.trim().toLowerCase()
        : null;
    const platform =
      rawPlatform === null ? null : normalizePublishingDestination(rawPlatform) ?? rawPlatform;
    if (directorId !== null && !isValidDistributionDirectorId(directorId)) {
      res.status(400).json({ error: "PROFILE_DIRECTOR_ID_INVALID" });
      return null;
    }
    if (platform !== null && !PLATFORM_SET.has(platform)) {
      res.status(400).json({ error: "PROFILE_PLATFORM_INVALID" });
      return null;
    }
    return { directorId, platform };
  };

  router.get("/profiles", async (req, res) => {
    try {
      const filters = parseFilters(req, res);
      if (!filters) return;
      const profiles = await req.distRepo.listProfiles(req.distOwnerId, filters);
      return res.status(200).json({ count: profiles.length, profiles });
    } catch (err) {
      return handleProfileError(res, err, "DISTRIBUTION_PROFILES_LIST_FAILED");
    }
  });

  router.put("/profiles", async (req, res) => {
    try {
      const result = await req.distRepo.upsertProfile(req.distOwnerId, req.body);
      if (typeof recordAuditEvent === "function") {
        await recordAuditEvent(req.distOwnerId, "distribution_profile_saved", {
          directorId: result.profile.directorId,
          platform: result.profile.platform,
          status: result.profile.status,
        }).catch(() => {});
      }
      return res.status(result.created ? 201 : 200).json(result);
    } catch (err) {
      return handleProfileError(res, err, "DISTRIBUTION_PROFILE_SAVE_FAILED");
    }
  });

  router.post("/profiles/:directorId/:platform/transition", async (req, res) => {
    try {
      const result = await req.distRepo.transitionProfile(
        req.distOwnerId,
        req.params.directorId,
        req.params.platform,
        req.body ?? {}
      );
      if (typeof recordAuditEvent === "function") {
        await recordAuditEvent(req.distOwnerId, "distribution_profile_transitioned", {
          directorId: result.profile.directorId,
          platform: result.profile.platform,
          status: result.profile.status,
        }).catch(() => {});
      }
      return res.status(200).json(result);
    } catch (err) {
      return handleProfileError(res, err, "DISTRIBUTION_PROFILE_TRANSITION_FAILED");
    }
  });

  router.post("/profiles/:directorId/:platform/credential-lifecycle", async (req, res) => {
    try {
      const result = await req.distRepo.applyCredentialLifecycle(
        req.distOwnerId,
        req.params.directorId,
        req.params.platform,
        req.body ?? {}
      );
      if (typeof recordAuditEvent === "function") {
        await recordAuditEvent(req.distOwnerId, "distribution_credential_lifecycle", {
          directorId: result.profile.directorId,
          platform: result.profile.platform,
          action: result.lifecycle.action,
          nextStatus: result.profile.status,
        }).catch(() => {});
      }
      return res.status(200).json(result);
    } catch (err) {
      return handleProfileError(res, err, "DISTRIBUTION_CREDENTIAL_LIFECYCLE_FAILED");
    }
  });

  router.get("/audit", async (req, res) => {
    try {
      const filters = parseFilters(req, res);
      if (!filters) return;
      const events = await req.distRepo.listAudit(req.distOwnerId, filters);
      return res.status(200).json({ count: events.length, events });
    } catch (err) {
      return handleProfileError(res, err, "DISTRIBUTION_AUDIT_LIST_FAILED");
    }
  });

  router.get("/capabilities", async (req, res) => {
    try {
      const filters = parseFilters(req, res);
      if (!filters) return;
      const capabilities = await req.distRepo.listCapabilities(req.distOwnerId, filters);
      return res.status(200).json({ count: capabilities.length, capabilities });
    } catch (err) {
      return handleProfileError(res, err, "DISTRIBUTION_CAPABILITIES_LIST_FAILED");
    }
  });

  router.put("/capabilities", async (req, res) => {
    try {
      const result = await req.distRepo.upsertCapability(req.distOwnerId, req.body);
      return res.status(200).json(result);
    } catch (err) {
      return handleProfileError(res, err, "DISTRIBUTION_CAPABILITY_SAVE_FAILED");
    }
  });

  router.get("/compliance-audits", async (req, res) => {
    try {
      const filters = parseFilters(req, res);
      if (!filters) return;
      const complianceAudits = await req.distRepo.listComplianceAudits(req.distOwnerId, filters);
      return res.status(200).json({ count: complianceAudits.length, complianceAudits });
    } catch (err) {
      return handleProfileError(res, err, "DISTRIBUTION_COMPLIANCE_LIST_FAILED");
    }
  });

  router.put("/compliance-audits", async (req, res) => {
    try {
      const result = await req.distRepo.upsertComplianceAudit(req.distOwnerId, req.body);
      return res.status(200).json(result);
    } catch (err) {
      return handleProfileError(res, err, "DISTRIBUTION_COMPLIANCE_SAVE_FAILED");
    }
  });

  return router;
}
