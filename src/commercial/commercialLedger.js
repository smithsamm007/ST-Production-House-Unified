/**
 * ST Production House — Commercial Operations & 9-Class Financial Ledger
 * (Blueprint §11, §19.2, Gap G2).
 *
 * Revenue Laws (§11.4):
 *   1. Revenue is recorded, never estimated as income.
 *   2. Every amount traces to a source record with date, currency, reference.
 *   3. Estimated and potential figures NEVER enter verified P&L totals.
 *   4. Disclosure is mandatory for affiliate and sponsored placements.
 *   5. Rights precede licensing (Rule 12).
 *   6. Rule 8/9 & Rule 15/17 hygiene: internal agent names & secrets rejected;
 *      explicit DTO allowlists on every serialized object.
 */

import { PRELOADED_AGENTS } from "../catalog/agents.js";

export const COMMERCIAL_STREAMS = Object.freeze([
  "platform_monetisation",
  "affiliate_marketing",
  "brand_collaboration",
  "brand_sponsorship",
  "ip_licensing",
]);

export const COMMERCIAL_PROGRAM_STATUSES = Object.freeze([
  "PROPOSED",
  "OWNER_APPROVED",
  "ACTIVE",
  "COMPLETED",
  "REJECTED",
  "ARCHIVED",
]);

export const LEDGER_ENTRY_CLASSES = Object.freeze([
  "estimated_revenue",
  "potential_revenue",
  "contracted_revenue",
  "earned_revenue",
  "verified_platform_revenue",
  "affiliate_commission",
  "received_payment",
  "operating_cost",
  "provider_cost",
]);

export const NON_ACTUAL_REVENUE_CLASSES = Object.freeze([
  "estimated_revenue",
  "potential_revenue",
]);

export const VERIFIED_REVENUE_CLASSES = Object.freeze([
  "earned_revenue",
  "verified_platform_revenue",
  "affiliate_commission",
]);

export const COST_CLASSES = Object.freeze([
  "operating_cost",
  "provider_cost",
]);

const STREAM_SET = new Set(COMMERCIAL_STREAMS);
const PROGRAM_STATUS_SET = new Set(COMMERCIAL_PROGRAM_STATUSES);
const ENTRY_CLASS_SET = new Set(LEDGER_ENTRY_CLASSES);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const IDEMPOTENCY_RE = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{2,119}$/;
const DIRECTOR_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,79}$/;
const CURRENCY_RE = /^[A-Z]{3}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const SHA256_RE = /^[0-9a-f]{64}$/;

const INTERNAL_AGENT_NAME_RE = new RegExp(
  `\\b(?:${PRELOADED_AGENTS.map(({ name }) => name.toLowerCase()).join("|")})\\b`,
  "i"
);
const SECRET_LIKE_RE =
  /(?:password|api[_ -]?key|bearer\s|vault:\/\/|opaque:\/\/|private[_ -]?key|access[_ -]?token|secret[_ -]?locator|ghp_[a-zA-Z0-9]+|sk-[a-zA-Z0-9]+)/i;

const PROGRAM_LEGAL_TRANSITIONS = Object.freeze({
  PROPOSED: new Set(["OWNER_APPROVED", "REJECTED", "ARCHIVED"]),
  OWNER_APPROVED: new Set(["ACTIVE", "REJECTED", "ARCHIVED"]),
  ACTIVE: new Set(["COMPLETED", "ARCHIVED"]),
  COMPLETED: new Set(["ARCHIVED"]),
  REJECTED: new Set(["ARCHIVED"]),
  ARCHIVED: new Set(),
});

function commercialError(code, httpStatus = 400) {
  const err = new Error(code);
  err.code = code;
  err.httpStatus = httpStatus;
  return err;
}

function isPlainObject(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function scanSafety(value, field) {
  if (value === null || value === undefined) return;
  if (typeof value === "string") {
    if (SECRET_LIKE_RE.test(value)) {
      throw commercialError(`COMMERCIAL_SECRET_REJECTED:${field}`, 422);
    }
    if (INTERNAL_AGENT_NAME_RE.test(value)) {
      throw commercialError(`COMMERCIAL_INTERNAL_NAME_REJECTED:${field}`, 422);
    }
    return;
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      scanSafety(value[i], `${field}[${i}]`);
    }
    return;
  }
  if (typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      if (SECRET_LIKE_RE.test(k)) {
        throw commercialError(`COMMERCIAL_SECRET_REJECTED:${field}`, 422);
      }
      scanSafety(v, `${field}.${k}`);
    }
  }
}

