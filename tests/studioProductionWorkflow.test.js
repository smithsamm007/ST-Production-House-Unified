/**
 * End-to-end Director Brain Studio Pipeline + 5h Owner/HERMES Approval Workflow tests.
 *
 * Verifies:
 *   1. Studio pipeline generation via server-side Gemini (`gemini-4-hydrogen`) +
 *      Rule 15 codename scrubbing + Rule 17 secret redaction + honest deterministic fallback.
 *   2. Full HTTP workflow under demo preview adapter (`STPH_DEMO_STORAGE=1`):
 *      - Channel -> Release -> Run Studio Pipeline -> 6 inspectable deliverables
 *      - Artifact content inspection + owner-isolation 404
 *      - Auto-submission into 5-hour Owner approval gate across all 6 destinations
 *      - Hash-bound Owner APPROVE (`409` on mismatch, `200 OWNER_APPROVED` on match)
 *      - Simulated 5h timeout + HERMES deadline cycle with no opt-in policy
 *        (`ESCALATED_PAUSED`, non-terminal, still Owner-approvable).
 */

process.env.STPH_DEMO_STORAGE = "1";
process.env.RATE_LIMIT_PER_MINUTE = "5000";
process.env.AUTH_RATE_LIMIT_PER_MINUTE = "5000";

const test = (await import("node:test")).default;
const assert = (await import("node:assert/strict")).default;
const supertest = (await import("supertest")).default;
const { generateStudioEpisodePackage } = await import("../src/pipeline/studioProductionEngine.js");
const { PUBLISHING_DESTINATIONS } = await import("../src/publishing/destinationCatalog.js");
const { default: app, configureRuntime, finalizeRuntimeStartup } = await import("../src/catalog/server.js");

await configureRuntime();
await finalizeRuntimeStartup();

const DEMO_EMAIL = "owner@stproduction.demo";
const DEMO_PASSWORD = process.env.STPH_DEMO_OWNER_PASSWORD || "demo-production-house-2026";

async function loginDemoOwner() {
  const response = await supertest(app).post("/api/auth/login").send({
    email: DEMO_EMAIL,
    password: DEMO_PASSWORD,
  });
  assert.equal(response.status, 200, "demo owner login must succeed");
  const cookieHeader = response.headers["set-cookie"]?.[0] ?? "";
  const sessionToken = /session_token=([^;]+)/.exec(cookieHeader)?.[1] ?? "";
  assert.ok(sessionToken, "session cookie required");
  assert.ok(response.body.csrfToken, "csrfToken required");
  return {
    Authorization: `Bearer ${sessionToken}`,
    "x-csrf-token": response.body.csrfToken,
  };
}

test("generateStudioEpisodePackage calls Gemini, scrubs Rule 15 codenames / secrets, and maps 6 destinations", async () => {
  const calls = [];
  const stubFetch = async (url, init) => {
    calls.push({ url, headers: init.headers, body: JSON.parse(init.body) });
    return new Response(
      JSON.stringify({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    premise: "JARVIS opens the Tokyo Signal arc with secret Bearer sk_test_secretvalue123456.",
                    audienceHook: "Can SORA decode the midnight broadcast in time?",
                    continuitySummary: "Season 1 continuity anchored cleanly.",
                    beats: [
                      { beat: 1, name: "Cold Signal", summary: "Radio tower pulses at 02:00 UTC." },
                      { beat: 2, name: "Trace", summary: "Protagonist isolates the carrier wave." },
                    ],
                    frames: [
                      {
                        frame: 1,
                        beat: "Cold Signal",
                        shotType: "Wide",
                        aspectRatio: "16:9",
                        durationSeconds: 15,
                        visualPrompt: "Rain-soaked anime skyline overlooking neon tower.",
                        cameraMotion: "Slow pan",
                      },
                    ],
                    narrationSegments: [
                      {
                        segment: 1,
                        beat: "Cold Signal",
                        text: "At two in the morning, JARVIS noticed the tower humming.",
                        plannedSeconds: 45,
                      },
                    ],
                    reels: [
                      {
                        reelKey: "content_reel_1",
                        kind: "episode_highlight",
                        aspectRatio: "9:16",
                        durationSeconds: 35,
                        hook: "Three seconds before the grid went dark.",
                        targetDestinations: ["youtube_shorts", "instagram", "facebook", "snapchat", "bilibili"],
                      },
                    ],
                    disclosures: ["Includes AI-assisted production planning."],
                    qcNotes: ["All 6 slots aligned."],
                  }),
                },
              ],
            },
          },
        ],
        usageMetadata: { totalTokenCount: 320 },
      }),
      { status: 200, headers: { "content-type": "application/json" } }
    );
  };

  const pkg = await generateStudioEpisodePackage({
    release: {
      id: "rel-gemini-1",
      channelId: "ch-1",
      agentId: "agent-01",
      title: "Midnight Signal",
      season: 1,
      episode: 1,
    },
    channel: {
      id: "ch-1",
      agentId: "agent-01",
      displayName: "Neon Pulse Anime",
      language: "English",
    },
    geminiConfig: {
      apiKey: "unit-test-key-never-real",
      model: "gemini-4-hydrogen",
      fetchImpl: stubFetch,
    },
  });

  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /models\/gemini-4-hydrogen:generateContent$/);
  assert.equal(calls[0].headers["x-goog-api-key"], "unit-test-key-never-real");
  assert.equal(calls[0].headers["user-agent"], "aistudio-build");

  assert.equal(pkg.generationMode, "gemini_studio_generated");
  assert.equal(pkg.model, "gemini-4-hydrogen");
  assert.equal(pkg.providerFallbackReason, null);
  assert.equal(pkg.assemblyManifest.ffprobeVerified, false);
  assert.equal(pkg.reelsPlan.canonicalDestinations.length, 6);
  for (const dest of PUBLISHING_DESTINATIONS) {
    assert.ok(pkg.reelsPlan.canonicalDestinations.includes(dest));
  }

  const serialized = JSON.stringify(pkg);
  assert.doesNotMatch(serialized, /\bJARVIS\b/i, "Rule 15 codename must be scrubbed");
  assert.doesNotMatch(serialized, /sk_test_secretvalue123456/, "Rule 17 secret must be redacted");
});

