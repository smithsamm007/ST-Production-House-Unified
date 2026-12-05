/**
 * ST Production House — HERMES -> ECC Durable Engineering Request Queue Contract
 * (Blueprint §19.5 & Gap Register G11).
 *
 * Enforces:
 *   - Request metadata: requestingDomain, motivationEvidence, affectedSystems,
 *     acceptanceTest, authorityClass, priority, and idempotencyKey.
 *   - Authority boundary: 'owner_reserved' requests fail closed before execution
 *     unless an explicit ownerApprovalRef is bound.
 *   - Fail-closed closure: transition to CLOSED_VERIFIED is refused unless
 *     structured closureEvidence verifies outcome === 'PASS' with a concrete
 *     verificationCommand and artifactRef.
 *   - Rule 15 & Rule 17 hygiene: internal agent names (loaded dynamically from
 *     PRELOADED_AGENTS) and secret-shaped values are rejected, and all DTOs use
 *     strict field allowlists.
 */

import { PRELOADED_AGENTS } from "../catalog/agents.js";

export const ECC_REQUEST_DOMAINS = Object.freeze([
  "production",
  "media",
  "publishing",
  "analytics",
  "commercial",
  "security",
  "reliability",
  "director_ops",
  "owner_console",
]);

export const ECC_AUTHORITY_CLASSES = Object.freeze([
  "ecc_engineering",
  "hermes_operational",
  "owner_reserved",
]);

export const ECC_PRIORITIES = Object.freeze(["critical", "high", "normal", "low"]);

export const ECC_REQUEST_STATUSES = Object.freeze([
  "SUBMITTED",
  "TRIAGED",
  "IN_PROGRESS",
  "BLOCKED",
  "CLOSED_VERIFIED",
  "REJECTED",
]);

export const ECC_EVENT_ACTIONS = Object.freeze([
  "SUBMITTED",
  "TRIAGED",
  "STARTED",
  "BLOCKED",
  "CLOSED_VERIFIED",
  "REJECTED",
]);

export const ECC_ACTOR_ROLES = Object.freeze(["HERMES", "ECC", "OWNER"]);

const DOMAIN_SET = new Set(ECC_REQUEST_DOMAINS);
const AUTHORITY_SET = new Set(ECC_AUTHORITY_CLASSES);
const PRIORITY_SET = new Set(ECC_PRIORITIES);
const STATUS_SET = new Set(ECC_REQUEST_STATUSES);
const ACTOR_SET = new Set(ECC_ACTOR_ROLES);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const IDEMPOTENCY_RE = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{2,119}$/;
const SYSTEM_RE = /^[a-zA-Z0-9][a-zA-Z0-9._:/-]{1,79}$/;

const INTERNAL_AGENT_NAME_RE = new RegExp(
  `\\b(?:${PRELOADED_AGENTS.map(({ name }) => name.toLowerCase()).join("|")})\\b`,
  "i"
);
const SECRET_LIKE_RE =
  /(?:password|api[_ -]?key|bearer\s|vault:\/\/|opaque:\/\/|private[_ -]?key|access[_ -]?token|secret[_ -]?locator|ghp_[a-zA-Z0-9]+|sk-[a-zA-Z0-9]+)/i;

const TERMINAL_STATUSES = new Set(["CLOSED_VERIFIED", "REJECTED"]);

const LEGAL_TRANSITIONS = Object.freeze({
  SUBMITTED: new Set(["TRIAGED", "IN_PROGRESS", "BLOCKED", "REJECTED"]),
  TRIAGED: new Set(["IN_PROGRESS", "BLOCKED", "REJECTED"]),
  IN_PROGRESS: new Set(["BLOCKED", "CLOSED_VERIFIED", "REJECTED"]),
  BLOCKED: new Set(["TRIAGED", "IN_PROGRESS", "REJECTED"]),
  CLOSED_VERIFIED: new Set(),
  REJECTED: new Set(),
});

function eccError(code, httpStatus = 400) {
  const error = new Error(code);
  error.code = code;
  error.httpStatus = httpStatus;
  return error;
}

function isPlainObject(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function scanValueForSafety(value, fieldLabel) {
  if (value === null || value === undefined) return;
  if (typeof value === "string") {
    if (SECRET_LIKE_RE.test(value)) {
      throw eccError(`ECC_SECRET_REJECTED:${fieldLabel}`, 422);
    }
    if (INTERNAL_AGENT_NAME_RE.test(value)) {
      throw eccError(`ECC_INTERNAL_NAME_REJECTED:${fieldLabel}`, 422);
    }
    return;
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      scanValueForSafety(value[i], `${fieldLabel}[${i}]`);
    }
    return;
  }
  if (typeof value === "object") {
    for (const [key, nested] of Object.entries(value)) {
      if (SECRET_LIKE_RE.test(key)) {
        throw eccError(`ECC_SECRET_REJECTED:${fieldLabel}`, 422);
      }
      scanValueForSafety(nested, `${fieldLabel}.${key}`);
    }
  }
}

