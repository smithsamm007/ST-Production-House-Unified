import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import request from "supertest";
import {
  COMMERCIAL_STREAMS,
  LEDGER_ENTRY_CLASSES,
  NON_ACTUAL_REVENUE_CLASSES,
  validateCommercialProgramInput,
  validateCommercialProgramTransition,
  validateLedgerEntryInput,
  summarizeFinancialLedger,
  toSafeCommercialProgramDto,
  toSafeLedgerEntryDto,
} from "../src/commercial/commercialLedger.js";
import { InMemoryCommercialRepository } from "../src/commercial/postgresCommercialRepository.js";
import { createCommercialRouter } from "../src/api/commercialRouter.js";
import { PRELOADED_AGENTS } from "../src/catalog/agents.js";

const SAMPLE_SHA = "a".repeat(64);

function validProgramPayload(overrides = {}) {
  return {
    directorId: "dir-chronicle-01",
    idempotencyKey: "prog-sponsor-001",
    streamType: "brand_sponsorship",
    title: "Q4 Episode Sponsorship Campaign",
    counterpartyName: "Acme Publishing",
    productIdentity: "acme-studio-notebook",
    promoteMainVideo: false,
    disclosureText: "Paid partnership. #ad",
    rightsVerified: true,
    ...overrides,
  };
}

function validLedgerPayload(overrides = {}) {
  return {
    directorId: "dir-chronicle-01",
    idempotencyKey: "entry-001",
    entryClass: "received_payment",
    currency: "USD",
    amountMinor: 50000,
    occurredOn: "2026-12-04",
    sourceReference: "INV-2026-1204-01",
    ...overrides,
  };
}

test("commercialLedger enforces 5 streams and 9 financial reporting classes (Blueprint §11)", () => {
  assert.equal(COMMERCIAL_STREAMS.length, 5);
  assert.equal(LEDGER_ENTRY_CLASSES.length, 9);
  assert.deepEqual(NON_ACTUAL_REVENUE_CLASSES, ["estimated_revenue", "potential_revenue"]);
});

test("validateCommercialProgramInput enforces disclosure, rights, Rule 9 default, Rule 15, Rule 17", () => {
  const sampleAgent = PRELOADED_AGENTS[0].name;

  assert.throws(
    () =>
      validateCommercialProgramInput(
        validProgramPayload({ title: `Sponsor campaign for ${sampleAgent}` })
      ),
    /COMMERCIAL_INTERNAL_NAME_REJECTED/
  );
  assert.throws(
    () =>
      validateCommercialProgramInput(
        validProgramPayload({ metadata: { key: "vault://secrets/sponsor" } })
      ),
    /COMMERCIAL_SECRET_REJECTED/
  );
  assert.throws(
    () =>
      validateCommercialProgramInput(
        validProgramPayload({ streamType: "affiliate_marketing", disclosureText: null })
      ),
    /COMMERCIAL_DISCLOSURE_REQUIRED/
  );
  assert.throws(
    () =>
      validateCommercialProgramInput(
        validProgramPayload({ streamType: "ip_licensing", rightsVerified: false })
      ),
    (err) => err.code === "COMMERCIAL_RIGHTS_REQUIRED" && err.httpStatus === 403
  );

  // Rule 9: promoteMainVideo defaults to false unless explicitly enabled
  const defaulted = validateCommercialProgramInput({
    directorId: "dir-01",
    idempotencyKey: "prog-mon-01",
    streamType: "platform_monetisation",
    title: "YouTube Partner Monetisation",
  });
  assert.equal(defaulted.promoteMainVideo, false);
});

test("validateCommercialProgramTransition blocks approval/activation without Owner approval", () => {
  const current = toSafeCommercialProgramDto({
    id: "11111111-1111-4111-8111-111111111111",
    director_id: "dir-01",
    stream_type: "brand_collaboration",
    title: "Merch collab",
    promote_main_video: false,
    rights_verified: true,
    status: "PROPOSED",
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  });

  assert.throws(
    () => validateCommercialProgramTransition(current, { targetStatus: "OWNER_APPROVED" }),
    (err) => err.code === "OWNER_APPROVAL_REQUIRED" && err.httpStatus === 403
  );

  const approved = validateCommercialProgramTransition(current, {
    targetStatus: "OWNER_APPROVED",
    ownerApprovalRef: "OWNER-COMM-2026-01",
  });
  assert.equal(approved.toStatus, "OWNER_APPROVED");
});

