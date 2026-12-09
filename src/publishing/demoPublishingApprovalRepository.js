/**
 * ST Production House — Demo-Mode 5-Hour Publishing Approval Repository (NON-PRODUCTION).
 *
 * Mirrors `PostgresPublishingApprovalRepository` cleanly when the control plane runs
 * on `DemoStorageAdapter` (`STPH_DEMO_STORAGE=1`, `NODE_ENV !== "production"`), so the
 * full "All I have to do is approve" + 5-hour HERMES fallback workflow is interactive
 * and testable end-to-end in preview mode without weakening PostgreSQL 15+ custody.
 *
 * Honesty & Security invariants:
 * - Instantiated ONLY when `db.isDemoStorage === true` and `NODE_ENV !== "production"`.
 * - Enforces exact same validation, destination allowlist (all 6 canonical platforms),
 *   SHA-256 binding (`ARTIFACT_HASH_MISMATCH`), owner scope isolation, 5-hour clock window
 *   (`OWNER_APPROVAL_WINDOW_SECONDS`), lease fencing tokens, and policy authority checks.
 */

import crypto from "node:crypto";
import {
  APPROVAL_STATUS,
  ApprovalError,
  NOTIFICATION_KIND,
  OWNER_APPROVAL_WINDOW_SECONDS,
  OWNER_DECISIONS,
  PUBLISHING_AUTHORIZATION_TTL_SECONDS,
  decisionNotificationDedupeKey,
  mapApproval,
  mapNotification,
  mapPolicy,
  ownerNotificationDedupeKey,
} from "./publishingApprovalRepository.js";
import { PUBLISHING_DESTINATIONS } from "./destinationCatalog.js";

const TERMINAL = new Set([
  APPROVAL_STATUS.OWNER_APPROVED,
  APPROVAL_STATUS.OWNER_REJECTED,
  APPROVAL_STATUS.CHANGES_REQUESTED,
  APPROVAL_STATUS.HERMES_APPROVED,
  APPROVAL_STATUS.HERMES_REJECTED,
  APPROVAL_STATUS.SUPERSEDED,
  APPROVAL_STATUS.WITHDRAWN,
]);

const SAFE_IDENTIFIER = /^[A-Za-z0-9._:-]{1,200}$/;
const SHA256 = /^[a-f0-9]{64}$/;
const ALLOWED_DESTINATIONS = new Set(PUBLISHING_DESTINATIONS);

const DEMO_APPROVAL_STATE_KEY = Symbol("stph_demo_publishing_approvals");

function getOrCreateState(demoDb) {
  if (!demoDb[DEMO_APPROVAL_STATE_KEY]) {
    demoDb[DEMO_APPROVAL_STATE_KEY] = {
      policies: new Map(),
      approvals: new Map(),
      approvalsByIdempotency: new Map(),
      notificationsByDedupe: new Map(),
      decisionsByApproval: new Map(),
      leasesByApproval: new Map(),
      fencingSeq: 0,
    };
  }
  return demoDb[DEMO_APPROVAL_STATE_KEY];
}

function assertSha256(value, code = "ARTIFACT_HASH_INVALID") {
  if (typeof value !== "string" || !SHA256.test(value)) {
    throw new ApprovalError(code, "A lowercase hex SHA-256 is required.", 400);
  }
  return value;
}

function assertIdentifier(value, code, max = 200) {
  if (typeof value !== "string" || !SAFE_IDENTIFIER.test(value) || value.length > max) {
    throw new ApprovalError(code, "A bounded safe identifier is required.", 400);
  }
  return value;
}

export class DemoPublishingApprovalRepository {
  constructor(demoDb) {
    if (!demoDb || demoDb.isDemoStorage !== true) {
      throw new ApprovalError("DEMO_STORAGE_REQUIRED", "Demo approval store requires DemoStorageAdapter.", 500);
    }
    this.db = demoDb;
    this.isDemoStorage = true;
    this.state = getOrCreateState(demoDb);
  }

