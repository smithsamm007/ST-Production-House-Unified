/**
 * Verification Suite — Export Preparation Hardening (Items 1–5):
 *   1. pol-default-publishing & permitsLivePublishing default false + no auto-reactivation + explicit Owner action
 *   2. 5h timeout -> non-terminal ESCALATED_PAUSED when no active delegated policy (vs terminal OWNER_REJECTED)
 *   3. shorts vs youtube_shorts deduplication & normalization across service, repo, and SQL 049
 *   4. Director chat redactSecrets & Rule 15 codename scrubbing before outbound Gemini fetch
 *   5. Consolidated SQL migrations 048–049, matching rollbacks, and unnumbered docs/deferred-migrations/
 */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import express from "express";
import supertest from "supertest";

import { createDemoStorageAdapter } from "../src/db/demoStorageAdapter.js";
import { runMigrations } from "../src/db/index.js";
import { RepoLinter } from "../src/orchestration/repoLinter.js";
import {
  APPROVAL_STATUS,
  ApprovalError,
  NOTIFICATION_KIND,
  PostgresPublishingApprovalRepository,
  ownerNotificationDedupeKey,
} from "../src/publishing/publishingApprovalRepository.js";
import { DemoPublishingApprovalRepository } from "../src/publishing/demoPublishingApprovalRepository.js";
import {
  PublishingApprovalDeadlineWorker,
  createOwnerInboxNotifier,
} from "../src/publishing/publishingApprovalDeadlineWorker.js";
import { createPublishingApprovalRouter } from "../src/api/publishingApprovalRouter.js";
import { DELEGATED_PUBLISHING_CHECKS } from "../src/publishing/hermesDelegatedPublishingDecision.js";
import { buildEvidenceDashboardAnalytics } from "../src/analytics/evidenceDashboardAnalytics.js";
import { DISTRIBUTION_DESTINATIONS } from "../src/publishing/distributionProfileService.js";
import { PostgresDistributionProfileRepository } from "../src/publishing/postgresDistributionProfileRepository.js";
import {
  DirectorCommunicationService,
  createGeminiDirectorProvider,
} from "../src/communication/directorCommunicationService.js";

const ARTIFACT = "e".repeat(64);
const OWNER_ID = "11111111-1111-4111-8111-111111111111";

function allPassingChecks() {
  const checks = {};
  for (const name of DELEGATED_PUBLISHING_CHECKS) {
    checks[name] = { passed: true, evidence: `evidence://${name}/verified` };
  }
  return checks;
}

// ---------------------------------------------------------------------------
// Item 1: pol-default-publishing & explicit Owner action rules
// ---------------------------------------------------------------------------
test("Item 1: PostgresPublishingApprovalRepository defaults permitsLivePublishing=false and blocks unapproved enablement", async () => {
  let lastParams = null;
  const repo = new PostgresPublishingApprovalRepository({
    connect: async () => ({
      query: async (sql, params) => {
        if (/SELECT \* FROM forge_delegation_policies WHERE policy_id/i.test(sql)) {
          return { rowCount: 0, rows: [] };
        }
        if (/INSERT INTO forge_delegation_policies/i.test(sql)) {
          lastParams = params;
          return {
            rowCount: 1,
            rows: [
              {
                policy_id: params[0],
                category: params[1],
                allowed_actions: ["publishing.publish_publicly"],
                max_risk: params[3],
                expires_at: params[4],
                policy_version: params[5],
                permits_live_publishing: params[6],
                active: true,
                revoked_at: null,
              },
            ],
          };
        }
        return { rowCount: 0, rows: [] };
      },
      release: () => {},
    }),
    query: async () => ({ rowCount: 0, rows: [] }),
  });

  // Default permitsLivePublishing is false even when caller omits it
  const defaultPolicy = await repo.registerPolicy({ policyId: "pol-default-publishing" });
  assert.equal(defaultPolicy.permitsLivePublishing, false);
  assert.equal(lastParams[6], false);

  // Attempting to enable live publishing without explicitOwnerAction refuses
  await assert.rejects(
    repo.registerPolicy({ policyId: "pol-default-publishing", permitsLivePublishing: true }),
    (err) => err instanceof ApprovalError && err.code === "OWNER_EXPLICIT_ACTION_REQUIRED"
  );

  // Explicit Owner action succeeds
  const explicitPolicy = await repo.registerPolicy({
    policyId: "pol-default-publishing",
    permitsLivePublishing: true,
    explicitOwnerAction: true,
  });
  assert.equal(explicitPolicy.permitsLivePublishing, true);
});

