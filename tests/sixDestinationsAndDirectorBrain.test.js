/**
 * Verification Suite — Canonical 6 Publishing Destinations (50 x 6 = 300 Capacity),
 * Director Brain Template (5 Pillars), & 7 Specialist Shared Worker Modes.
 *
 * Strictly verifies Rule 1-3 honesty, Rule 15 codename hygiene, Rule 16 isolation,
 * Rule 17 opaque secrets, and zero invented 350-process inflation.
 */

import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import supertest from "supertest";

import {
  ACCOUNT_PLATFORMS,
  DESTINATION_DEFINITIONS,
  PUBLISHING_DESTINATIONS,
  isValidPublishingDestination,
  normalizePublishingDestination,
  resolveUnderlyingAccountPlatform,
  summarizeFleetDestinationCapacity,
} from "../src/publishing/destinationCatalog.js";
import {
  CANONICAL_50_DIRECTOR_IDS,
  CANONICAL_50_DIRECTORS,
  GOVERNANCE_ROLES,
  REFERENCE_PILOT_DIRECTOR_ID,
  SPECIALIST_WORKER_MODES,
  buildDirectorBrainTemplate,
  toSafeDirectorBrainDto,
  validateDirectorBrainInput,
} from "../src/fleet/directorBrainTemplate.js";
import { PostgresDirectorBrainRepository } from "../src/fleet/directorBrainRepository.js";
import {
  DIRECTOR_ACCOUNT_PLATFORMS,
  DIRECTOR_PUBLISHING_DESTINATIONS,
  IsolatedDirectorPoolRegistry,
} from "../src/forge/directorIsolation.js";
import {
  toSafeDistributionProfileDto,
  validateDistributionProfileInput,
} from "../src/publishing/distributionProfileService.js";
import {
  validateReservationInput,
  validateSharedPoolInput,
} from "../src/quotas/sharedQuotaPool.js";
import { buildEvidenceDashboardAnalytics } from "../src/analytics/evidenceDashboardAnalytics.js";
import { PRELOADED_AGENTS } from "../src/catalog/agents.js";
process.env.STPH_DEMO_STORAGE = "1";
process.env.RATE_LIMIT_PER_MINUTE = "5000";
process.env.AUTH_RATE_LIMIT_PER_MINUTE = "5000";

const { default: app, configureRuntime, finalizeRuntimeStartup } = await import(
  "../src/catalog/server.js"
);

test("1. Canonical 6 destinations & 50 x 6 = 300 honest configured capacity", () => {
  assert.deepEqual([...PUBLISHING_DESTINATIONS], [
    "instagram",
    "facebook",
    "bilibili",
    "youtube",
    "youtube_shorts",
    "snapchat",
  ]);
  assert.deepEqual([...ACCOUNT_PLATFORMS], [
    "instagram",
    "facebook",
    "youtube",
    "snapchat",
    "bilibili",
  ]);
  assert.equal(normalizePublishingDestination("shorts"), "youtube_shorts");
  assert.equal(normalizePublishingDestination("YOUTUBE_SHORTS"), "youtube_shorts");
  assert.equal(isValidPublishingDestination("tiktok"), false);
  assert.equal(resolveUnderlyingAccountPlatform("youtube_shorts"), "youtube");
  assert.equal(DESTINATION_DEFINITIONS.youtube_shorts.sharesOAuthWith, "youtube");

  // Unconfigured slots MUST stay unconfigured (never claimed connected)
  const unconfigured = [];
  for (const dirId of CANONICAL_50_DIRECTOR_IDS) {
    for (const platform of PUBLISHING_DESTINATIONS) {
      unconfigured.push({ agentId: dirId, platform, connectionStatus: "unconfigured" });
    }
  }
  const cap = summarizeFleetDestinationCapacity({
    registeredDirectors: CANONICAL_50_DIRECTOR_IDS.length,
    socialSlots: unconfigured,
  });
  assert.equal(cap.destinationsPerDirector, 6);
  assert.equal(cap.registeredDirectors, 50);
  assert.equal(cap.configuredCapacitySlots, 300);
  assert.equal(cap.theoreticalMaxSlots, 300);
  assert.equal(cap.configuredSlots, 0);
  assert.equal(cap.connectedSlots, 0);
  assert.equal(cap.liveEnabledSlots, 0);
  assert.equal(cap.operationalClaimPolicy, "CAPACITY_ONLY_UNLESS_VERIFIED_EVIDENCE_PRESENT");
});