  /** Reads pol-default-publishing without ever auto-enabling live publishing or reactivating revoked policies. */
  async ensureDefaultPolicy() {
    const existing = await this.getPolicy("pol-default-publishing");
    if (existing) return existing;
    return this.registerPolicy({
      policyId: "pol-default-publishing",
      category: "publishing",
      allowedActions: ["publishing.publish_publicly"],
      maxRisk: "medium",
      policyVersion: 1,
      permitsLivePublishing: false,
    });
  }

  async registerPolicy({
    policyId,
    category = "publishing",
    allowedActions = ["publishing.publish_publicly"],
    maxRisk = "medium",
    expiresAt = null,
    policyVersion = 1,
    permitsLivePublishing = false,
    explicitOwnerAction = false,
    reactivate = false,
  }) {
    assertIdentifier(policyId, "POLICY_ID_INVALID");
    if (category !== "publishing") {
      throw new ApprovalError("POLICY_CATEGORY_NOT_DELEGABLE", "D5 delegates publishing only.", 400);
    }
    if (!Array.isArray(allowedActions) || allowedActions.length !== 1 || allowedActions[0] !== "publishing.publish_publicly") {
      throw new ApprovalError(
        "POLICY_ACTION_OUT_OF_SCOPE",
        "D5 policies may only carry publishing.publish_publicly.",
        400
      );
    }
    const wantsLivePublishing = permitsLivePublishing === true;
    if (wantsLivePublishing && explicitOwnerAction !== true) {
      throw new ApprovalError(
        "OWNER_EXPLICIT_ACTION_REQUIRED",
        "Only an explicit Owner action may create or enable a live-publishing policy.",
        403
      );
    }
    const existing = this.state.policies.get(policyId);
    if (existing && (existing.active !== true || existing.revoked_at !== null)) {
      if (reactivate !== true || explicitOwnerAction !== true) {
        throw new ApprovalError(
          "POLICY_REACTIVATION_FORBIDDEN",
          "A revoked or inactive policy cannot be reactivated automatically; an explicit Owner reactivation action is required.",
          403
        );
      }
    }
    const nextVersion = existing ? Number(existing.policy_version) + 1 : Number(policyVersion || 1);
    const row = {
      policy_id: policyId,
      category,
      allowed_actions: [...allowedActions],
      max_risk: maxRisk,
      active: true,
      expires_at: expiresAt,
      policy_version: nextVersion,
      permits_live_publishing: wantsLivePublishing,
      revoked_at: null,
    };
    this.state.policies.set(policyId, row);
    return mapPolicy(row);
  }

  async revokePolicy(policyId) {
    assertIdentifier(policyId, "POLICY_ID_INVALID");
    const row = this.state.policies.get(policyId);
    if (!row) return null;
    row.active = false;
    row.revoked_at = new Date().toISOString();
    return mapPolicy(row);
  }

  async getPolicy(policyId) {
    if (!policyId) return null;
    const row = this.state.policies.get(policyId);
    return row ? mapPolicy(row) : null;
  }

  evaluatePolicyAuthority({ policy, request, now = null }) {
    const reasons = [];
    if (!policy) return { permits: false, reasons: ["NO_DELEGATED_POLICY"] };
    const nowMs = now ? new Date(now).getTime() : Date.now();
    if (policy.active !== true || policy.revokedAt) reasons.push("POLICY_REVOKED");
    if (policy.category !== "publishing") reasons.push("POLICY_CATEGORY_OUT_OF_SCOPE");
    if (policy.permitsLivePublishing !== true) reasons.push("POLICY_DOES_NOT_PERMIT_LIVE_PUBLISHING");
    if (!policy.allowedActions.includes("publishing.publish_publicly")) {
      reasons.push("POLICY_ACTION_NOT_ALLOWED");
    }
    if (policy.expiresAt && nowMs > new Date(policy.expiresAt).getTime()) {
      reasons.push("POLICY_EXPIRED");
    }
    if (String(policy.policyVersion) !== String(request?.policyVersion)) {
      reasons.push("POLICY_VERSION_MISMATCH");
    }
    if (request?.delegatedPolicyId && policy.policyId !== request.delegatedPolicyId) {
      reasons.push("POLICY_ID_MISMATCH");
    }
    return { permits: reasons.length === 0, reasons };
  }