test("validateLedgerEntryInput enforces artifact binding, disclosure, approval, and traceability", () => {
  assert.throws(
    () =>
      validateLedgerEntryInput(
        validLedgerPayload({ entryClass: "affiliate_commission", disclosureVerified: true })
      ),
    /COMMERCIAL_AFFILIATE_ARTIFACT_REQUIRED/
  );
  assert.throws(
    () =>
      validateLedgerEntryInput(
        validLedgerPayload({
          entryClass: "affiliate_commission",
          artifactSha256: SAMPLE_SHA,
          disclosureVerified: false,
        })
      ),
    /COMMERCIAL_DISCLOSURE_REQUIRED/
  );
  assert.throws(
    () =>
      validateLedgerEntryInput(
        validLedgerPayload({ entryClass: "contracted_revenue", ownerApprovalRef: null })
      ),
    (err) => err.code === "OWNER_APPROVAL_REQUIRED" && err.httpStatus === 403
  );
});

test("summarizeFinancialLedger separates all 9 classes and never mixes estimated/potential into verified P&L", () => {
  const summary = summarizeFinancialLedger([
    validLedgerPayload({ entryClass: "estimated_revenue", amountMinor: 9_999_999 }),
    validLedgerPayload({ entryClass: "potential_revenue", amountMinor: 5_000_000 }),
    validLedgerPayload({ entryClass: "contracted_revenue", amountMinor: 200_000, ownerApprovalRef: "OK" }),
    validLedgerPayload({ entryClass: "earned_revenue", amountMinor: 150_000 }),
    validLedgerPayload({ entryClass: "verified_platform_revenue", amountMinor: 40_000 }),
    validLedgerPayload({
      entryClass: "affiliate_commission",
      amountMinor: 10_000,
      artifactSha256: SAMPLE_SHA,
      disclosureVerified: true,
    }),
    validLedgerPayload({ entryClass: "received_payment", amountMinor: 120_000 }),
    validLedgerPayload({ entryClass: "operating_cost", amountMinor: 30_000 }),
    validLedgerPayload({ entryClass: "provider_cost", amountMinor: 20_000 }),
  ]);

  assert.equal(summary.estimatedExcludedFromPnl, true);
  const usd = summary.currencies.USD;
  assert.equal(usd.actualVerified.receivedPaymentMinor, 120_000);
  assert.equal(usd.actualVerified.totalCostsMinor, 50_000);
  // P&L = received_payment (120_000) - (operating_cost 30_000 + provider_cost 20_000) = 70_000
  // Estimated (9_999_999) and Potential (5_000_000) MUST NOT contaminate P&L.
  assert.equal(usd.actualVerified.cashProfitLossMinor, 70_000);
  assert.equal(usd.nonActualExcludedFromPnl.excludedFromPnl, true);
  assert.equal(usd.nonActualExcludedFromPnl.totalNonActualMinor, 14_999_999);
});

test("DTO serializers strip ownerId and secret fields (Rule 17)", () => {
  const entry = toSafeLedgerEntryDto({
    id: "11111111-1111-4111-8111-111111111111",
    owner_id: "owner-hidden",
    director_id: "dir-01",
    entry_class: "received_payment",
    currency: "USD",
    amount_minor: 1000,
    occurred_on: "2026-12-04",
    source_reference: "REF-1",
    created_at: "2026-12-04T00:00:00.000Z",
  });
  assert.equal("owner_id" in entry, false);
});