function cleanText(value, code, { min = 1, max = 200, field = "text", required = true } = {}) {
  if (value === undefined || value === null || value === "") {
    if (!required) return null;
    throw commercialError(code, 400);
  }
  if (typeof value !== "string") throw commercialError(code, 400);
  const clean = value.trim().replace(/\s+/g, " ");
  if (clean.length < min || clean.length > max) throw commercialError(code, 400);
  scanSafety(clean, field);
  return clean;
}

export function isValidCommercialUuid(id) {
  return typeof id === "string" && UUID_RE.test(id);
}

export function isValidDirectorId(id) {
  return typeof id === "string" && DIRECTOR_ID_RE.test(id.trim());
}

/** Validate per-Director commercial program intake payload. */
export function validateCommercialProgramInput(input) {
  if (!isPlainObject(input)) throw commercialError("COMMERCIAL_PAYLOAD_INVALID", 400);

  const allowed = new Set([
    "directorId",
    "idempotencyKey",
    "streamType",
    "title",
    "counterpartyName",
    "productIdentity",
    "promoteMainVideo",
    "disclosureText",
    "rightsVerified",
    "metadata",
  ]);
  for (const key of Object.keys(input)) {
    if (!allowed.has(key)) throw commercialError("COMMERCIAL_UNKNOWN_FIELD_REJECTED", 400);
  }

  if (!isValidDirectorId(input.directorId)) {
    throw commercialError("COMMERCIAL_DIRECTOR_ID_INVALID", 400);
  }
  const directorId = input.directorId.trim();

  if (typeof input.idempotencyKey !== "string" || !IDEMPOTENCY_RE.test(input.idempotencyKey.trim())) {
    throw commercialError("COMMERCIAL_IDEMPOTENCY_KEY_INVALID", 400);
  }
  const idempotencyKey = input.idempotencyKey.trim();
  scanSafety(idempotencyKey, "idempotencyKey");

  if (typeof input.streamType !== "string" || !STREAM_SET.has(input.streamType)) {
    throw commercialError("COMMERCIAL_STREAM_INVALID", 400);
  }

  const title = cleanText(input.title, "COMMERCIAL_TITLE_INVALID", {
    min: 2,
    max: 200,
    field: "title",
  });
  const counterpartyName = cleanText(input.counterpartyName, "COMMERCIAL_COUNTERPARTY_INVALID", {
    max: 160,
    field: "counterpartyName",
    required: false,
  });
  const productIdentity = cleanText(input.productIdentity, "COMMERCIAL_PRODUCT_IDENTITY_INVALID", {
    max: 160,
    field: "productIdentity",
    required: false,
  });

  if (input.promoteMainVideo !== undefined && typeof input.promoteMainVideo !== "boolean") {
    throw commercialError("COMMERCIAL_PROMOTE_MAIN_VIDEO_INVALID", 400);
  }
  // Rule 9: disabled unless explicitly opted in
  const promoteMainVideo = input.promoteMainVideo === true;

  const disclosureText = cleanText(input.disclosureText, "COMMERCIAL_DISCLOSURE_INVALID", {
    max: 500,
    field: "disclosureText",
    required: false,
  });

  if (input.rightsVerified !== undefined && typeof input.rightsVerified !== "boolean") {
    throw commercialError("COMMERCIAL_RIGHTS_FLAG_INVALID", 400);
  }
  const rightsVerified = input.rightsVerified === true;

  if (
    (input.streamType === "affiliate_marketing" || input.streamType === "brand_sponsorship") &&
    !disclosureText
  ) {
    throw commercialError("COMMERCIAL_DISCLOSURE_REQUIRED", 400);
  }

  if (input.streamType === "ip_licensing" && !rightsVerified) {
    throw commercialError("COMMERCIAL_RIGHTS_REQUIRED", 403);
  }

  let metadata = {};
  if (input.metadata !== undefined) {
    if (!isPlainObject(input.metadata)) throw commercialError("COMMERCIAL_METADATA_INVALID", 400);
    if (Buffer.byteLength(JSON.stringify(input.metadata), "utf8") > 4096) {
      throw commercialError("COMMERCIAL_METADATA_TOO_LARGE", 400);
    }
    scanSafety(input.metadata, "metadata");
    metadata = structuredClone(input.metadata);
  }

  return Object.freeze({
    directorId,
    idempotencyKey,
    streamType: input.streamType,
    title,
    counterpartyName,
    productIdentity,
    promoteMainVideo,
    disclosureText,
    rightsVerified,
    ownerApprovalRef: null,
    status: "PROPOSED",
    metadata,
  });
}