  async createRequest({
    id = crypto.randomUUID(),
    idempotencyKey,
    ownerId,
    directorId,
    universeId = null,
    packageId = null,
    artifactSha256,
    destinations,
    captionSnapshot = {},
    policyVersion,
    delegatedPolicyId = null,
  }) {
    assertIdentifier(idempotencyKey, "IDEMPOTENCY_KEY_INVALID");
    assertSha256(artifactSha256);
    if (!Array.isArray(destinations) || destinations.length === 0 || destinations.length > 6) {
      throw new ApprovalError("DESTINATIONS_REQUIRED", "One to six destinations are required.", 400);
    }
    const unique = [...new Set(destinations.map((d) => String(d).toLowerCase()))];
    for (const destination of unique) {
      if (!ALLOWED_DESTINATIONS.has(destination)) {
        throw new ApprovalError("INVALID_PLATFORM_DESTINATION", `Unsupported destination: ${destination}`, 400);
      }
    }
    if (!ownerId) throw new ApprovalError("OWNER_REQUIRED", "Owner scope is required.", 400);
    if (!policyVersion) throw new ApprovalError("POLICY_VERSION_REQUIRED", "Policy version is required.", 400);

    const existingId = this.state.approvalsByIdempotency.get(idempotencyKey);
    if (existingId) {
      const existing = this.state.approvals.get(existingId);
      if (!existing || existing.artifact_sha256 !== artifactSha256) {
        throw new ApprovalError(
          "IDEMPOTENCY_KEY_CONFLICT",
          "The idempotency key is already bound to a different artifact.",
          409
        );
      }
      return { deduplicated: true, request: mapApproval({ ...existing, server_now: new Date().toISOString() }) };
    }

    const nowIso = new Date().toISOString();
    const row = {
      id,
      idempotency_key: idempotencyKey,
      owner_id: ownerId,
      director_id: directorId,
      universe_id: universeId,
      package_id: packageId,
      requested_action: "publishing.publish_publicly",
      artifact_sha256: artifactSha256,
      destinations: unique,
      caption_snapshot: captionSnapshot ?? {},
      policy_version: String(policyVersion),
      delegated_policy_id: delegatedPolicyId,
      status: APPROVAL_STATUS.PENDING_NOTIFICATION,
      created_at: nowIso,
      notified_at: null,
      deadline_at: null,
      owner_response_at: null,
      owner_response_by: null,
      owner_response_reason: null,
      hermes_decided_at: null,
      hermes_decision: null,
      decision_reason_codes: [],
      decision_summary: null,
      evaluated_checks: null,
      decision_evidence_hash: null,
      publishing_authorized: false,
      authorization_expires_at: null,
      superseded_by: null,
      invalidated_at: null,
      invalidation_reason: null,
    };
    this.state.approvals.set(id, row);
    this.state.approvalsByIdempotency.set(idempotencyKey, id);
    return { deduplicated: false, request: mapApproval({ ...row, server_now: nowIso }) };
  }

  async getRequest(approvalId) {
    const row = this.state.approvals.get(approvalId);
    return row ? mapApproval({ ...row, server_now: new Date().toISOString() }) : null;
  }

  async getRequestByIdempotencyKey(idempotencyKey) {
    const id = this.state.approvalsByIdempotency.get(idempotencyKey);
    if (!id) return null;
    return this.getRequest(id);
  }

  async listRequests({ ownerId, limit = 50 } = {}) {
    const nowIso = new Date().toISOString();
    const bounded = Math.max(1, Math.min(200, limit));
    const list = [...this.state.approvals.values()]
      .filter((row) => !ownerId || row.owner_id === ownerId)
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
      .slice(0, bounded);
    return list.map((row) => mapApproval({ ...row, server_now: nowIso }));
  }