function cleanRequiredText(value, code, { min = 1, max = 500, field = "text" } = {}) {
  if (typeof value !== "string") throw eccError(code, 400);
  const normalized = value.trim().replace(/\s+/g, " ");
  if (normalized.length < min || normalized.length > max) {
    throw eccError(code, 400);
  }
  scanValueForSafety(normalized, field);
  return normalized;
}

function cleanOptionalText(value, code, { max = 500, field = "text" } = {}) {
  if (value === undefined || value === null || value === "") return null;
  return cleanRequiredText(value, code, { min: 1, max, field });
}

export function isValidUuid(id) {
  return typeof id === "string" && UUID_RE.test(id);
}

/**
 * Validate HERMES -> ECC engineering request submission payload.
 */
export function validateEngineeringRequestInput(input) {
  if (!isPlainObject(input)) throw eccError("ECC_PAYLOAD_INVALID", 400);

  const allowed = new Set([
    "idempotencyKey",
    "requestingDomain",
    "title",
    "motivationEvidence",
    "affectedSystems",
    "acceptanceTest",
    "authorityClass",
    "ownerApprovalRef",
    "priority",
  ]);
  for (const key of Object.keys(input)) {
    if (!allowed.has(key)) throw eccError("ECC_UNKNOWN_FIELD_REJECTED", 400);
  }

  if (typeof input.idempotencyKey !== "string" || !IDEMPOTENCY_RE.test(input.idempotencyKey.trim())) {
    throw eccError("ECC_IDEMPOTENCY_KEY_INVALID", 400);
  }
  const idempotencyKey = input.idempotencyKey.trim();
  scanValueForSafety(idempotencyKey, "idempotencyKey");

  if (typeof input.requestingDomain !== "string" || !DOMAIN_SET.has(input.requestingDomain)) {
    throw eccError("ECC_DOMAIN_INVALID", 400);
  }

  const title = cleanRequiredText(input.title, "ECC_TITLE_INVALID", {
    min: 3,
    max: 200,
    field: "title",
  });

  if (!isPlainObject(input.motivationEvidence) || Object.keys(input.motivationEvidence).length === 0) {
    throw eccError("ECC_MOTIVATION_EVIDENCE_REQUIRED", 400);
  }
  const motivationSerialized = JSON.stringify(input.motivationEvidence);
  if (Buffer.byteLength(motivationSerialized, "utf8") > 4096) {
    throw eccError("ECC_MOTIVATION_EVIDENCE_TOO_LARGE", 400);
  }
  scanValueForSafety(input.motivationEvidence, "motivationEvidence");

  if (
    !Array.isArray(input.affectedSystems) ||
    input.affectedSystems.length === 0 ||
    input.affectedSystems.length > 20
  ) {
    throw eccError("ECC_AFFECTED_SYSTEMS_REQUIRED", 400);
  }
  const affectedSystems = [];
  const seenSystems = new Set();
  for (const rawSys of input.affectedSystems) {
    if (typeof rawSys !== "string" || !SYSTEM_RE.test(rawSys.trim())) {
      throw eccError("ECC_AFFECTED_SYSTEM_INVALID", 400);
    }
    const cleanSys = rawSys.trim();
    scanValueForSafety(cleanSys, "affectedSystems");
    if (!seenSystems.has(cleanSys)) {
      seenSystems.add(cleanSys);
      affectedSystems.push(cleanSys);
    }
  }

  const acceptanceTest = cleanRequiredText(input.acceptanceTest, "ECC_ACCEPTANCE_TEST_REQUIRED", {
    min: 5,
    max: 500,
    field: "acceptanceTest",
  });

  if (typeof input.authorityClass !== "string" || !AUTHORITY_SET.has(input.authorityClass)) {
    throw eccError("ECC_AUTHORITY_CLASS_INVALID", 400);
  }

  const ownerApprovalRef = cleanOptionalText(
    input.ownerApprovalRef,
    "ECC_OWNER_APPROVAL_REF_INVALID",
    { max: 160, field: "ownerApprovalRef" }
  );

  const priority =
    input.priority === undefined ? "normal" : String(input.priority);
  if (!PRIORITY_SET.has(priority)) {
    throw eccError("ECC_PRIORITY_INVALID", 400);
  }

  return Object.freeze({
    idempotencyKey,
    requestingDomain: input.requestingDomain,
    title,
    motivationEvidence: structuredClone(input.motivationEvidence),
    affectedSystems,
    acceptanceTest,
    authorityClass: input.authorityClass,
    ownerApprovalRef,
    priority,
    initialStatus: "SUBMITTED",
  });
}