/** Validate commercial program status transition (Owner approval & rights enforced). */
export function validateCommercialProgramTransition(currentProgram, input) {
  if (!currentProgram || !PROGRAM_STATUS_SET.has(currentProgram.status)) {
    throw commercialError("COMMERCIAL_PROGRAM_NOT_FOUND", 404);
  }
  if (!isPlainObject(input)) throw commercialError("COMMERCIAL_PAYLOAD_INVALID", 400);

  const allowed = new Set(["targetStatus", "ownerApprovalRef", "rightsVerified"]);
  for (const key of Object.keys(input)) {
    if (!allowed.has(key)) throw commercialError("COMMERCIAL_UNKNOWN_FIELD_REJECTED", 400);
  }

  const targetStatus = input.targetStatus;
  if (typeof targetStatus !== "string" || !PROGRAM_STATUS_SET.has(targetStatus)) {
    throw commercialError("COMMERCIAL_STATUS_INVALID", 400);
  }
  const legal = PROGRAM_LEGAL_TRANSITIONS[currentProgram.status];
  if (!legal || !legal.has(targetStatus)) {
    throw commercialError("COMMERCIAL_TRANSITION_NOT_ALLOWED", 409);
  }

  const ownerApprovalRef =
    cleanText(input.ownerApprovalRef, "COMMERCIAL_OWNER_APPROVAL_INVALID", {
      max: 160,
      field: "ownerApprovalRef",
      required: false,
    }) ??
    currentProgram.ownerApprovalRef ??
    null;

  if (
    (targetStatus === "OWNER_APPROVED" ||
      targetStatus === "ACTIVE" ||
      targetStatus === "COMPLETED") &&
    !ownerApprovalRef
  ) {
    throw commercialError("OWNER_APPROVAL_REQUIRED", 403);
  }

  const rightsVerified =
    typeof input.rightsVerified === "boolean"
      ? input.rightsVerified
      : currentProgram.rightsVerified === true;

  if (
    currentProgram.streamType === "ip_licensing" &&
    (targetStatus === "OWNER_APPROVED" || targetStatus === "ACTIVE") &&
    !rightsVerified
  ) {
    throw commercialError("COMMERCIAL_RIGHTS_REQUIRED", 403);
  }

  return Object.freeze({
    fromStatus: currentProgram.status,
    toStatus: targetStatus,
    ownerApprovalRef,
    rightsVerified,
  });
}