  async queueNotification({ approvalId, kind, body, channel = "owner_inbox", dedupeKey }) {
    if (!Object.values(NOTIFICATION_KIND).includes(kind)) {
      throw new ApprovalError("NOTIFICATION_KIND_INVALID", "Unknown notification kind.", 400);
    }
    const key =
      dedupeKey ??
      (kind === NOTIFICATION_KIND.OWNER_APPROVAL_REQUEST
        ? ownerNotificationDedupeKey(approvalId)
        : decisionNotificationDedupeKey(approvalId));

    const existing = this.state.notificationsByDedupe.get(key);
    if (existing) {
      if (existing.approval_id !== approvalId) {
        throw new ApprovalError("NOTIFICATION_DEDUPE_CONFLICT", "Dedupe key belongs to another approval.", 409);
      }
      return { deduplicated: true, notification: mapNotification(existing) };
    }

    const nowIso = new Date().toISOString();
    const row = {
      id: crypto.randomUUID(),
      approval_id: approvalId,
      kind,
      dedupe_key: key,
      channel,
      state: "queued",
      attempts: 0,
      max_attempts: 5,
      body: body ?? {},
      last_error: null,
      created_at: nowIso,
      queued_at: nowIso,
      attempted_at: null,
      delivered_at: null,
      failed_at: null,
    };
    this.state.notificationsByDedupe.set(key, row);
    return { deduplicated: false, notification: mapNotification(row) };
  }

  async getNotification(dedupeKey) {
    const row = this.state.notificationsByDedupe.get(dedupeKey);
    return row ? mapNotification(row) : null;
  }

  async listNotifications(approvalId) {
    const rows = [...this.state.notificationsByDedupe.values()]
      .filter((row) => row.approval_id === approvalId)
      .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
    return rows.map(mapNotification);
  }

  async markNotificationDelivered({ dedupeKey, at = null }) {
    const row = this.state.notificationsByDedupe.get(dedupeKey);
    if (!row) {
      throw new ApprovalError("NOTIFICATION_NOT_FOUND", "Unknown notification.", 404);
    }
    if (row.state === "delivered") {
      return { deduplicated: true, notification: mapNotification(row), request: null };
    }

    const deliveredIso = at ? new Date(at).toISOString() : new Date().toISOString();
    row.state = "delivered";
    row.attempts += 1;
    row.attempted_at = deliveredIso;
    row.delivered_at = deliveredIso;
    row.failed_at = null;
    row.last_error = null;

    let updatedRequest = null;
    if (row.kind === NOTIFICATION_KIND.OWNER_APPROVAL_REQUEST) {
      const approval = this.state.approvals.get(row.approval_id);
      if (approval && approval.status === APPROVAL_STATUS.PENDING_NOTIFICATION) {
        approval.status = APPROVAL_STATUS.AWAITING_OWNER;
        approval.notified_at = deliveredIso;
        approval.deadline_at = new Date(
          new Date(deliveredIso).getTime() + OWNER_APPROVAL_WINDOW_SECONDS * 1000
        ).toISOString();
        updatedRequest = mapApproval({ ...approval, server_now: new Date().toISOString() });
      }
    }

    return { deduplicated: false, notification: mapNotification(row), request: updatedRequest };
  }

  async markNotificationFailed({ dedupeKey, error, at = null }) {
    const row = this.state.notificationsByDedupe.get(dedupeKey);
    if (!row) throw new ApprovalError("NOTIFICATION_NOT_FOUND", "Unknown notification.", 404);
    const failedIso = at ? new Date(at).toISOString() : new Date().toISOString();
    row.state = "failed";
    row.attempts += 1;
    row.attempted_at = failedIso;
    row.failed_at = failedIso;
    row.last_error = String(error?.message ?? error ?? "NOTIFICATION_DELIVERY_FAILED").slice(0, 500);
    return mapNotification(row);
  }