test("generateStudioEpisodePackage falls back honestly without API key or on provider failure", async () => {
  const noKeyPkg = await generateStudioEpisodePackage({
    release: {
      id: "rel-nokey",
      channelId: "ch-1",
      agentId: "agent-01",
      title: "Quiet Dawn",
      season: 1,
      episode: 2,
    },
    geminiConfig: { apiKey: "" },
  });
  assert.equal(noKeyPkg.generationMode, "deterministic_local");
  assert.equal(noKeyPkg.providerFallbackReason, "GEMINI_API_KEY_NOT_CONFIGURED");
  assert.equal(noKeyPkg.assemblyManifest.ffprobeVerified, false);

  const errPkg = await generateStudioEpisodePackage({
    release: {
      id: "rel-err",
      channelId: "ch-1",
      agentId: "agent-01",
      title: "Storm Relay",
      season: 1,
      episode: 3,
    },
    geminiConfig: {
      apiKey: "unit-test-key",
      fetchImpl: async () => new Response("upstream error", { status: 500 }),
    },
  });
  assert.equal(errPkg.generationMode, "deterministic_local");
  assert.ok(errPkg.providerFallbackReason, "provider failure reason must be recorded");
});

test("HTTP workflow: run studio pipeline -> inspect deliverable -> 5h Owner APPROVE and HERMES timeout evaluation", async () => {
  const auth = await loginDemoOwner();

  const channelsRes = await supertest(app).get("/api/channels").set(auth).expect(200);
  const channel = channelsRes.body.channels[0];
  assert.ok(channel?.id, "demo owner has at least one channel");

  // 1. Queue episode 1
  const ep1Res = await supertest(app)
    .post("/api/productions")
    .set(auth)
    .send({
      channelId: channel.id,
      title: "Studio Verification Episode One",
      season: 1,
      episode: 801,
    })
    .expect(201);
  const release1 = ep1Res.body.production;
  assert.ok(release1?.id);

  // 2. Run 7-mode Studio Pipeline (produces 6 stage artifacts + opens 5h approval gate)
  const run1Res = await supertest(app)
    .post(`/api/productions/${encodeURIComponent(release1.id)}/run`)
    .set(auth)
    .send({})
    .expect(200);

  assert.equal(run1Res.body.production.status, "review");
  assert.equal(run1Res.body.artifacts, 6);
  assert.ok(
    run1Res.body.generationMode === "gemini_studio_generated" ||
      run1Res.body.generationMode === "deterministic_local"
  );
  assert.ok(run1Res.body.approval?.approvalId, "pipeline run opens 5h approval request");
  assert.equal(run1Res.body.approval.status, "AWAITING_OWNER");
  assert.equal(run1Res.body.approval.destinations.length, 6);

  // Verify exact 5h window (18000s) between notifiedAt and deadlineAt
  const notifiedMs = new Date(run1Res.body.approval.notifiedAt).getTime();
  const deadlineMs = new Date(run1Res.body.approval.deadlineAt).getTime();
  assert.equal(deadlineMs - notifiedMs, 5 * 60 * 60 * 1000);

  // 3. Inspect production detail & deliverable artifact content
  const detailRes = await supertest(app)
    .get(`/api/productions/${encodeURIComponent(release1.id)}`)
    .set(auth)
    .expect(200);
  assert.equal(detailRes.body.artifacts.length, 6);
  const storyMeta = detailRes.body.artifacts.find((a) => a.stage === "story");
  assert.ok(storyMeta?.id);

  const artifactRes = await supertest(app)
    .get(`/api/productions/${encodeURIComponent(release1.id)}/artifacts/${encodeURIComponent(storyMeta.id)}`)
    .set(auth)
    .expect(200);
  assert.ok(artifactRes.body.artifact.content?.premise);
  assert.ok(Array.isArray(artifactRes.body.artifact.content?.beats));

  // Unauthenticated artifact read refuses cleanly
  await supertest(app)
    .get(`/api/productions/${encodeURIComponent(release1.id)}/artifacts/${encodeURIComponent(storyMeta.id)}`)
    .expect(401);

  // 4. Owner approval binds strictly to exact artifactSha256
  const approvalId1 = run1Res.body.approval.approvalId;
  const wrongHash = "0".repeat(64);
  const mismatchRes = await supertest(app)
    .post(`/api/publishing-approvals/requests/${encodeURIComponent(approvalId1)}/owner-decision`)
    .set(auth)
    .send({
      decision: "APPROVE",
      artifactSha256: wrongHash,
      reason: "Mismatched hash check",
    })
    .expect(409);
  assert.equal(mismatchRes.body.code, "ARTIFACT_HASH_MISMATCH");

  const approveRes = await supertest(app)
    .post(`/api/publishing-approvals/requests/${encodeURIComponent(approvalId1)}/owner-decision`)
    .set(auth)
    .send({
      decision: "APPROVE",
      artifactSha256: run1Res.body.approval.artifactSha256,
      reason: "Owner reviewed script and 6-slot manifest",
    })
    .expect(200);
  assert.equal(approveRes.body.request.status, "OWNER_APPROVED");
  assert.equal(approveRes.body.request.publishingAuthorized, true);

  // 5. Queue episode 2 -> run -> simulate 5h elapsed -> run HERMES deadline cycle
  const ep2Res = await supertest(app)
    .post("/api/productions")
    .set(auth)
    .send({
      channelId: channel.id,
      title: "Studio Verification Episode Two",
      season: 1,
      episode: 802,
    })
    .expect(201);
  const run2Res = await supertest(app)
    .post(`/api/productions/${encodeURIComponent(ep2Res.body.production.id)}/run`)
    .set(auth)
    .send({})
    .expect(200);
  const approvalId2 = run2Res.body.approval.approvalId;
  assert.equal(run2Res.body.approval.delegatedPolicyId, null, "pol-default-publishing must never be auto-created");

  await supertest(app)
    .post(`/api/publishing-approvals/requests/${encodeURIComponent(approvalId2)}/simulate-timeout`)
    .set(auth)
    .send({})
    .expect(200);

  const cycleRes = await supertest(app)
    .post("/api/publishing-approvals/deadline/run")
    .set(auth)
    .send({})
    .expect(200);
  assert.ok(cycleRes.body.cycle?.claimed >= 1);

  const afterCycle = await supertest(app)
    .get(`/api/publishing-approvals/requests/${encodeURIComponent(approvalId2)}`)
    .set(auth)
    .expect(200);
  assert.equal(afterCycle.body.request.status, "ESCALATED_PAUSED");
  assert.equal(afterCycle.body.request.hermesDecision, "ESCALATE_PAUSE");
  assert.equal(afterCycle.body.request.publishingAuthorized, false);
  assert.ok(Array.isArray(afterCycle.body.request.decisionReasonCodes));
  assert.ok(afterCycle.body.request.decisionReasonCodes.length > 0);

  // ESCALATED_PAUSED is non-terminal: Owner can still explicitly APPROVE afterwards.
  const lateApproveRes = await supertest(app)
    .post(`/api/publishing-approvals/requests/${encodeURIComponent(approvalId2)}/owner-decision`)
    .set(auth)
    .send({
      decision: "APPROVE",
      artifactSha256: run2Res.body.approval.artifactSha256,
      reason: "Explicit Owner approval after ESCALATED_PAUSED escalation",
    })
    .expect(200);
  assert.equal(lateApproveRes.body.request.status, "OWNER_APPROVED");
  assert.equal(lateApproveRes.body.request.publishingAuthorized, true);
});