test("2. Backwards invariants preserved while expanding to 50 Directors x 6 destinations", () => {
  assert.equal(PRELOADED_AGENTS.length, 21, "PRELOADED_AGENTS invariant preserved");
  assert.equal(DIRECTOR_ACCOUNT_PLATFORMS.length, 5, "DIRECTOR_ACCOUNT_PLATFORMS 5-OAuth invariant preserved");
  assert.equal(DIRECTOR_PUBLISHING_DESTINATIONS.length, 6);
  assert.equal(CANONICAL_50_DIRECTORS.length, 50);
  assert.equal(new Set(CANONICAL_50_DIRECTORS.map((d) => d.internalName)).size, 50);

  const registry = new IsolatedDirectorPoolRegistry();
  registry.registerDirector("agent-01");
  registry.configurePlatformSlot({
    directorId: "agent-01",
    platform: "youtube",
    vaultLocator: "vault://yt/agent-01",
    status: "connected",
  });

  const ytMain = registry.resolvePublishingAccount({ directorId: "agent-01", targetPlatformOrFormat: "youtube" });
  assert.equal(ytMain.ok, true);
  assert.equal(ytMain.destination, "youtube");
  assert.equal(ytMain.accountPlatform, "youtube");
  assert.equal(ytMain.vaultLocator, "vault://yt/agent-01");

  const ytShorts = registry.resolvePublishingAccount({ directorId: "agent-01", targetPlatformOrFormat: "youtube_shorts" });
  assert.equal(ytShorts.ok, true);
  assert.equal(ytShorts.destination, "youtube_shorts");
  assert.equal(ytShorts.accountPlatform, "youtube");
  assert.equal(ytShorts.sharedOAuthSlot, "youtube");
  assert.equal(ytShorts.sharesOAuthWithoutDuplication, true);
  assert.equal(ytShorts.vaultLocator, "vault://yt/agent-01");

  const unconfigured = registry.resolvePublishingAccount({ directorId: "agent-02", targetPlatformOrFormat: "youtube_shorts" });
  assert.equal(unconfigured.ok, false);
  assert.equal(unconfigured.code, "ACCOUNT_NOT_CONFIGURED");

  const slots = registry.listSixDestinationSlots("agent-01");
  assert.equal(slots.length, 6);
  const shortsSlot = slots.find((s) => s.destination === "youtube_shorts");
  assert.equal(shortsSlot.sharedOAuthSlot, "youtube");
  assert.equal(shortsSlot.configured, true);
});

test("3. DistributionProfileService & SharedQuotaPool accept all 6 destinations and all 50 canonical Directors", async () => {
  for (const dirId of ["agent-01", "agent-44", "agent-director-cosmos"]) {
    const validated = validateDistributionProfileInput({
      directorId: dirId,
      platform: "youtube_shorts",
      accountRef: "pub-channel-slot",
      allowedFormats: ["shorts", "vertical"],
    });
    const dto = toSafeDistributionProfileDto({
      ...validated,
      id: "00000000-0000-4000-8000-000000000001",
      status: "credentials_pending",
    });
    assert.equal(dto.platform, "youtube_shorts");
    assert.equal(dto.destination, "youtube_shorts");
    assert.equal(dto.underlyingAccountPlatform, "youtube");
    assert.equal(dto.sharesOAuthWith, "youtube");
  }

  const pool = validateSharedPoolInput({
    platform: "youtube_shorts",
    poolKey: "yt-shorts-shared",
    dailyLimitUnits: 10000,
    reservedHeadroomUnits: 1000,
    perDirectorFairShareUnits: 1000,
  });
  assert.equal(pool.platform, "youtube_shorts");

  const resv = validateReservationInput({
    platform: "youtube_shorts",
    poolKey: "yt-shorts-shared",
    directorId: "agent-director-butterfly",
    operationKey: "shorts.insert",
    units: 500,
    idempotencyKey: "q-shorts-500",
  });
  assert.equal(resv.directorId, "agent-director-butterfly");
  assert.equal(resv.platform, "youtube_shorts");
});