test("Item 1: DemoPublishingApprovalRepository & router never auto-enable live publishing or auto-reactivate revoked policy", async () => {
  const db = createDemoStorageAdapter();
  const repo = new DemoPublishingApprovalRepository(db);

  // ensureDefaultPolicy creates pol-default-publishing with permitsLivePublishing: false
  const def = await repo.ensureDefaultPolicy();
  assert.equal(def.policyId, "pol-default-publishing");
  assert.equal(def.permitsLivePublishing, false);

  // Non-explicit enablement refuses
  await assert.rejects(
    repo.registerPolicy({ policyId: "pol-default-publishing", permitsLivePublishing: true }),
    (err) => err instanceof ApprovalError && err.code === "OWNER_EXPLICIT_ACTION_REQUIRED"
  );

  // Explicit Owner enablement succeeds, then revocation blocks automatic reactivation
  await repo.registerPolicy({
    policyId: "pol-default-publishing",
    permitsLivePublishing: true,
    explicitOwnerAction: true,
  });
  const revoked = await repo.revokePolicy("pol-default-publishing");
  assert.equal(revoked.active, false);

  // ensureDefaultPolicy leaves revoked policy revoked
  const ensuredAfterRevoke = await repo.ensureDefaultPolicy();
  assert.equal(ensuredAfterRevoke.active, false);

  // Re-registering without reactivate=true fails closed
  await assert.rejects(
    repo.registerPolicy({
      policyId: "pol-default-publishing",
      permitsLivePublishing: true,
      explicitOwnerAction: true,
    }),
    (err) => err instanceof ApprovalError && err.code === "POLICY_REACTIVATION_FORBIDDEN"
  );

  // Router POST /policies defaults permitsLivePublishing to false and requires reactivate=true for revoked policy
  const worker = new PublishingApprovalDeadlineWorker({
    repository: repo,
    checksProvider: async () => allPassingChecks(),
    notifier: createOwnerInboxNotifier({ repository: repo }),
    instanceId: "test-worker-item1",
  });
  const app = express();
  app.use(
    "/api/publishing-approvals",
    createPublishingApprovalRouter({
      repository: repo,
      worker,
      verifyCsrf: () => true,
      getOwnerId: () => OWNER_ID,
    })
  );

  const createdNew = await supertest(app)
    .post("/api/publishing-approvals/policies")
    .send({ policyId: "pol-owner-safe-default" })
    .expect(201);
  assert.equal(createdNew.body.policy.permitsLivePublishing, false);

  // Attempting to reuse revoked pol-default-publishing without reactivate=true refuses 403
  const blockedReactivate = await supertest(app)
    .post("/api/publishing-approvals/policies")
    .send({ policyId: "pol-default-publishing", permitsLivePublishing: true })
    .expect(403);
  assert.equal(blockedReactivate.body.code, "POLICY_REACTIVATION_FORBIDDEN");

  // Explicit Owner reactivation with reactivate=true + permitsLivePublishing=true succeeds
  const explicitReactivate = await supertest(app)
    .post("/api/publishing-approvals/policies")
    .send({
      policyId: "pol-default-publishing",
      permitsLivePublishing: true,
      reactivate: true,
    })
    .expect(201);
  assert.equal(explicitReactivate.body.policy.active, true);
  assert.equal(explicitReactivate.body.policy.permitsLivePublishing, true);
});

