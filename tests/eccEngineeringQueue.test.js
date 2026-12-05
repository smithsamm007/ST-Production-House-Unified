import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import request from "supertest";
import {
  ECC_REQUEST_DOMAINS,
  ECC_AUTHORITY_CLASSES,
  ECC_REQUEST_STATUSES,
  validateEngineeringRequestInput,
  validateTriageTransition,
  validateClosureInput,
  toSafeEngineeringRequestDto,
  toSafeEngineeringEventDto,
} from "../src/forge/eccEngineeringQueue.js";
import { InMemoryEccQueueRepository } from "../src/forge/postgresEccQueueRepository.js";
import { createEccQueueRouter } from "../src/api/eccQueueRouter.js";
import { PRELOADED_AGENTS } from "../src/catalog/agents.js";

function validPayload(overrides = {}) {
  return {
    idempotencyKey: "hermes-req-analytics-001",
    requestingDomain: "analytics",
    title: "Add 9-class financial reconciliation endpoint",
    motivationEvidence: {
      gapId: "G2",
      observedMissingRoute: "/api/commercial/ledger/summary",
    },
    affectedSystems: ["src/api/commercialRouter.js", "sql/049_commercial_ledger.sql"],
    acceptanceTest: "npm test executes commercial ledger suite with 0 failures",
    authorityClass: "ecc_engineering",
    priority: "high",
    ...overrides,
  };
}

test("eccEngineeringQueue exports normative Blueprint §19.5 enums", () => {
  assert.ok(ECC_REQUEST_DOMAINS.includes("analytics"));
  assert.ok(ECC_REQUEST_DOMAINS.includes("commercial"));
  assert.deepEqual(ECC_AUTHORITY_CLASSES, [
    "ecc_engineering",
    "hermes_operational",
    "owner_reserved",
  ]);
  assert.ok(ECC_REQUEST_STATUSES.includes("CLOSED_VERIFIED"));
});

test("validateEngineeringRequestInput rejects Rule 15 internal agent names and Rule 17 secrets", () => {
  const sampleAgentName = PRELOADED_AGENTS[0].name;
  assert.throws(
    () =>
      validateEngineeringRequestInput(
        validPayload({ title: `Fix scheduler for ${sampleAgentName} lane` })
      ),
    /ECC_INTERNAL_NAME_REJECTED/
  );
  assert.throws(
    () =>
      validateEngineeringRequestInput(
        validPayload({
          motivationEvidence: { leaked: "vault://secrets/prod/token" },
        })
      ),
    /ECC_SECRET_REJECTED/
  );
  assert.throws(
    () => validateEngineeringRequestInput(validPayload({ extraUnknownField: true })),
    /ECC_UNKNOWN_FIELD_REJECTED/
  );
});

test("validateTriageTransition blocks owner_reserved execution without ownerApprovalRef", () => {
  const current = toSafeEngineeringRequestDto({
    id: "11111111-1111-4111-8111-111111111111",
    request_number: 1,
    requesting_domain: "security",
    title: "Rotate production signing policy",
    motivation_evidence: { policyRef: "SEC-09" },
    affected_systems: ["src/catalog/server.js"],
    acceptance_test: "Security suite passes",
    authority_class: "owner_reserved",
    priority: "critical",
    status: "TRIAGED",
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  });

  assert.throws(
    () =>
      validateTriageTransition(current, {
        targetStatus: "IN_PROGRESS",
        actorRole: "ECC",
        triageNote: "Attempting start without approval",
      }),
    (err) => err.code === "OWNER_AUTHORIZATION_REQUIRED" && err.httpStatus === 403
  );

  const authorized = validateTriageTransition(current, {
    targetStatus: "IN_PROGRESS",
    actorRole: "ECC",
    ownerApprovalRef: "OWNER-APPROVAL-2026-1204-A",
    triageNote: "Owner approval bound; starting work",
  });
  assert.equal(authorized.toStatus, "IN_PROGRESS");
  assert.equal(authorized.ownerApprovalRef, "OWNER-APPROVAL-2026-1204-A");
});

test("validateClosureInput fails closed unless ECC/OWNER provides passing closureEvidence", () => {
  const active = {
    id: "11111111-1111-4111-8111-111111111111",
    status: "IN_PROGRESS",
  };
  assert.throws(
    () =>
      validateClosureInput(active, {
        actorRole: "ECC",
        closureEvidence: {
          verificationCommand: "npm test",
          outcome: "FAIL",
          artifactRef: "ci-run-99",
        },
      }),
    /ECC_CLOSURE_OUTCOME_MUST_PASS/
  );
  assert.throws(
    () =>
      validateClosureInput(active, {
        actorRole: "HERMES",
        closureEvidence: {
          verificationCommand: "npm test",
          outcome: "PASS",
          artifactRef: "ci-run-99",
        },
      }),
    /ECC_CLOSURE_REQUIRES_ECC_OR_OWNER/
  );
});

test("DTO serializers strip sensitive/unknown fields (Rule 17)", () => {
  const reqDto = toSafeEngineeringRequestDto({
    id: "11111111-1111-4111-8111-111111111111",
    owner_id: "secret-owner-uuid",
    request_number: 7,
    requesting_domain: "media",
    title: "Enforce ffprobe check",
    motivation_evidence: { check: "A/V duration" },
    affected_systems: ["src/pipeline/mediaQc.js"],
    acceptance_test: "mediaQc tests pass",
    authority_class: "ecc_engineering",
    status: "SUBMITTED",
    internalSecretToken: "should-never-leak",
    created_at: "2026-12-04T00:00:00.000Z",
    updated_at: "2026-12-04T00:00:00.000Z",
  });
  assert.equal("owner_id" in reqDto, false);
  assert.equal("internalSecretToken" in reqDto, false);

  const evDto = toSafeEngineeringEventDto({
    id: "22222222-2222-4222-8222-222222222222",
    request_id: "11111111-1111-4111-8111-111111111111",
    owner_id: "secret-owner-uuid",
    action: "SUBMITTED",
    to_status: "SUBMITTED",
    actor_role: "HERMES",
    detail: {},
    created_at: "2026-12-04T00:00:00.000Z",
  });
  assert.equal("owner_id" in evDto, false);
});