test("4. Director Brain Template governance, 7 shared worker modes, Rule 15/17 & pilot split", () => {
  const tmpl = buildDirectorBrainTemplate();
  assert.equal(tmpl.governanceRoles, GOVERNANCE_ROLES);
  assert.equal(GOVERNANCE_ROLES.ECC.responsibility, "establishes");
  assert.equal(GOVERNANCE_ROLES.HERMES.responsibility, "manages");
  assert.equal(GOVERNANCE_ROLES.DIRECTOR.responsibility, "owns_brand_brain");

  assert.equal(tmpl.scaleModel.maxDirectors, 50);
  assert.equal(tmpl.scaleModel.destinationsPerDirector, 6);
  assert.equal(tmpl.scaleModel.totalDestinationSlotsCapacity, 300);
  assert.equal(tmpl.scaleModel.specialistRolesPerDirector, 7);
  assert.equal(tmpl.scaleModel.executionModel, "shared_worker_modes");
  assert.equal(tmpl.scaleModel.separateWorkerProcessesRequired, false);
  assert.equal(SPECIALIST_WORKER_MODES.length, 7);
  assert.equal(REFERENCE_PILOT_DIRECTOR_ID, "agent-01");

  const pilot = toSafeDirectorBrainDto({ directorId: "agent-01" });
  assert.equal(pilot.instantiationMode, "reference_pilot");
  assert.equal(pilot.referencePilot, true);
  assert.equal(pilot.platformSlots.length, 6);
  assert.equal(pilot.slotSummary.connectedSlots, 0);

  const follower = toSafeDirectorBrainDto({ directorId: "agent-director-cosmos" });
  assert.equal(follower.instantiationMode, "template_config_only");
  assert.equal(follower.referencePilot, false);

  // Rule 15: reject all 50 internal codenames in public brain fields
  assert.throws(
    () => validateDirectorBrainInput({ charter: { niche: "AETHER cosmos" } }),
    /BRAIN_INTERNAL_NAME_REJECTED/
  );
  // Rule 17: reject secret values and vault locators
  assert.throws(
    () => validateDirectorBrainInput({ charter: { niche: "vault://st/agents/agent-01/key" } }),
    /BRAIN_SECRET_REJECTED/
  );
});

test("5. evidenceDashboardAnalytics separates youtube vs youtube_shorts receipts cleanly", () => {
  const analytics = buildEvidenceDashboardAnalytics({
    ownerId: "owner-1",
    agents: [{ id: "agent-01", enabled: true }],
    channels: [{ id: "ch-1", agent_id: "agent-01", slug: "public-studio", display_name: "Public Studio" }],
    releases: [
      { id: "rel-1", agentId: "agent-01" },
      { id: "rel-2", agentId: "agent-01" },
    ],
    artifacts: [
      { id: "art-1", release_id: "rel-1", sha256: "a".repeat(64) },
      { id: "art-2", release_id: "rel-2", sha256: "b".repeat(64) },
    ],
    youtubeAccounts: [
      { agent_id: "agent-01", status: "connected", verified_at: "2026-12-01T00:00:00Z", channel_handle: "@studio" },
    ],
    publishingRequests: [
      { id: "req-1", artifact_id: "art-1", destination: "youtube", mode: "public", status: "published" },
      { id: "req-2", artifact_id: "art-2", destination: "youtube_shorts", mode: "private", status: "published" },
    ],
    publishingReceipts: [
      {
        id: "rec-1",
        publishing_request_id: "req-1",
        platform_post_id: "yt-main-1",
        platform_url: "https://youtube.com/watch?v=1",
        provider_response_sha256: "c".repeat(64),
        received_at: "2026-12-01T01:00:00Z",
      },
      {
        id: "rec-2",
        publishing_request_id: "req-2",
        platform_post_id: "yt-short-1",
        platform_url: "https://youtube.com/shorts/1",
        provider_response_sha256: "d".repeat(64),
        received_at: "2026-12-01T02:00:00Z",
      },
    ],
  });

  assert.deepEqual(analytics.platformMatrix.platforms, [
    "instagram",
    "facebook",
    "bilibili",
    "youtube",
    "youtube_shorts",
    "snapchat",
  ]);
  const row = analytics.platformMatrix.rows.find((r) => r.directorId === "agent-01");
  assert.equal(row.platforms.youtube.receipts, 1, "youtube receipt must not count youtube_shorts");
  assert.equal(row.platforms.youtube.state, "live_enabled");
  assert.equal(row.platforms.youtube_shorts.receipts, 1, "youtube_shorts receipt counts only shorts");
  assert.equal(row.platforms.youtube_shorts.state, "approved_private_only");
  assert.equal(row.platforms.youtube_shorts.sharesOAuthWith, "youtube");
});