// ---------------------------------------------------------------------------
// Item 2: Timeout -> non-terminal ESCALATED_PAUSED vs terminal OWNER_REJECTED
// ---------------------------------------------------------------------------
test("Item 2: 5h timeout with no active delegated policy transitions to non-terminal ESCALATED_PAUSED while explicit OWNER_REJECTED is terminal", async () => {
  const db = createDemoStorageAdapter();
  const repo = new DemoPublishingApprovalRepository(db);
  const worker = new PublishingApprovalDeadlineWorker({
    repository: repo,
    checksProvider: async () => allPassingChecks(),
    notifier: createOwnerInboxNotifier({ repository: repo }),
    instanceId: "test-worker-item2",
  });

  // Request 1: policy has permitsLivePublishing=false -> 5h expiry yields ESCALATED_PAUSED (non-terminal)
  const nonLivePolicy = await repo.registerPolicy({
    policyId: "pol-no-live",
    permitsLivePublishing: false,
  });
  const { request: req1 } = await repo.createRequest({
    idempotencyKey: "item2-pause-then-approve",
    ownerId: OWNER_ID,
    directorId: "agent-01",
    artifactSha256: ARTIFACT,
    destinations: ["youtube", "youtube_shorts"],
    policyVersion: String(nonLivePolicy.policyVersion),
    delegatedPolicyId: nonLivePolicy.policyId,
  });
  await repo.queueNotification({ approvalId: req1.id, kind: NOTIFICATION_KIND.OWNER_APPROVAL_REQUEST });
  await repo.markNotificationDelivered({ dedupeKey: ownerNotificationDedupeKey(req1.id) });
  await repo.simulateDeadlineElapsed({ approvalId: req1.id, ownerId: OWNER_ID });

  const cycle1 = await worker.runOnce();
  assert.equal(cycle1.escalatedPaused, 1);
  assert.equal(cycle1.rejected, 0);

  const paused = await repo.getRequest(req1.id);
  assert.equal(paused.status, APPROVAL_STATUS.ESCALATED_PAUSED);
  assert.equal(paused.hermesDecision, "ESCALATE_PAUSE");
  assert.equal(paused.publishingAuthorized, false);

  // Evidence analytics treats ESCALATED_PAUSED as non-terminal waiting with expired window
  const dash = buildEvidenceDashboardAnalytics({
    ownerId: OWNER_ID,
    agents: [{ id: "agent-01", enabled: true }],
    channels: [{ id: "ch-1", agent_id: "agent-01", slug: "public", display_name: "Public" }],
    approvals: [paused],
    now: new Date(Date.now() + 1000).toISOString(),
  });
  assert.equal(dash.approvalQueue.waiting.length, 1);
  assert.equal(dash.approvalQueue.waiting[0].windowStatus, "window_expired");
  assert.equal(dash.approvalQueue.recentDecisions.length, 0);

  // ESCALATED_PAUSED is NOT terminal: Owner can still APPROVE
  const ownerApprove = await repo.recordOwnerDecision({
    approvalId: req1.id,
    ownerId: OWNER_ID,
    decision: "APPROVE",
    artifactSha256: ARTIFACT,
    reason: "Late Owner approval after ESCALATED_PAUSED",
  });
  assert.equal(ownerApprove.request.status, APPROVAL_STATUS.OWNER_APPROVED);
  assert.equal(ownerApprove.request.publishingAuthorized, true);

  // Request 2: ESCALATED_PAUSED -> explicit Owner REJECT -> OWNER_REJECTED IS terminal
  const { request: req2 } = await repo.createRequest({
    idempotencyKey: "item2-pause-then-reject",
    ownerId: OWNER_ID,
    directorId: "agent-01",
    artifactSha256: ARTIFACT,
    destinations: ["youtube"],
    policyVersion: "0",
    delegatedPolicyId: null,
  });
  await repo.queueNotification({ approvalId: req2.id, kind: NOTIFICATION_KIND.OWNER_APPROVAL_REQUEST });
  await repo.markNotificationDelivered({ dedupeKey: ownerNotificationDedupeKey(req2.id) });
  await repo.simulateDeadlineElapsed({ approvalId: req2.id, ownerId: OWNER_ID });

  const cycle2 = await worker.runOnce();
  assert.equal(cycle2.escalatedPaused, 1);

  const ownerReject = await repo.recordOwnerDecision({
    approvalId: req2.id,
    ownerId: OWNER_ID,
    decision: "REJECT",
    artifactSha256: ARTIFACT,
    reason: "Owner explicitly rejected after pause",
  });
  assert.equal(ownerReject.request.status, APPROVAL_STATUS.OWNER_REJECTED);

  await assert.rejects(
    repo.recordOwnerDecision({
      approvalId: req2.id,
      ownerId: OWNER_ID,
      decision: "APPROVE",
      artifactSha256: ARTIFACT,
    }),
    (err) => err instanceof ApprovalError && err.code === "OWNER_DECISION_ALREADY_RECORDED"
  );
});