/**
 * Validate ECC triage / state transition input against current request state.
 */
export function validateTriageTransition(currentRequest, input) {
  if (!currentRequest || !STATUS_SET.has(currentRequest.status)) {
    throw eccError("ECC_REQUEST_NOT_FOUND", 404);
  }
  if (!isPlainObject(input)) throw eccError("ECC_PAYLOAD_INVALID", 400);

  const allowed = new Set([
    "targetStatus",
    "actorRole",
    "triageNote",
    "blockerReason",
    "ownerApprovalRef",
  ]);
  for (const key of Object.keys(input)) {
    if (!allowed.has(key)) throw eccError("ECC_UNKNOWN_FIELD_REJECTED", 400);
  }

  const targetStatus = input.targetStatus;
  if (typeof targetStatus !== "string" || targetStatus === "CLOSED_VERIFIED") {
    throw eccError("ECC_TRIAGE_STATUS_INVALID", 400);
  }
  if (TERMINAL_STATUSES.has(currentRequest.status)) {
    throw eccError("ECC_REQUEST_TERMINAL", 409);
  }
  const legal = LEGAL_TRANSITIONS[currentRequest.status];
  if (!legal || !legal.has(targetStatus)) {
    throw eccError("ECC_TRANSITION_NOT_ALLOWED", 409);
  }

  const actorRole = input.actorRole ?? "ECC";
  if (!ACTOR_SET.has(actorRole)) {
    throw eccError("ECC_ACTOR_ROLE_INVALID", 400);
  }

  const triageNote = cleanOptionalText(input.triageNote, "ECC_TRIAGE_NOTE_INVALID", {
    max: 1000,
    field: "triageNote",
  });
  const blockerReason = cleanOptionalText(input.blockerReason, "ECC_BLOCKER_REASON_INVALID", {
    max: 500,
    field: "blockerReason",
  });
  const ownerApprovalRef =
    cleanOptionalText(input.ownerApprovalRef, "ECC_OWNER_APPROVAL_REF_INVALID", {
      max: 160,
      field: "ownerApprovalRef",
    }) ?? currentRequest.ownerApprovalRef ?? null;

  if (targetStatus === "BLOCKED" && !blockerReason) {
    throw eccError("ECC_BLOCKER_REASON_REQUIRED", 400);
  }
  if (targetStatus === "REJECTED" && !triageNote) {
    throw eccError("ECC_REJECTION_REASON_REQUIRED", 400);
  }
  if (
    targetStatus === "IN_PROGRESS" &&
    currentRequest.authorityClass === "owner_reserved" &&
    !ownerApprovalRef
  ) {
    throw eccError("OWNER_AUTHORIZATION_REQUIRED", 403);
  }

  const action =
    targetStatus === "IN_PROGRESS"
      ? "STARTED"
      : targetStatus === "BLOCKED"
      ? "BLOCKED"
      : targetStatus === "REJECTED"
      ? "REJECTED"
      : "TRIAGED";

  return Object.freeze({
    fromStatus: currentRequest.status,
    toStatus: targetStatus,
    action,
    actorRole,
    triageNote,
    blockerReason: targetStatus === "BLOCKED" ? blockerReason : null,
    ownerApprovalRef,
  });
}

/**
 * Validate evidence-backed closure of an ECC engineering request.
 * Closure refuses empty, failing, or unverified evidence (Blueprint §19.5).
 */