  async retryNotification(dedupeKey) {
    const row = this.state.notificationsByDedupe.get(dedupeKey);
    if (!row) throw new ApprovalError("NOTIFICATION_NOT_FOUND", "Unknown notification.", 404);
    if (row.state === "delivered") return mapNotification(row);
    if (!["created", "queued", "failed"].includes(row.state) || row.attempts >= row.max_attempts) {
      throw new ApprovalError("NOTIFICATION_RETRY_EXHAUSTED", "Delivery retries are exhausted.", 409);
    }
    row.state = "queued";
    row.queued_at = new Date().toISOString();
    return mapNotification(row);
  }

  async recordOwnerDecision({
    approvalId,
    ownerId,
    decision,
    artifactSha256,
    reason = null,
    at = null,
  }) {
    if (!OWNER_DECISIONS.includes(decision)) {
      throw new ApprovalError("OWNER_DECISION_INVALID", "APPROVE, REJECT or CHANGES_REQUESTED required.", 400);
    }
    assertSha256(artifactSha256, "ARTIFACT_HASH_REQUIRED");

    const row = this.state.approvals.get(approvalId);
    if (!row) {
      throw new ApprovalError("APPROVAL_REQUEST_NOT_FOUND", "Unknown approval request.", 404);
    }
    if (row.owner_id !== ownerId) {
      throw new ApprovalError("OWNER_SCOPE_MISMATCH", "This request belongs to another Owner.", 403);
    }
    if (row.artifact_sha256 !== artifactSha256) {
      throw new ApprovalError(
        "ARTIFACT_HASH_MISMATCH",
        "The Owner decision must be bound to the request's exact artifact hash.",
        409
      );
    }
    if (row.invalidated_at || row.superseded_by) {
      throw new ApprovalError("APPROVAL_REQUEST_SUPERSEDED", "The request is no longer active.", 409);
    }
    if (row.owner_response_at) {
      const prior = row.status;
      const replayable =
        (decision === "APPROVE" && prior === APPROVAL_STATUS.OWNER_APPROVED) ||
        (decision === "REJECT" && prior === APPROVAL_STATUS.OWNER_REJECTED) ||
        (decision === "CHANGES_REQUESTED" && prior === APPROVAL_STATUS.CHANGES_REQUESTED);
      if (replayable) {
        return { deduplicated: true, request: mapApproval({ ...row, server_now: new Date().toISOString() }) };
      }
      throw new ApprovalError("OWNER_DECISION_ALREADY_RECORDED", "A different Owner decision already exists.", 409);
    }
    if (TERMINAL.has(row.status)) {
      throw new ApprovalError(
        "OWNER_RESPONSE_TOO_LATE",
        "HERMES already recorded a terminal decision for this request.",
        409
      );
    }
    if (
      row.status !== APPROVAL_STATUS.AWAITING_OWNER &&
      row.status !== APPROVAL_STATUS.ESCALATED_PAUSED
    ) {
      throw new ApprovalError(
        "OWNER_WINDOW_NOT_OPEN",
        "The five-hour window has not started; Owner notification delivery is not confirmed.",
        409
      );
    }

    const nowIso = at ? new Date(at).toISOString() : new Date().toISOString();
    const status =
      decision === "APPROVE"
        ? APPROVAL_STATUS.OWNER_APPROVED
        : decision === "REJECT"
          ? APPROVAL_STATUS.OWNER_REJECTED
          : APPROVAL_STATUS.CHANGES_REQUESTED;
    const authorized = decision === "APPROVE";

    row.status = status;
    row.owner_response_at = nowIso;
    row.owner_response_by = ownerId;
    row.owner_response_reason = reason ? String(reason).slice(0, 500) : null;
    row.publishing_authorized = authorized;
    row.authorization_expires_at = authorized
      ? new Date(new Date(nowIso).getTime() + PUBLISHING_AUTHORIZATION_TTL_SECONDS * 1000).toISOString()
      : null;

    const decisions = this.state.decisionsByApproval.get(approvalId) ?? [];
    decisions.push({
      id: crypto.randomUUID(),
      approval_id: approvalId,
      actor: "OWNER",
      decision,
      reason_codes: [],
      summary: reason ? String(reason).slice(0, 1000) : "Owner decision recorded through the authenticated Owner session.",
      policy_id: null,
      policy_version: null,
      evidence_hash: null,
      evidence_refs: [{ kind: "owner_session", ownerId }],
      decided_at: nowIso,
    });
    this.state.decisionsByApproval.set(approvalId, decisions);

    return { deduplicated: false, request: mapApproval({ ...row, server_now: new Date().toISOString() }) };
  }

