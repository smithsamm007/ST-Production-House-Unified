/**
 * Evidence-Ledger Owner Dashboard Analytics tests:
 *   1. Pipeline 7-stage bucketing + stuck episode detection + Rule 2 unreceipted protection
 *   2. Publishing receipts over time (only verified platform receipts, deduplicated, unreceipted excluded)
 *   3. Approval queue age & 5-hour HERMES window state calculation
 *   4. Quota & cost rollups (shared YouTube API pool starvation guard, free-tier, measured telemetry)
 *   5. Companion Director x Platform status matrix + Rule 15/17 redaction enforcement
 *   6. HTTP route integration (GET /api/dashboard/ledger-charts auth fail-closed 401 -> 200)
 */

process.env.STPH_DEMO_STORAGE = "1";
process.env.RATE_LIMIT_PER_MINUTE = "5000";
process.env.AUTH_RATE_LIMIT_PER_MINUTE = "5000";

const test = (await import("node:test")).default;
const assert = (await import("node:assert/strict")).default;
const supertest = (await import("supertest")).default;

const {
  FIVE_HOURS_MS,
  PIPELINE_STAGES_ORDER,
  buildEvidenceDashboardAnalytics,
  mapStageToPipelineBucket,
} = await import("../src/analytics/evidenceDashboardAnalytics.js");

const { default: app, configureRuntime, finalizeRuntimeStartup } = await import("../src/catalog/server.js");

await configureRuntime();
await finalizeRuntimeStartup();

test("mapStageToPipelineBucket maps raw pipeline and release stages into the 7 canonical buckets", () => {
  assert.equal(mapStageToPipelineBucket("story"), "script");
  assert.equal(mapStageToPipelineBucket("audio"), "voice");
  assert.equal(mapStageToPipelineBucket("visual"), "visuals");
  assert.equal(mapStageToPipelineBucket("motion"), "visuals");
  assert.equal(mapStageToPipelineBucket("assembly"), "render");
  assert.equal(mapStageToPipelineBucket("rendering"), "render");
  assert.equal(mapStageToPipelineBucket("media_qc"), "qc");
  assert.equal(mapStageToPipelineBucket("review"), "awaiting_approval");
  assert.equal(mapStageToPipelineBucket("published"), "published");
  assert.equal(mapStageToPipelineBucket("unknown_stage"), null);
  assert.deepEqual(PIPELINE_STAGES_ORDER, [
    "script",
    "voice",
    "visuals",
    "render",
    "qc",
    "awaiting_approval",
    "published",
  ]);
});