test("createCommercialRouter enforces auth, CSRF, 503 degradation, idempotency, Director isolation, and P&L separation", async () => {
  const repo = new InMemoryCommercialRepository();
  const auditEvents = [];

  const mount = (customRepo = repo) => {
    const app = express();
    app.use((req, _res, next) => {
      if (req.headers["x-test-owner"]) req.owner = { id: String(req.headers["x-test-owner"]) };
      next();
    });
    app.use(
      "/api/commercial",
      createCommercialRouter({
        repository: customRepo,
        verifyCsrf: async (req) => req.headers["x-csrf-token"] === "valid-csrf",
        recordAuditEvent: async (ownerId, action, detail) => {
          auditEvents.push({ ownerId, action, detail });
        },
      })
    );
    return app;
  };

  const app = mount();

  assert.equal((await request(app).get("/api/commercial/summary")).status, 401);
  assert.equal(
    (await request(mount(null)).get("/api/commercial/summary").set("x-test-owner", "owner-1")).status,
    503
  );
  assert.equal(
    (
      await request(app)
        .post("/api/commercial/programs")
        .set("x-test-owner", "owner-1")
        .send(validProgramPayload())
    ).status,
    403
  );

  // Create program -> 201 + idempotent replay -> 200
  const progRes = await request(app)
    .post("/api/commercial/programs")
    .set("x-test-owner", "owner-1")
    .set("x-csrf-token", "valid-csrf")
    .send(validProgramPayload());
  assert.equal(progRes.status, 201);
  const programId = progRes.body.program.id;

  const progReplay = await request(app)
    .post("/api/commercial/programs")
    .set("x-test-owner", "owner-1")
    .set("x-csrf-token", "valid-csrf")
    .send(validProgramPayload());
  assert.equal(progReplay.status, 200);
  assert.equal(progReplay.body.deduplicated, true);

  // Owner approval required to activate
  const blockedApprove = await request(app)
    .post(`/api/commercial/programs/${programId}/status`)
    .set("x-test-owner", "owner-1")
    .set("x-csrf-token", "valid-csrf")
    .send({ targetStatus: "OWNER_APPROVED" });
  assert.equal(blockedApprove.status, 403);

  const approved = await request(app)
    .post(`/api/commercial/programs/${programId}/status`)
    .set("x-test-owner", "owner-1")
    .set("x-csrf-token", "valid-csrf")
    .send({ targetStatus: "OWNER_APPROVED", ownerApprovalRef: "OWNER-REF-44" });
  assert.equal(approved.status, 200);
  assert.equal(approved.body.program.status, "OWNER_APPROVED");

  // Record estimated + received + operating_cost for Director 1
  await request(app)
    .post("/api/commercial/ledger")
    .set("x-test-owner", "owner-1")
    .set("x-csrf-token", "valid-csrf")
    .send(
      validLedgerPayload({
        programId,
        idempotencyKey: "est-1",
        entryClass: "estimated_revenue",
        amountMinor: 500000,
        sourceReference: "MODEL-FORECAST-Q4",
      })
    );

  await request(app)
    .post("/api/commercial/ledger")
    .set("x-test-owner", "owner-1")
    .set("x-csrf-token", "valid-csrf")
    .send(
      validLedgerPayload({
        programId,
        idempotencyKey: "rec-1",
        entryClass: "received_payment",
        amountMinor: 80000,
        sourceReference: "BANK-SETTLE-001",
      })
    );

  await request(app)
    .post("/api/commercial/ledger")
    .set("x-test-owner", "owner-1")
    .set("x-csrf-token", "valid-csrf")
    .send(
      validLedgerPayload({
        idempotencyKey: "cost-1",
        entryClass: "provider_cost",
        amountMinor: 15000,
        sourceReference: "GPU-USAGE-01",
      })
    );

  // Cross-director binding must fail closed (programId belongs to dir-chronicle-01)
  const crossDir = await request(app)
    .post("/api/commercial/ledger")
    .set("x-test-owner", "owner-1")
    .set("x-csrf-token", "valid-csrf")
    .send(
      validLedgerPayload({
        directorId: "dir-other-99",
        programId,
        idempotencyKey: "cross-dir-1",
      })
    );
  assert.equal(crossDir.status, 404);

  const summary = await request(app)
    .get("/api/commercial/summary?directorId=dir-chronicle-01")
    .set("x-test-owner", "owner-1");
  assert.equal(summary.status, 200);
  assert.equal(summary.body.currencies.USD.actualVerified.cashProfitLossMinor, 65000);
  assert.equal(summary.body.currencies.USD.nonActualExcludedFromPnl.estimatedRevenueMinor, 500000);
  assert.equal(auditEvents.length >= 6, true);
});