  /** Demo-mode only helper: fast-forward a single AWAITING_OWNER request past the 5-hour window cleanly. */
  async simulateDeadlineElapsed({ approvalId, ownerId }) {
    const row = this.state.approvals.get(approvalId);
    if (!row || row.owner_id !== ownerId) {
      throw new ApprovalError("APPROVAL_REQUEST_NOT_FOUND", "Unknown approval request.", 404);
    }
    if (row.status !== APPROVAL_STATUS.AWAITING_OWNER) {
      throw new ApprovalError(
        "OWNER_WINDOW_NOT_OPEN",
        "Only requests currently awaiting an Owner response can have their 5h window fast-forwarded.",
        409
      );
    }
    const deadlineMs = Date.now() - 2000;
    const notifiedMs = deadlineMs - OWNER_APPROVAL_WINDOW_SECONDS * 1000;
    row.notified_at = new Date(notifiedMs).toISOString();
    row.deadline_at = new Date(deadlineMs).toISOString();
    return mapApproval({ ...row, server_now: new Date().toISOString() });
  }

  async claimExpiredApprovals({ workerId, leaseSeconds = 60, limit = 10 }) {
    assertIdentifier(workerId, "WORKER_ID_INVALID", 120);
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const boundedLimit = Math.max(1, Math.min(100, limit));
    const ttlMs = Math.max(5, leaseSeconds) * 1000;

    const candidates = [...this.state.approvals.values()]
      .filter((row) => {
        if (row.status !== APPROVAL_STATUS.AWAITING_OWNER) return false;
        if (!row.deadline_at || new Date(row.deadline_at).getTime() > nowMs) return false;
        if (row.invalidated_at || row.superseded_by) return false;
        const lease = this.state.leasesByApproval.get(row.id);
        if (lease && new Date(lease.lease_expires_at).getTime() > nowMs) return false;
        return true;
      })
      .sort((a, b) => new Date(a.deadline_at).getTime() - new Date(b.deadline_at).getTime())
      .slice(0, boundedLimit);

    return candidates.map((row) => {
      this.state.fencingSeq += 1;
      const fencingToken = this.state.fencingSeq;
      this.state.leasesByApproval.set(row.id, {
        approval_id: row.id,
        worker_id: workerId,
        fencing_token: fencingToken,
        lease_expires_at: new Date(nowMs + ttlMs).toISOString(),
      });
      return {
        request: mapApproval({ ...row, server_now: nowIso }),
        fencingToken,
      };
    });
  }