test("buildEvidenceDashboardAnalytics enforces Rule 2 verified receipts, deduplication, and pipeline stuck tracking", () => {
  const now = new Date("2026-11-05T12:00:00.000Z");
  const analytics = buildEvidenceDashboardAnalytics({
    ownerId: "owner-1",
    now,
    agents: [
      { id: "agent-01", name: "JARVIS", enabled: true, secretLocator: "vault://agents/01" },
      { id: "agent-02", name: "SHERLOCK", enabled: true, secretLocator: "vault://agents/02" },
    ],
    channels: [
      { id: "ch-1", agentId: "agent-01", slug: "public-science", displayName: "Quantum Brief" },
      { id: "ch-2", agentId: "agent-02", slug: "public-mystery", displayName: "Case Archive" },
    ],
    releases: [
      { id: "rel-1", channelId: "ch-1", title: "Ep 1", status: "published", createdAt: "2026-11-01T10:00:00.000Z" },
      { id: "rel-2", channelId: "ch-1", title: "Ep 2", status: "in_production", createdAt: "2026-11-03T10:00:00.000Z" },
      // Claims published in DB but has NO verified receipt -> Rule 2 must NOT count as published
      { id: "rel-3", channelId: "ch-2", title: "Ep 3 unreceipted", status: "published", createdAt: "2026-11-04T10:00:00.000Z" },
      { id: "rel-4", channelId: "ch-2", title: "Ep 4 review", status: "review", createdAt: "2026-11-04T15:00:00.000Z" },
    ],
    pipelineEvents: [
      { releaseId: "rel-2", stage: "audio", status: "failed", detail: { errorCode: "TTS_TIMEOUT" }, createdAt: "2026-11-03T11:00:00.000Z" },
    ],
    evidenceEvents: [
      {
        id: "ev-pub-1",
        subjectId: "rel-1",
        kind: "platform_publish",
        occurredAt: "2026-11-02T09:00:00.000Z",
        payload: {
          ownerId: "owner-1",
          agentId: "agent-01",
          destination: "youtube",
          mode: "public",
          platformPostId: "yt_1001",
          platformUrl: "https://youtube.com/watch?v=yt_1001",
          providerResponseSha256: "sha256_abc123",
        },
      },
      {
        id: "ev-pub-unreceipted",
        subjectId: "rel-3",
        kind: "platform_publish",
        occurredAt: "2026-11-04T12:00:00.000Z",
        payload: {
          ownerId: "owner-1",
          agentId: "agent-02",
          destination: "youtube",
          // Missing platformPostId / providerResponseSha256 -> excluded!
        },
      },
    ],
    artifacts: [{ id: "art-1", releaseId: "rel-1" }],
    publishingRequests: [{ id: "pubreq-1", artifactId: "art-1", destination: "youtube", mode: "public", status: "succeeded" }],
    // Same post + sha256 as ev-pub-1 -> must deduplicate, never double count
    publishingReceipts: [
      {
        id: "rc-1",
        publishingRequestId: "pubreq-1",
        platformPostId: "yt_1001",
        platformUrl: "https://youtube.com/watch?v=yt_1001",
        providerResponseSha256: "sha256_abc123",
        receivedAt: "2026-11-02T09:00:05.000Z",
      },
    ],
  });

  // Rule 15 & Rule 17: internal names & vault locators must NEVER appear in serialized DTO
  const serialized = JSON.stringify(analytics);
  assert.doesNotMatch(serialized, /\bJARVIS\b/);
  assert.doesNotMatch(serialized, /\bSHERLOCK\b/);
  assert.doesNotMatch(serialized, /vault:\/\//);

  // Chart 1: Pipeline status per Director
  const d1 = analytics.pipelineByDirector.directors.find((d) => d.directorId === "agent-01");
  const d2 = analytics.pipelineByDirector.directors.find((d) => d.directorId === "agent-02");
  assert.equal(d1.displayLabel, "Quantum Brief");
  assert.equal(d1.stages.published, 1);
  assert.equal(d1.stages.voice, 1);
  assert.equal(d1.stuckCount, 1);
  assert.equal(d1.stuckDetails[0].reason, "TTS_TIMEOUT");

  assert.equal(d2.stages.published, 0, "unreceipted release must NOT count as published");
  assert.equal(d2.stages.awaiting_approval, 2);
  assert.equal(analytics.pipelineByDirector.totalStuckEpisodes, 1);

  // Chart 2: Publishing receipts over time
  assert.equal(analytics.receiptsOverTime.totalVerifiedReceipts, 1);
  assert.equal(analytics.receiptsOverTime.unreceiptedAttemptCount, 1);
  assert.deepEqual(analytics.receiptsOverTime.days, ["2026-11-02"]);
  assert.equal(analytics.receiptsOverTime.series.length, 1);
  assert.equal(analytics.receiptsOverTime.series[0].directorId, "agent-01");
  assert.equal(analytics.receiptsOverTime.series[0].points[0].count, 1);
  assert.equal(analytics.receiptsOverTime.series[0].points[0].cumulative, 1);
});

test("buildEvidenceDashboardAnalytics computes approval 5h windows, shared YouTube starvation guard, and platform matrix", () => {
  const now = new Date("2026-11-05T12:00:00.000Z");
  const twoHoursAgo = new Date(now.getTime() - 2 * 60 * 60 * 1000).toISOString();
  const sixHoursAgo = new Date(now.getTime() - 6 * 60 * 60 * 1000).toISOString();

  const analytics = buildEvidenceDashboardAnalytics({
    ownerId: "owner-1",
    now,
    agents: [
      { id: "agent-01", enabled: true },
      { id: "agent-02", enabled: true },
      { id: "agent-03", enabled: false },
    ],
    channels: [
      { id: "ch-1", agentId: "agent-01", slug: "ch-one", displayName: "Channel One" },
      { id: "ch-2", agentId: "agent-02", slug: "ch-two", displayName: "Channel Two" },
      { id: "ch-3", agentId: "agent-03", slug: "ch-three", displayName: "Channel Three" },
    ],
    approvals: [
      {
        id: "app-within",
        directorId: "agent-01",
        status: "AWAITING_OWNER",
        destinations: ["youtube"],
        artifactSha256: "abcdef1234567890",
        createdAt: twoHoursAgo,
        notifiedAt: twoHoursAgo,
        deadlineAt: new Date(Date.parse(twoHoursAgo) + FIVE_HOURS_MS).toISOString(),
      },
      {
        id: "app-expired",
        directorId: "agent-02",
        status: "AWAITING_OWNER",
        destinations: ["instagram"],
        artifactSha256: "fedcba0987654321",
        createdAt: sixHoursAgo,
        notifiedAt: sixHoursAgo,
        deadlineAt: new Date(Date.parse(sixHoursAgo) + FIVE_HOURS_MS).toISOString(),
      },
      {
        id: "app-pending-notify",
        directorId: "agent-02",
        status: "PENDING_NOTIFICATION",
        destinations: ["facebook"],
        createdAt: twoHoursAgo,
      },
    ],
    quotaLimits: [
      { agentId: "agent-01", provider: "youtube_data_api", usageCount: 8000, reservedCount: 500, quotaLimit: 10000, tier: "free" },
      { agentId: "agent-02", provider: "youtube_data_api", usageCount: 1000, reservedCount: 0, quotaLimit: 10000, tier: "free" },
      { agentId: "agent-01", provider: "gemini_image", usageCount: 40, reservedCount: 5, quotaLimit: 100, tier: "free", slot: "primary" },
    ],
    // Same (agent-01, gemini_image) in telemetry should NOT double-count against quotaLimits
    telemetryRows: [
      {
        directorId: "agent-01",
        completedVideoSeconds: 1800,
        vcpuMinutes: 12.5,
        gpuMinutes: 4.0,
        storageBytesWritten: 52428800,
        bandwidthBytes: 104857600,
        costBasis: "free_tier_zero_direct",
        currency: "USD",
        providerQuotaUsage: [{ provider: "gemini_image", used: 40 }],
      },
    ],
    youtubeAccounts: [
      { agentId: "agent-01", status: "connected", verifiedAt: "2026-11-01T00:00:00.000Z", channelHandle: "@channelone" },
      { agentId: "agent-02", status: "unconfigured", channelHandle: null },
    ],
  });

  // Chart 3: Approval Queue
  assert.equal(analytics.approvalQueue.summary.waitingCount, 3);
  assert.equal(analytics.approvalQueue.summary.withinWindowCount, 1);
  assert.equal(analytics.approvalQueue.summary.windowExpiredCount, 1);
  assert.equal(analytics.approvalQueue.summary.pendingNotificationCount, 1);
  assert.equal(analytics.approvalQueue.summary.oldestWaitingAgeMs, 6 * 60 * 60 * 1000);

  // Chart 4: Quota & Cost
  const yt = analytics.quotaAndCost.youtubePool;
  assert.equal(yt.totalUsedUnits, 9000);
  assert.equal(yt.totalReservedUnits, 500);
  assert.equal(yt.starvationRiskCount, 1);
  const ytD1 = yt.directors.find((d) => d.directorId === "agent-01");
  assert.equal(ytD1.starvationRisk, true);
  assert.equal(ytD1.shareOfPoolPct, 89.5);

  const geminiFree = analytics.quotaAndCost.freeTier.providers.find((p) => p.provider === "gemini_image");
  assert.equal(geminiFree.totalUsed, 40, "must not double count telemetry when provider_quota_limits exists");
  assert.equal(geminiFree.totalReserved, 5);

  const costD1 = analytics.quotaAndCost.cost.byDirector.find((c) => c.directorId === "agent-01");
  assert.equal(costD1.costBasis, "free_tier_zero_direct");
  assert.equal(costD1.recordedCostMinor, 0);
  assert.equal(costD1.vcpuMinutes, 12.5);

  // Companion Matrix
  const m1 = analytics.platformMatrix.rows.find((r) => r.directorId === "agent-01");
  const m2 = analytics.platformMatrix.rows.find((r) => r.directorId === "agent-02");
  const m3 = analytics.platformMatrix.rows.find((r) => r.directorId === "agent-03");
  assert.equal(m1.platforms.youtube.state, "approved_private_only");
  assert.equal(m1.platforms.instagram.state, "not_configured");
  assert.equal(m2.platforms.youtube.state, "credentials_pending");
  assert.equal(m3.platforms.youtube.state, "suspended");
});

test("GET /api/dashboard/ledger-charts fails closed without session and serves ledger analytics when authenticated", async () => {
  await supertest(app).get("/api/dashboard/ledger-charts").expect(401);

  const loginRes = await supertest(app)
    .post("/api/auth/login")
    .send({
      email: "owner@stproduction.demo",
      password: process.env.STPH_DEMO_OWNER_PASSWORD || "demo-production-house-2026",
    })
    .expect(200);

  const cookieHeader = loginRes.headers["set-cookie"]?.[0] ?? "";
  const sessionToken = /session_token=([^;]+)/.exec(cookieHeader)?.[1] ?? "";
  assert.ok(sessionToken);

  const res = await supertest(app)
    .get("/api/dashboard/ledger-charts")
    .set("Authorization", `Bearer ${sessionToken}`)
    .expect(200);

  assert.ok(res.body.generatedAt);
  assert.deepEqual(res.body.pipelineByDirector.stagesOrder, PIPELINE_STAGES_ORDER);
  assert.ok(Array.isArray(res.body.pipelineByDirector.directors));
  assert.equal(typeof res.body.receiptsOverTime.totalVerifiedReceipts, "number");
  assert.equal(res.body.approvalQueue.fiveHourWindowMs, FIVE_HOURS_MS);
  assert.ok(res.body.quotaAndCost.youtubePool);
  assert.deepEqual(res.body.platformMatrix.platforms, [
    "instagram",
    "facebook",
    "bilibili",
    "youtube",
    "youtube_shorts",
    "snapchat",
  ]);
  assert.ok(res.body.platformMatrix.destinationCapacity);
  assert.equal(res.body.platformMatrix.destinationCapacity.destinationsPerDirector, 6);
  assert.equal(res.body.platformMatrix.destinationCapacity.connectedSlots, 0);
});