/** Validate append-only 9-class financial ledger entry input. */
export function validateLedgerEntryInput(input) {
  if (!isPlainObject(input)) throw commercialError("COMMERCIAL_PAYLOAD_INVALID", 400);

  const allowed = new Set([
    "directorId",
    "programId",
    "idempotencyKey",
    "entryClass",
    "currency",
    "amountMinor",
    "occurredOn",
    "sourceReference",
    "artifactSha256",
    "releaseId",
    "disclosureVerified",
    "ownerApprovalRef",
    "notes",
  ]);
  for (const key of Object.keys(input)) {
    if (!allowed.has(key)) throw commercialError("COMMERCIAL_UNKNOWN_FIELD_REJECTED", 400);
  }

  if (!isValidDirectorId(input.directorId)) {
    throw commercialError("COMMERCIAL_DIRECTOR_ID_INVALID", 400);
  }
  const directorId = input.directorId.trim();

  let programId = null;
  if (input.programId !== undefined && input.programId !== null && input.programId !== "") {
    if (!isValidCommercialUuid(input.programId)) {
      throw commercialError("COMMERCIAL_PROGRAM_ID_INVALID", 400);
    }
    programId = input.programId;
  }

  if (typeof input.idempotencyKey !== "string" || !IDEMPOTENCY_RE.test(input.idempotencyKey.trim())) {
    throw commercialError("COMMERCIAL_IDEMPOTENCY_KEY_INVALID", 400);
  }
  const idempotencyKey = input.idempotencyKey.trim();
  scanSafety(idempotencyKey, "idempotencyKey");

  if (typeof input.entryClass !== "string" || !ENTRY_CLASS_SET.has(input.entryClass)) {
    throw commercialError("COMMERCIAL_ENTRY_CLASS_INVALID", 400);
  }

  if (typeof input.currency !== "string" || !CURRENCY_RE.test(input.currency.trim().toUpperCase())) {
    throw commercialError("COMMERCIAL_CURRENCY_INVALID", 400);
  }
  const currency = input.currency.trim().toUpperCase();

  if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0) {
    throw commercialError("COMMERCIAL_AMOUNT_MINOR_INVALID", 400);
  }

  if (typeof input.occurredOn !== "string" || !DATE_RE.test(input.occurredOn)) {
    throw commercialError("COMMERCIAL_OCCURRED_ON_INVALID", 400);
  }

  const sourceReference = cleanText(input.sourceReference, "COMMERCIAL_SOURCE_REFERENCE_REQUIRED", {
    min: 2,
    max: 160,
    field: "sourceReference",
  });

  let artifactSha256 = null;
  if (input.artifactSha256 !== undefined && input.artifactSha256 !== null && input.artifactSha256 !== "") {
    if (typeof input.artifactSha256 !== "string" || !SHA256_RE.test(input.artifactSha256)) {
      throw commercialError("COMMERCIAL_ARTIFACT_SHA_INVALID", 400);
    }
    artifactSha256 = input.artifactSha256;
  }

  const releaseId = cleanText(input.releaseId, "COMMERCIAL_RELEASE_ID_INVALID", {
    max: 80,
    field: "releaseId",
    required: false,
  });

  if (input.disclosureVerified !== undefined && typeof input.disclosureVerified !== "boolean") {
    throw commercialError("COMMERCIAL_DISCLOSURE_VERIFIED_INVALID", 400);
  }
  const disclosureVerified = input.disclosureVerified === true;

  const ownerApprovalRef = cleanText(input.ownerApprovalRef, "COMMERCIAL_OWNER_APPROVAL_INVALID", {
    max: 160,
    field: "ownerApprovalRef",
    required: false,
  });

  const notes = cleanText(input.notes, "COMMERCIAL_NOTES_INVALID", {
    max: 500,
    field: "notes",
    required: false,
  });

  if (input.entryClass === "affiliate_commission") {
    if (!artifactSha256) throw commercialError("COMMERCIAL_AFFILIATE_ARTIFACT_REQUIRED", 400);
    if (!disclosureVerified) throw commercialError("COMMERCIAL_DISCLOSURE_REQUIRED", 400);
  }

  if (input.entryClass === "contracted_revenue" && !ownerApprovalRef) {
    throw commercialError("OWNER_APPROVAL_REQUIRED", 403);
  }

  return Object.freeze({
    directorId,
    programId,
    idempotencyKey,
    entryClass: input.entryClass,
    currency,
    amountMinor: input.amountMinor,
    occurredOn: input.occurredOn,
    sourceReference,
    artifactSha256,
    releaseId,
    disclosureVerified,
    ownerApprovalRef,
    notes,
  });
}

/**
 * Aggregate 9-class financial report per currency.
 * Guarantee (Blueprint §11.3 & §11.4): `estimated_revenue` and
 * `potential_revenue` NEVER enter verified P&L calculations.
 */