  async finalizeHermesDecision({
    approvalId,
    fencingToken,
    decision,
    reasonCodes = [],
    summary,
    evaluatedChecks = {},
    evidenceHash = null,
    evidenceRefs = [],
    workerId = null,
  }) {
    if (!["APPROVE", "REJECT", "ESCALATE_PAUSE"].includes(decision)) {
      throw new ApprovalError(
        "HERMES_DECISION_INVALID",
        "HERMES must return APPROVE, REJECT, or ESCALATE_PAUSE.",
        400
      );
    }

    const lease = this.state.leasesByApproval.get(approvalId);
    if (!lease) {
      throw new ApprovalError("LEASE_NOT_HELD", "No deadline lease is held for this request.", 409);
    }
    if (Number(lease.fencing_token) !== Number(fencingToken)) {
      throw new ApprovalError("FENCING_TOKEN_STALE", "A newer worker lease superseded this one.", 409);
    }
    if (workerId && lease.worker_id !== workerId) {
      throw new ApprovalError("LEASE_HELD_BY_OTHER_WORKER", "The lease belongs to another worker.", 409);
    }
    const nowMs = Date.now();
    if (new Date(lease.lease_expires_at).getTime() <= nowMs) {
      throw new ApprovalError("LEASE_EXPIRED", "The deadline lease expired before the decision was written.", 409);
    }

    const row = this.state.approvals.get(approvalId);
    if (!row) throw new ApprovalError("APPROVAL_REQUEST_NOT_FOUND", "Unknown approval request.", 404);
    if (row.owner_response_at) {
      throw new ApprovalError("OWNER_RESPONSE_WON", "The Owner responded before HERMES decided.", 409);
    }
    if (TERMINAL.has(row.status)) {
      throw new ApprovalError("DECISION_ALREADY_TERMINAL", "A terminal decision already exists.", 409);
    }
    if (row.invalidated_at || row.superseded_by) {
      throw new ApprovalError("APPROVAL_REQUEST_SUPERSEDED", "The request is no longer active.", 409);
    }
    if (row.status !== APPROVAL_STATUS.AWAITING_OWNER) {
      throw new ApprovalError("OWNER_WINDOW_NOT_OPEN", "The Owner window has not started.", 409);
    }
    if (!row.deadline_at || new Date(row.deadline_at).getTime() > nowMs) {
      throw new ApprovalError("OWNER_WINDOW_NOT_EXPIRED", "The five-hour Owner window has not elapsed.", 409);
    }

    let finalDecision = decision;
    let finalSummary = String(summary ?? "HERMES delegated publishing decision.").slice(0, 1000);
    const finalReasons = [...reasonCodes];
    let policyVersion = null;

    if (finalDecision === "APPROVE") {
      const policy = row.delegated_policy_id ? await this.getPolicy(row.delegated_policy_id) : null;
      const authority = this.evaluatePolicyAuthority({
        policy,
        request: mapApproval(row),
        now: new Date(nowMs),
      });
      policyVersion = policy ? policy.policyVersion : null;
      if (!authority.permits) {
        finalDecision = "ESCALATE_PAUSE";
        finalReasons.push("POLICY_NOT_ACTIVE_AT_DECISION", ...authority.reasons);
        finalSummary =
          "Owner did not respond within five hours and no active delegated publishing policy permits execution. Request is ESCALATED_PAUSED awaiting explicit Owner decision; publishing stays unauthorized.";
      }
    }

    const authorized = finalDecision === "APPROVE";
    const status = authorized
      ? APPROVAL_STATUS.HERMES_APPROVED
      : finalDecision === "ESCALATE_PAUSE"
        ? APPROVAL_STATUS.ESCALATED_PAUSED
        : APPROVAL_STATUS.HERMES_REJECTED;
    const nowIso = new Date(nowMs).toISOString();

    row.status = status;
    row.hermes_decided_at = nowIso;
    row.hermes_decision = finalDecision;
    row.decision_reason_codes = [...finalReasons];
    row.decision_summary = finalSummary;
    row.evaluated_checks = evaluatedChecks ?? {};
    row.decision_evidence_hash = evidenceHash;
    row.publishing_authorized = authorized;
    row.authorization_expires_at = authorized
      ? new Date(nowMs + PUBLISHING_AUTHORIZATION_TTL_SECONDS * 1000).toISOString()
      : null;

    const decisions = this.state.decisionsByApproval.get(approvalId) ?? [];
    decisions.push({
      id: crypto.randomUUID(),
      approval_id: approvalId,
      actor: "HERMES",
      decision: finalDecision,
      reason_codes: [...finalReasons],
      summary: finalSummary,
      policy_id: row.delegated_policy_id,
      policy_version: policyVersion,
      evidence_hash: evidenceHash,
      evidence_refs: Array.isArray(evidenceRefs) ? evidenceRefs : [],
      decided_at: nowIso,
    });
    this.state.decisionsByApproval.set(approvalId, decisions);
    this.state.leasesByApproval.delete(approvalId);

    return {
      request: mapApproval({ ...row, server_now: nowIso }),
      decision: finalDecision,
      authorizationGranted: authorized,
    };
  }