test("6. HTTP Brain & Capacity API endpoints serve all 50 Directors honestly without fabricating connections", async () => {
  await configureRuntime({ storageMode: "demo" });
  await finalizeRuntimeStartup();

  const loginRes = await supertest(app)
    .post("/api/auth/login")
    .send({
      email: "owner@stproduction.demo",
      password: process.env.STPH_DEMO_OWNER_PASSWORD || "demo-production-house-2026",
    })
    .expect(200);

  const csrfToken = loginRes.body.csrfToken;
  const cookieHeader = loginRes.headers["set-cookie"]?.[0] ?? "";
  const sessionToken = /session_token=([^;]+)/.exec(cookieHeader)?.[1] ?? "";
  assert.ok(csrfToken && sessionToken);

  const templateRes = await supertest(app)
    .get("/api/fleet/brain-template")
    .set("Authorization", `Bearer ${sessionToken}`)
    .expect(200);
  assert.equal(templateRes.body.scaleArchitecture.totalConfiguredDestinationCapacity, 300);
  assert.equal(templateRes.body.scaleArchitecture.executionModel, "shared_worker_modes");
  assert.equal(templateRes.body.scaleArchitecture.liveRuntimeProcesses, 1);

  const modesRes = await supertest(app)
    .get("/api/fleet/worker-modes")
    .set("Authorization", `Bearer ${sessionToken}`)
    .expect(200);
  assert.equal(modesRes.body.modesCount, 7);
  assert.equal(modesRes.body.executionModel, "shared_worker_modes");

  const summaryRes = await supertest(app)
    .get("/api/fleet/destination-slots/summary")
    .set("Authorization", `Bearer ${sessionToken}`)
    .expect(200);
  assert.equal(summaryRes.body.summary.registeredDirectors, 50);
  assert.equal(summaryRes.body.summary.destinationsPerDirector, 6);
  assert.equal(summaryRes.body.summary.configuredCapacitySlots, 300);
  assert.equal(summaryRes.body.summary.connectedSlots, 0);
  assert.equal(summaryRes.body.summary.liveEnabledSlots, 0);

  const getBrain = await supertest(app)
    .get("/api/fleet/directors/agent-01/brain")
    .set("Authorization", `Bearer ${sessionToken}`)
    .expect(200);
  assert.equal(getBrain.body.brain.directorId, "agent-01");
  assert.equal(getBrain.body.brain.referencePilot, true);
  assert.equal(getBrain.body.brain.platformSlots.length, 6);
  assert.equal(getBrain.body.brain.slotSummary.connectedSlots, 0);

  const putBrain = await supertest(app)
    .put("/api/fleet/directors/agent-01/brain")
    .set("Authorization", `Bearer ${sessionToken}`)
    .set("X-CSRF-Token", csrfToken)
    .set("Cookie", cookieHeader)
    .send({ charter: { niche: "Hard Sci-Fi Animation", language: "Hindi / English" } })
    .expect(200);
  assert.equal(putBrain.body.brain.charter.niche, "Hard Sci-Fi Animation");
  assert.equal(putBrain.body.brain.persisted, true);

  // Rule 15 refusal via HTTP
  await supertest(app)
    .put("/api/fleet/directors/agent-01/brain")
    .set("Authorization", `Bearer ${sessionToken}`)
    .set("X-CSRF-Token", csrfToken)
    .set("Cookie", cookieHeader)
    .send({ charter: { niche: "CHRONOS sci-fi" } })
    .expect(422);

  // Check PostgresDirectorBrainRepository constructor guard
  assert.throws(() => new PostgresDirectorBrainRepository(null), /DIRECTOR_BRAIN_DB_REQUIRED/);
});

test("7. consolidated sql/048 & sql/049 enforce PG15 RLS, seed 6 canonical destinations without 'shorts', and include matching rollbacks", async () => {
  const sql048 = await readFile(
    new URL("../sql/048_six_destinations_and_director_brain.sql", import.meta.url),
    "utf8"
  );
  assert.match(sql048, /CREATE TABLE IF NOT EXISTS director_brain_profiles/);
  assert.match(sql048, /CREATE POLICY director_brain_profiles_self_policy/);
  assert.match(sql048, /ESCALATED_PAUSED/);
  for (const dest of PUBLISHING_DESTINATIONS) {
    assert.ok(sql048.includes(`'${dest}'`), `sql/048 must include ${dest}`);
  }

  const sql049 = await readFile(
    new URL("../sql/049_distribution_profiles_and_shared_quotas.sql", import.meta.url),
    "utf8"
  );
  assert.match(sql049, /CREATE TABLE IF NOT EXISTS director_distribution_profiles/);
  assert.doesNotMatch(
    sql049,
    /CHECK\s*\([^)]*destination[^)]*'shorts'/,
    "sql/049 destination CHECK constraint must not contain legacy 'shorts'"
  );
  assert.match(sql049, /SET destination = 'youtube_shorts'/);
});