export function summarizeFinancialLedger(entries = []) {
  const byCurrency = new Map();

  const emptyBuckets = () => {
    const classes = {};
    for (const cls of LEDGER_ENTRY_CLASSES) classes[cls] = 0;
    return classes;
  };

  for (const row of entries) {
    const dto = toSafeLedgerEntryDto(row);
    if (!dto) continue;
    const currency = dto.currency;
    if (!byCurrency.has(currency)) {
      byCurrency.set(currency, emptyBuckets());
    }
    const buckets = byCurrency.get(currency);
    buckets[dto.entryClass] += dto.amountMinor;
  }

  const currencies = {};
  for (const [currency, c] of [...byCurrency.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const totalCostsMinor = c.operating_cost + c.provider_cost;
    // Cash-settled profit & loss: received payments minus incurred costs
    const cashProfitLossMinor = c.received_payment - totalCostsMinor;
    // Non-actual pipeline kept strictly separated & labelled excluded
    const nonActualPipelineMinor = c.estimated_revenue + c.potential_revenue;

    currencies[currency] = {
      currency,
      classes: { ...c },
      actualVerified: {
        earnedRevenueMinor: c.earned_revenue,
        verifiedPlatformRevenueMinor: c.verified_platform_revenue,
        affiliateCommissionMinor: c.affiliate_commission,
        receivedPaymentMinor: c.received_payment,
        contractedRevenueMinor: c.contracted_revenue,
        operatingCostMinor: c.operating_cost,
        providerCostMinor: c.provider_cost,
        totalCostsMinor,
        cashProfitLossMinor,
      },
      nonActualExcludedFromPnl: {
        excludedFromPnl: true,
        estimatedRevenueMinor: c.estimated_revenue,
        potentialRevenueMinor: c.potential_revenue,
        totalNonActualMinor: nonActualPipelineMinor,
      },
    };
  }

  return {
    reportingRule: "Blueprint_11_3_Nine_Class_Strict_Separation",
    estimatedExcludedFromPnl: true,
    currencies,
  };
}

/** Rule 17 strict safe DTO allowlist for commercial programs. */
export function toSafeCommercialProgramDto(row) {
  if (!row) return null;
  return {
    id: String(row.id),
    directorId: String(row.directorId ?? row.director_id),
    streamType: String(row.streamType ?? row.stream_type),
    title: String(row.title),
    counterpartyName: row.counterpartyName ?? row.counterparty_name ?? null,
    productIdentity: row.productIdentity ?? row.product_identity ?? null,
    promoteMainVideo: Boolean(row.promoteMainVideo ?? row.promote_main_video),
    disclosureText: row.disclosureText ?? row.disclosure_text ?? null,
    rightsVerified: Boolean(row.rightsVerified ?? row.rights_verified),
    ownerApprovalRef: row.ownerApprovalRef ?? row.owner_approval_ref ?? null,
    status: String(row.status),
    metadata: row.metadata ?? {},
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

/** Rule 17 strict safe DTO allowlist for commercial ledger entries. */
export function toSafeLedgerEntryDto(row) {
  if (!row) return null;
  const occurred = row.occurredOn ?? row.occurred_on;
  return {
    id: String(row.id),
    directorId: String(row.directorId ?? row.director_id),
    programId: row.programId ?? row.program_id ?? null,
    entryClass: String(row.entryClass ?? row.entry_class),
    currency: String(row.currency),
    amountMinor: Number(row.amountMinor ?? row.amount_minor ?? 0),
    occurredOn:
      occurred instanceof Date
        ? occurred.toISOString().slice(0, 10)
        : String(occurred).slice(0, 10),
    sourceReference: String(row.sourceReference ?? row.source_reference),
    artifactSha256: row.artifactSha256 ?? row.artifact_sha256 ?? null,
    releaseId: row.releaseId ?? row.release_id ?? null,
    disclosureVerified: Boolean(row.disclosureVerified ?? row.disclosure_verified),
    ownerApprovalRef: row.ownerApprovalRef ?? row.owner_approval_ref ?? null,
    notes: row.notes ?? null,
    createdAt:
      row.createdAt instanceof Date
        ? row.createdAt.toISOString()
        : row.created_at instanceof Date
        ? row.created_at.toISOString()
        : String(row.createdAt ?? row.created_at ?? ""),
  };
}