test("createEccQueueRouter enforces auth, CSRF, 503 degradation, idempotency, owner isolation, and audit lifecycle", async () => {
  const repo = new InMemoryEccQueueRepository();
  const auditEvents = [];
  const mountApp = ({ customRepo = repo, csrfValid = true } = {}) => {
    const app = express();
    app.use((req, _res, next) => {
      const ownerHeader = req.headers["x-test-owner"];
      if (ownerHeader) req.owner = { id: String(ownerHeader) };
      next();
    });
    app.use(
      "/api/ecc",
      createEccQueueRouter({
        repository: customRepo,
        verifyCsrf: async (req) => csrfValid && req.headers["x-csrf-token"] === "valid-csrf",
        recordAuditEvent: async (ownerId, action, detail) => {
          auditEvents.push({ ownerId, action, detail });
        },
      })
    );
    return app;
  };

  // Unauthenticated -> 401
  const unauth = await request(mountApp()).get("/api/ecc/engineering-requests");
  assert.equal(unauth.status, 401);

  // Storage unavailable -> 503
  const unavailable = await request(mountApp({ customRepo: null }))
    .get("/api/ecc/engineering-requests")
    .set("x-test-owner", "owner-1");
  assert.equal(unavailable.status, 503);
  assert.equal(unavailable.body.error, "ECC_QUEUE_STORAGE_UNAVAILABLE");

  // Missing CSRF -> 403
  const noCsrf = await request(mountApp())
    .post("/api/ecc/engineering-requests")
    .set("x-test-owner", "owner-1")
    .send(validPayload());
  assert.equal(noCsrf.status, 403);

  const authedApp = mountApp();

  // Submit -> 201
  const created = await request(authedApp)
    .post("/api/ecc/engineering-requests")
    .set("x-test-owner", "owner-1")
    .set("x-csrf-token", "valid-csrf")
    .send(validPayload());
  assert.equal(created.status, 201);
  assert.equal(created.body.deduplicated, false);
  assert.equal(created.body.request.status, "SUBMITTED");
  const requestId = created.body.request.id;

  // Idempotent replay -> 200
  const replay = await request(authedApp)
    .post("/api/ecc/engineering-requests")
    .set("x-test-owner", "owner-1")
    .set("x-csrf-token", "valid-csrf")
    .send(validPayload());
  assert.equal(replay.status, 200);
  assert.equal(replay.body.deduplicated, true);
  assert.equal(replay.body.request.id, requestId);

  // Cross-owner isolation -> 404
  const crossOwner = await request(authedApp)
    .get(`/api/ecc/engineering-requests/${requestId}`)
    .set("x-test-owner", "owner-2");
  assert.equal(crossOwner.status, 404);

  // Invalid UUID -> 400
  const badId = await request(authedApp)
    .get("/api/ecc/engineering-requests/not-a-uuid")
    .set("x-test-owner", "owner-1");
  assert.equal(badId.status, 400);

  // Triage: SUBMITTED -> TRIAGED -> IN_PROGRESS
  const triaged = await request(authedApp)
    .post(`/api/ecc/engineering-requests/${requestId}/triage`)
    .set("x-test-owner", "owner-1")
    .set("x-csrf-token", "valid-csrf")
    .send({ targetStatus: "TRIAGED", actorRole: "ECC", triageNote: "Accepted into sprint" });
  assert.equal(triaged.status, 200);
  assert.equal(triaged.body.request.status, "TRIAGED");

  const started = await request(authedApp)
    .post(`/api/ecc/engineering-requests/${requestId}/triage`)
    .set("x-test-owner", "owner-1")
    .set("x-csrf-token", "valid-csrf")
    .send({ targetStatus: "IN_PROGRESS", actorRole: "ECC", triageNote: "Implementing ledger" });
  assert.equal(started.status, 200);
  assert.equal(started.body.request.status, "IN_PROGRESS");

  // Close with verified evidence -> CLOSED_VERIFIED
  const closed = await request(authedApp)
    .post(`/api/ecc/engineering-requests/${requestId}/close`)
    .set("x-test-owner", "owner-1")
    .set("x-csrf-token", "valid-csrf")
    .send({
      actorRole: "ECC",
      triageNote: "Verified against full suite",
      closureEvidence: {
        verificationCommand: "npm test",
        outcome: "PASS",
        artifactRef: "commit-abc1234",
      },
    });
  assert.equal(closed.status, 200);
  assert.equal(closed.body.request.status, "CLOSED_VERIFIED");

  // Inspect request + append-only events
  const detail = await request(authedApp)
    .get(`/api/ecc/engineering-requests/${requestId}`)
    .set("x-test-owner", "owner-1");
  assert.equal(detail.status, 200);
  assert.equal(detail.body.events.length, 4);
  assert.deepEqual(
    detail.body.events.map((e) => e.action),
    ["SUBMITTED", "TRIAGED", "STARTED", "CLOSED_VERIFIED"]
  );
  assert.equal(auditEvents.length, 5); // submit + replay + 2 triages + close
});