// ---------------------------------------------------------------------------
// Item 3: shorts vs youtube_shorts deduplication & repository normalization
// ---------------------------------------------------------------------------
test("Item 3: DISTRIBUTION_DESTINATIONS excludes 'shorts' and PostgresDistributionProfileRepository normalizes shorts -> youtube_shorts", async () => {
  assert.equal(DISTRIBUTION_DESTINATIONS.includes("shorts"), false);
  assert.equal(DISTRIBUTION_DESTINATIONS.includes("youtube_shorts"), true);
  assert.equal(DISTRIBUTION_DESTINATIONS.length, 6);

  const db = createDemoStorageAdapter();
  await runMigrations(db);
  const repo = new PostgresDistributionProfileRepository(db);

  // Insert a legacy 'shorts' row directly into table to simulate pre-backfill state
  await db.query(
    `INSERT INTO director_distribution_profiles (owner_id, director_id, platform, destination, status, charter_version, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [OWNER_ID, "agent-01", "shorts", "shorts", "access_unverified", 1, new Date().toISOString(), new Date().toISOString()]
  );

  // listProfiles({ platform: "shorts" }) normalizes filter cleanly & reads rows normalized as youtube_shorts
  const listedAll = await repo.listProfiles(OWNER_ID, { directorId: "agent-01" });
  assert.equal(listedAll.length, 1);
  assert.equal(listedAll[0].platform, "youtube_shorts");
  assert.equal(listedAll[0].destination, "youtube_shorts");

  // transitionProfile normalizes legacy 'shorts' row to canonical 'youtube_shorts'
  const transitioned = await repo.transitionProfile(OWNER_ID, "agent-01", "shorts", {
    targetStatus: "approved_private_only",
    reason: "Canonicalizing shorts destination to youtube_shorts",
    ownerApproved: true,
  });
  assert.equal(transitioned.profile.platform, "youtube_shorts");
  assert.equal(transitioned.profile.destination, "youtube_shorts");
  assert.equal(transitioned.profile.status, "approved_private_only");

  // Filtering by 'shorts' now queries canonical 'youtube_shorts' and finds the normalized row
  const listedFiltered = await repo.listProfiles(OWNER_ID, {
    directorId: "agent-01",
    platform: "shorts",
  });
  assert.equal(listedFiltered.length, 1);
  assert.equal(listedFiltered[0].platform, "youtube_shorts");
  assert.equal(listedFiltered[0].destination, "youtube_shorts");
});

// ---------------------------------------------------------------------------
// Item 4: Director chat redactSecrets & Rule 15 codename scrubbing before Gemini fetch
// ---------------------------------------------------------------------------
test("Item 4: createGeminiDirectorProvider and DirectorCommunicationService redact secrets & scrub codenames on charter, history, and message before outbound fetch", async () => {
  const sentPayloads = [];
  const fetchImpl = async (_url, init) => {
    sentPayloads.push(JSON.parse(init.body));
    return new Response(
      JSON.stringify({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: "[DIRECTOR_RESPONDED] Confirmed for Ep 1 without leaking JARVIS or AIzaLeakKey999999999.",
                },
              ],
            },
          },
        ],
      }),
      { status: 200, headers: { "content-type": "application/json" } }
    );
  };

  // Direct provider invocation verifies outbound sanitization even if caller bypasses service
  const provider = createGeminiDirectorProvider({
    apiKey: "test-gemini-key",
    fetchImpl,
  });

  await provider.generateReply({
    agentId: "agent-01",
    channelName: "JARVIS Sci-Fi Channel",
    charter: {
      premise: "JARVIS and SHERLOCK investigate with vault://st/agent-01/secret and AIzaDirectKey12345678",
      continuityRules: ["Keep CHRONOS secret"],
    },
    history: [
      {
        sender: "owner",
        body: "Earlier history had VEDA token Bearer abcdefghij123456 and https://x.test?key=mysecret",
      },
    ],
    message: "Tell PANCHI about sk_live_TopSecret123456 and AIzaMessageKey987654",
  });

  assert.equal(sentPayloads.length, 1);
  const outboundSerialized = JSON.stringify(sentPayloads[0]);
  for (const forbidden of [
    "JARVIS",
    "SHERLOCK",
    "CHRONOS",
    "VEDA",
    "PANCHI",
    "AIzaDirectKey12345678",
    "AIzaMessageKey987654",
    "vault://st/agent-01/secret",
    "abcdefghij123456",
    "mysecret",
    "sk_live_TopSecret123456",
  ]) {
    assert.equal(
      outboundSerialized.includes(forbidden),
      false,
      `Outbound Gemini payload must not leak "${forbidden}"`
    );
  }

  // Full service pipeline also scrubs prior stored history + charter + message + AI reply
  const service = new DirectorCommunicationService({ provider });
  await service.handleOwnerMessage({
    agentId: "agent-01",
    body: "Track SHERLOCK notes with AIzaHistSecret123456",
    channelName: "Neon Pulse",
    charter: { premise: "PANCHI mystery arc" },
  });
  const second = await service.handleOwnerMessage({
    agentId: "agent-01",
    body: "Preserve https://www.amazon.in/dp/B09EXAMPLE?tag=stph-21&ref=ep1 and ask LAKME",
    channelName: "Neon Pulse",
    charter: { premise: "PANCHI mystery arc with vault://st/charter/secret" },
  });

  assert.equal(sentPayloads.length, 3);
  const thirdOutbound = JSON.stringify(sentPayloads[2]);
  assert.doesNotMatch(thirdOutbound, /\b(JARVIS|SHERLOCK|PANCHI|LAKME)\b/i);
  assert.doesNotMatch(thirdOutbound, /AIzaHistSecret123456/);
  assert.doesNotMatch(thirdOutbound, /vault:\/\/st\/charter\/secret/);
  assert.ok(thirdOutbound.includes("https://www.amazon.in/dp/B09EXAMPLE?tag=stph-21&ref=ep1"));
  assert.doesNotMatch(second.directorResponse.body, /\bJARVIS\b/i);
  assert.doesNotMatch(second.directorResponse.body, /AIzaLeakKey999999999/);
});

// ---------------------------------------------------------------------------
// Item 5: Consolidated SQL migrations, rollbacks, and unnumbered deferred folder
// ---------------------------------------------------------------------------
test("Item 5: sql/ has 001..049 sequential migrations with rollbacks and deferred migrations are unnumbered in docs/deferred-migrations/", async () => {
  const migrationCheck = RepoLinter.checkMigrations("sql");
  assert.equal(migrationCheck.passed, true, migrationCheck.errors.join("; "));
  assert.equal(migrationCheck.migrationCount, 49);

  const rollback048 = await fs.readFile("sql/rollback/048_six_destinations_and_director_brain_rollback.sql", "utf8");
  const rollback049 = await fs.readFile("sql/rollback/049_distribution_profiles_and_shared_quotas_rollback.sql", "utf8");
  assert.match(rollback048, /DROP TABLE IF EXISTS director_brain_profiles/);
  assert.match(rollback049, /DROP TABLE IF EXISTS director_distribution_profiles/);

  const deferredFiles = (await fs.readdir("docs/deferred-migrations")).sort();
  for (const name of [
    "character_world_continuity.sql",
    "character_world_continuity_rollback.sql",
    "commercial_ledger.sql",
    "commercial_ledger_rollback.sql",
    "ecc_engineering_queue.sql",
    "ecc_engineering_queue_rollback.sql",
    "production_cost_telemetry.sql",
    "production_cost_telemetry_rollback.sql",
    "telemetry_bandwidth_and_cloud_watchdog.sql",
    "telemetry_bandwidth_and_cloud_watchdog_rollback.sql",
  ]) {
    assert.ok(deferredFiles.includes(name), `Missing deferred migration or rollback ${name}`);
  }
  assert.equal(
    deferredFiles.some((f) => /^\d+_/.test(f)),
    false,
    "Deferred migration files must not have numbered prefixes"
  );

  const ciWorkflow = await fs.readFile(".github/workflows/ci.yml", "utf8");
  assert.match(ciWorkflow, /github\.event_name.*push/);
  assert.match(ciWorkflow, /github\.event\.before/);
});