export function validateClosureInput(currentRequest, input) {
  if (!currentRequest || !STATUS_SET.has(currentRequest.status)) {
    throw eccError("ECC_REQUEST_NOT_FOUND", 404);
  }
  if (!isPlainObject(input)) throw eccError("ECC_PAYLOAD_INVALID", 400);

  const allowed = new Set(["closureEvidence", "triageNote", "actorRole"]);
  for (const key of Object.keys(input)) {
    if (!allowed.has(key)) throw eccError("ECC_UNKNOWN_FIELD_REJECTED", 400);
  }

  if (TERMINAL_STATUSES.has(currentRequest.status)) {
    throw eccError("ECC_REQUEST_TERMINAL", 409);
  }
  if (currentRequest.status !== "IN_PROGRESS" && currentRequest.status !== "TRIAGED") {
    throw eccError("ECC_CLOSURE_REQUIRES_ACTIVE_WORK", 409);
  }

  const ev = input.closureEvidence;
  if (!isPlainObject(ev)) {
    throw eccError("ECC_CLOSURE_EVIDENCE_REQUIRED", 400);
  }
  const verificationCommand = cleanRequiredText(
    ev.verificationCommand,
    "ECC_CLOSURE_COMMAND_REQUIRED",
    { min: 3, max: 300, field: "closureEvidence.verificationCommand" }
  );
  if (ev.outcome !== "PASS") {
    throw eccError("ECC_CLOSURE_OUTCOME_MUST_PASS", 400);
  }
  const artifactRef = cleanRequiredText(ev.artifactRef, "ECC_CLOSURE_ARTIFACT_REF_REQUIRED", {
    min: 3,
    max: 300,
    field: "closureEvidence.artifactRef",
  });
  scanValueForSafety(ev, "closureEvidence");

  const actorRole = input.actorRole ?? "ECC";
  if (!ACTOR_SET.has(actorRole) || actorRole === "HERMES") {
    throw eccError("ECC_CLOSURE_REQUIRES_ECC_OR_OWNER", 403);
  }
  const triageNote = cleanOptionalText(input.triageNote, "ECC_TRIAGE_NOTE_INVALID", {
    max: 1000,
    field: "triageNote",
  });

  return Object.freeze({
    fromStatus: currentRequest.status,
    toStatus: "CLOSED_VERIFIED",
    action: "CLOSED_VERIFIED",
    actorRole,
    triageNote,
    closureEvidence: Object.freeze({
      verificationCommand,
      outcome: "PASS",
      artifactRef,
      notes: typeof ev.notes === "string" ? ev.notes.trim().slice(0, 500) : null,
    }),
  });
}

/** Rule 17 strict safe DTO allowlist for engineering request rows. */
export function toSafeEngineeringRequestDto(row) {
  if (!row) return null;
  return {
    id: String(row.id),
    requestNumber: Number(row.requestNumber ?? row.request_number ?? 0),
    requestingDomain: String(row.requestingDomain ?? row.requesting_domain),
    title: String(row.title),
    motivationEvidence: row.motivationEvidence ?? row.motivation_evidence ?? {},
    affectedSystems: Array.isArray(row.affectedSystems ?? row.affected_systems)
      ? [...(row.affectedSystems ?? row.affected_systems)].map(String)
      : [],
    acceptanceTest: String(row.acceptanceTest ?? row.acceptance_test),
    authorityClass: String(row.authorityClass ?? row.authority_class),
    ownerApprovalRef: row.ownerApprovalRef ?? row.owner_approval_ref ?? null,
    priority: String(row.priority ?? "normal"),
    status: String(row.status),
    triageNote: row.triageNote ?? row.triage_note ?? null,
    triageActor: row.triageActor ?? row.triage_actor ?? null,
    blockerReason: row.blockerReason ?? row.blocker_reason ?? null,
    closureEvidence: row.closureEvidence ?? row.closure_evidence ?? null,
    closedAt:
      row.closedAt instanceof Date
        ? row.closedAt.toISOString()
        : row.closed_at instanceof Date
        ? row.closed_at.toISOString()
        : row.closedAt ?? row.closed_at ?? null,
    createdAt:
      row.createdAt instanceof Date
        ? row.createdAt.toISOString()
        : row.created_at instanceof Date
        ? row.created_at.toISOString()
        : String(row.createdAt ?? row.created_at ?? ""),
    updatedAt:
      row.updatedAt instanceof Date
        ? row.updatedAt.toISOString()
        : row.updated_at instanceof Date
        ? row.updated_at.toISOString()
        : String(row.updatedAt ?? row.updated_at ?? ""),
  };
}

/** Rule 17 strict safe DTO allowlist for append-only queue audit events. */
export function toSafeEngineeringEventDto(row) {
  if (!row) return null;
  return {
    id: String(row.id),
    requestId: String(row.requestId ?? row.request_id),
    action: String(row.action),
    fromStatus: row.fromStatus ?? row.from_status ?? null,
    toStatus: String(row.toStatus ?? row.to_status),
    actorRole: String(row.actorRole ?? row.actor_role),
    detail: row.detail ?? {},
    createdAt:
      row.createdAt instanceof Date
        ? row.createdAt.toISOString()
        : row.created_at instanceof Date
        ? row.created_at.toISOString()
        : String(row.createdAt ?? row.created_at ?? ""),
  };
}