  async releaseExpiredLease(approvalId) {
    const lease = this.state.leasesByApproval.get(approvalId);
    if (lease && new Date(lease.lease_expires_at).getTime() <= Date.now()) {
      this.state.leasesByApproval.delete(approvalId);
    }
    return true;
  }

  async listDecisions(approvalId) {
    const list = this.state.decisionsByApproval.get(approvalId) ?? [];
    return list.map((row) => ({
      id: row.id,
      approvalId: row.approval_id,
      actor: row.actor,
      decision: row.decision,
      reasonCodes: [...(row.reason_codes ?? [])],
      summary: row.summary,
      policyId: row.policy_id,
      policyVersion: row.policy_version === null ? null : Number(row.policy_version),
      evidenceHash: row.evidence_hash,
      evidenceRefs: row.evidence_refs ?? [],
      decidedAt: row.decided_at,
    }));
  }

  async verifyAuthorization({ approvalId, artifactSha256, destination }) {
    if (!approvalId) return { authorized: false, code: "APPROVAL_ID_REQUIRED" };
    const row = this.state.approvals.get(approvalId);
    if (!row) return { authorized: false, code: "APPROVAL_REQUEST_NOT_FOUND" };
    const nowMs = Date.now();
    const request = mapApproval({ ...row, server_now: new Date(nowMs).toISOString() });
    if (request.invalidatedAt || request.supersededBy) {
      return { authorized: false, code: "APPROVAL_REQUEST_SUPERSEDED" };
    }
    if (![APPROVAL_STATUS.OWNER_APPROVED, APPROVAL_STATUS.HERMES_APPROVED].includes(request.status)) {
      return { authorized: false, code: "NO_ACTIVE_APPROVAL", status: request.status };
    }
    if (request.publishingAuthorized !== true) {
      return { authorized: false, code: "PUBLISHING_NOT_AUTHORIZED" };
    }
    if (!request.authorizationExpiresAt || new Date(request.authorizationExpiresAt).getTime() <= nowMs) {
      return { authorized: false, code: "AUTHORIZATION_EXPIRED" };
    }
    if (typeof artifactSha256 !== "string" || artifactSha256 !== request.artifactSha256) {
      return { authorized: false, code: "ARTIFACT_HASH_MISMATCH" };
    }
    if (destination && !request.destinations.includes(String(destination).toLowerCase())) {
      return { authorized: false, code: "DESTINATION_NOT_AUTHORIZED" };
    }
    if (request.status === APPROVAL_STATUS.HERMES_APPROVED) {
      const policy = await this.getPolicy(request.delegatedPolicyId);
      const authority = this.evaluatePolicyAuthority({ policy, request, now: new Date(nowMs) });
      if (!authority.permits) {
        return { authorized: false, code: "DELEGATION_POLICY_NOT_ACTIVE", reasons: authority.reasons };
      }
    }
    return {
      authorized: true,
      code: "AUTHORIZED",
      approvalId,
      status: request.status,
      artifactSha256: request.artifactSha256,
      destination: destination ? String(destination).toLowerCase() : null,
      authorizationExpiresAt: request.authorizationExpiresAt,
      evidenceHash: request.decisionEvidenceHash,
    };
  }

  async invalidateRequest({ approvalId, reason }) {
    const row = this.state.approvals.get(approvalId);
    if (!row || row.invalidated_at) {
      throw new ApprovalError("APPROVAL_REQUEST_NOT_FOUND", "Unknown or already invalidated request.", 404);
    }
    row.invalidated_at = new Date().toISOString();
    row.invalidation_reason = String(reason ?? "ARTIFACT_OR_REQUEST_INVALIDATED").slice(0, 500);
    row.publishing_authorized = false;
    row.authorization_expires_at = null;
    return mapApproval({ ...row, server_now: new Date().toISOString() });
  }
}

export default DemoPublishingApprovalRepository;
