/**
 * Distribution Profiles (G1), Platform Capability Matrix & Compliance Audits (G3),
 * Credential Lifecycle Isolation (G5), and Shared Platform Quota Pools (G4) tests.
 */

process.env.STPH_DEMO_STORAGE = "1";
process.env.RATE_LIMIT_PER_MINUTE = "5000";
process.env.AUTH_RATE_LIMIT_PER_MINUTE = "5000";

const test = (await import("node:test")).default;
const assert = (await import("node:assert/strict")).default;
const supertest = (await import("supertest")).default;

const { createDemoStorageAdapter } = await import("../src/db/demoStorageAdapter.js");
const { runMigrations } = await import("../src/db/migrationRunner.js");
const { PostgresDistributionProfileRepository } = await import(
  "../src/publishing/postgresDistributionProfileRepository.js"
);
const { evaluateCredentialLifecycleAction } = await import(
  "../src/publishing/distributionProfileService.js"
);
const { PostgresSharedQuotaRepository } = await import(
  "../src/quotas/postgresSharedQuotaRepository.js"
);
const { default: app, configureRuntime, finalizeRuntimeStartup } = await import(
  "../src/catalog/server.js"
);

await configureRuntime();
await finalizeRuntimeStartup();

async function loginDemoOwner() {
  const loginRes = await supertest(app)
    .post("/api/auth/login")
    .send({
      email: "owner@stproduction.demo",
      password: process.env.STPH_DEMO_OWNER_PASSWORD || "demo-production-house-2026",
    })
    .expect(200);

  return {
    bearerToken: /session_token=([^;]+)/.exec(loginRes.headers["set-cookie"]?.[0] ?? "")?.[1] ?? "",
    csrfToken: loginRes.body.csrfToken,
    ownerId: loginRes.body.owner.id,
  };
}

test("Distribution profiles enforce fail-closed receipt verification, 6-state machine, suspended gate, Rule 15/17 & G3 over HTTP and repository", async () => {
  const { bearerToken, csrfToken } = await loginDemoOwner();

  // CSRF failure must fail closed with 403
  await supertest(app)
    .put("/api/distribution-profiles/profiles")
    .set("Authorization", `Bearer ${bearerToken}`)
    .send({ directorId: "agent-01", platform: "youtube" })
    .expect(403);

  // Rule 15 internal agent name rejection
  const r15 = await supertest(app)
    .put("/api/distribution-profiles/profiles")
    .set("Authorization", `Bearer ${bearerToken}`)
    .set("X-CSRF-Token", csrfToken)
    .send({
      directorId: "agent-01",
      platform: "youtube",
      accountRef: "JARVIS Official Channel",
    })
    .expect(422);
  assert.match(r15.body.error, /^PROFILE_INTERNAL_NAME_REJECTED/);

  // Rule 17 secret literal rejection
  const r17 = await supertest(app)
    .put("/api/distribution-profiles/profiles")
    .set("Authorization", `Bearer ${bearerToken}`)
    .set("X-CSRF-Token", csrfToken)
    .send({
      directorId: "agent-01",
      platform: "youtube",
      accountRef: "vault://secrets/youtube/agent-01",
    })
    .expect(422);
  assert.match(r17.body.error, /^PROFILE_SECRET_REJECTED/);

  // Upsert clean profile with public channel handle -> starts at access_unverified
  const upsertRes = await supertest(app)
    .put("/api/distribution-profiles/profiles")
    .set("Authorization", `Bearer ${bearerToken}`)
    .set("X-CSRF-Token", csrfToken)
    .send({
      directorId: "agent-01",
      platform: "youtube",
      destination: "youtube",
      accountRef: "@QuantumChronicles",
      language: "en",
      region: "global",
      allowedFormats: ["longform", "reels"],
    })
    .expect(201);
  assert.equal(upsertRes.body.profile.status, "access_unverified");

  // Transition to approved_private_only
  const privRes = await supertest(app)
    .post("/api/distribution-profiles/profiles/agent-01/youtube/transition")
    .set("Authorization", `Bearer ${bearerToken}`)
    .set("X-CSRF-Token", csrfToken)
    .send({
      targetStatus: "approved_private_only",
      reason: "Private OAuth rehearsal ready",
      ownerApproved: true,
    })
    .expect(200);
  assert.equal(privRes.body.profile.status, "approved_private_only");

  // Transition to live_enabled WITHOUT verified receipt -> fail closed 409 PROFILE_RECEIPT_REQUIRED
  const blockedLive = await supertest(app)
    .post("/api/distribution-profiles/profiles/agent-01/youtube/transition")
    .set("Authorization", `Bearer ${bearerToken}`)
    .set("X-CSRF-Token", csrfToken)
    .send({
      targetStatus: "live_enabled",
      reason: "Attempt without receipt",
      receiptId: "non-existent-receipt",
      ownerApproved: true,
    })
    .expect(409);
  assert.equal(blockedLive.body.error, "PROFILE_RECEIPT_REQUIRED");

  // G5 Credential lifecycle: refresh_failed isolates single Director to credentials_pending
  const failCred = await supertest(app)
    .post("/api/distribution-profiles/profiles/agent-01/youtube/credential-lifecycle")
    .set("Authorization", `Bearer ${bearerToken}`)
    .set("X-CSRF-Token", csrfToken)
    .send({
      action: "refresh_failed",
      reason: "OAuth credential lease expired",
    })
    .expect(200);
  assert.equal(failCred.body.profile.status, "credentials_pending");
  assert.equal(failCred.body.lifecycle.crossDirectorFallbackAllowed, false);

  // G5 revoke requires ownerApproved: true -> 403 OWNER_APPROVAL_REQUIRED
  const badRevoke = await supertest(app)
    .post("/api/distribution-profiles/profiles/agent-01/youtube/credential-lifecycle")
    .set("Authorization", `Bearer ${bearerToken}`)
    .set("X-CSRF-Token", csrfToken)
    .send({
      action: "revoke",
      reason: "Attempting unauthorized revoke",
    })
    .expect(403);
  assert.equal(badRevoke.body.error, "OWNER_APPROVAL_REQUIRED");

  // G3 Capabilities: verified without evidenceReceiptId fails 409
  await supertest(app)
    .put("/api/distribution-profiles/capabilities")
    .set("Authorization", `Bearer ${bearerToken}`)
    .set("X-CSRF-Token", csrfToken)
    .send({
      directorId: "agent-01",
      platform: "youtube",
      feature: "longform_upload",
      supportState: "verified",
    })
    .expect(409);

  // G3 Capabilities: verified WITH evidenceReceiptId succeeds 200
  const capOk = await supertest(app)
    .put("/api/distribution-profiles/capabilities")
    .set("Authorization", `Bearer ${bearerToken}`)
    .set("X-CSRF-Token", csrfToken)
    .send({
      directorId: "agent-01",
      platform: "youtube",
      feature: "longform_upload",
      supportState: "verified",
      evidenceReceiptId: "ev-upload-check-01",
    })
    .expect(200);
  assert.equal(capOk.body.capability.supportState, "verified");

  // Repository-level check: real verified receipt enables live_enabled and suspended recovery requires ownerApproved: true
  const db = createDemoStorageAdapter();
  await runMigrations(db);
  const ownerRow = await db.query(
    `INSERT INTO owners (email, password_hash, role, status) VALUES ($1, $2, 'owner', 'active') RETURNING id`,
    ["dist-test@stproduction.local", "hash-not-a-secret"]
  );
  const testOwnerId = ownerRow.rows[0].id;
  const repo = new PostgresDistributionProfileRepository(db);

  await repo.upsertProfile(testOwnerId, {
    directorId: "agent-03",
    platform: "youtube",
    accountRef: "@HistoryPulse",
  });
  await repo.transitionProfile(testOwnerId, "agent-03", "youtube", {
    targetStatus: "approved_private_only",
    reason: "Private upload ok",
    ownerApproved: true,
  });

  // Insert a real receipt row in evidence_events matching receiptId
  await db.query(
    `INSERT INTO evidence_events (subject_id, kind, classification, event_hash, payload) VALUES ($1, $2, $3, $4, $5::jsonb)`,
    ["rcpt-real-yt-001", "platform_publish", "verified", "rcpt-real-yt-001", JSON.stringify({ platform: "youtube" })]
  );

  const liveRes = await repo.transitionProfile(testOwnerId, "agent-03", "youtube", {
    targetStatus: "live_enabled",
    reason: "First real private receipt verified",
    receiptId: "rcpt-real-yt-001",
    ownerApproved: true,
  });
  assert.equal(liveRes.profile.status, "live_enabled");

  await repo.transitionProfile(testOwnerId, "agent-03", "youtube", {
    targetStatus: "suspended",
    reason: "Owner pause",
  });
  await assert.rejects(
    () =>
      repo.transitionProfile(testOwnerId, "agent-03", "youtube", {
        targetStatus: "approved_private_only",
        reason: "Resume without owner",
        ownerApproved: false,
      }),
    (err) => err.code === "OWNER_APPROVAL_REQUIRED"
  );
  const resumed = await repo.transitionProfile(testOwnerId, "agent-03", "youtube", {
    targetStatus: "approved_private_only",
    reason: "Resume by Owner",
    ownerApproved: true,
  });
  assert.equal(resumed.profile.status, "approved_private_only");

  // Direct pure G5 domain contract check
  const lifecycle = evaluateCredentialLifecycleAction({
    directorId: "agent-03",
    platform: "youtube",
    action: "refresh_succeeded",
    reason: "OAuth refresh OK",
    currentStatus: "approved_private_only",
  });
  assert.equal(lifecycle.nextStatus, "approved_private_only");
  assert.equal(lifecycle.crossDirectorFallbackAllowed, false);
});

test("G4 Shared platform quota pools enforce fair-share isolation, idempotency, commit, and release over HTTP", async () => {
  const { bearerToken, csrfToken } = await loginDemoOwner();

  const poolRes = await supertest(app)
    .put("/api/quotas/shared-pool/pools")
    .set("Authorization", `Bearer ${bearerToken}`)
    .set("X-CSRF-Token", csrfToken)
    .send({
      platform: "youtube",
      poolKey: "yt-global-shared",
      dailyLimitUnits: 10000,
      reservedHeadroomUnits: 1000,
      perDirectorFairShareUnits: 3200,
    })
    .expect(201);
  assert.equal(poolRes.body.pool.allocatableUnits, 9000);

  // agent-01 reserves 1600 twice (= 3200 = fair share)
  const r1 = await supertest(app)
    .post("/api/quotas/shared-pool/reserve")
    .set("Authorization", `Bearer ${bearerToken}`)
    .set("X-CSRF-Token", csrfToken)
    .send({
      platform: "youtube",
      poolKey: "yt-global-shared",
      directorId: "agent-01",
      operationKey: "video.insert",
      units: 1600,
      idempotencyKey: "res-a1-1",
    })
    .expect(201);
  assert.equal(r1.body.allowed, true);

  // Idempotent replay returns 200 without consuming extra quota
  const r1Replay = await supertest(app)
    .post("/api/quotas/shared-pool/reserve")
    .set("Authorization", `Bearer ${bearerToken}`)
    .set("X-CSRF-Token", csrfToken)
    .send({
      platform: "youtube",
      poolKey: "yt-global-shared",
      directorId: "agent-01",
      operationKey: "video.insert",
      units: 1600,
      idempotencyKey: "res-a1-1",
    })
    .expect(200);
  assert.equal(r1Replay.body.deduplicated, true);

  await supertest(app)
    .post("/api/quotas/shared-pool/reserve")
    .set("Authorization", `Bearer ${bearerToken}`)
    .set("X-CSRF-Token", csrfToken)
    .send({
      platform: "youtube",
      poolKey: "yt-global-shared",
      directorId: "agent-01",
      operationKey: "video.insert",
      units: 1600,
      idempotencyKey: "res-a1-2",
    })
    .expect(201);

  // Third request from agent-01 exceeds fair share -> 429 WAITING_FOR_QUOTA
  const blocked = await supertest(app)
    .post("/api/quotas/shared-pool/reserve")
    .set("Authorization", `Bearer ${bearerToken}`)
    .set("X-CSRF-Token", csrfToken)
    .send({
      platform: "youtube",
      poolKey: "yt-global-shared",
      directorId: "agent-01",
      operationKey: "video.insert",
      units: 1600,
      idempotencyKey: "res-a1-3",
    })
    .expect(429);
  assert.equal(blocked.body.status, "WAITING_FOR_QUOTA");
  assert.equal(blocked.body.reasonCode, "DIRECTOR_FAIR_SHARE_CEILING_REACHED");

  // agent-02 is completely unaffected and reserves cleanly
  const a2Res = await supertest(app)
    .post("/api/quotas/shared-pool/reserve")
    .set("Authorization", `Bearer ${bearerToken}`)
    .set("X-CSRF-Token", csrfToken)
    .send({
      platform: "youtube",
      poolKey: "yt-global-shared",
      directorId: "agent-02",
      operationKey: "video.insert",
      units: 1600,
      idempotencyKey: "res-a2-1",
    })
    .expect(201);
  assert.equal(a2Res.body.allowed, true);

  // Commit agent-01 reservation 1, release agent-02 reservation 1
  const committed = await supertest(app)
    .post(`/api/quotas/shared-pool/reservations/${r1.body.reservation.id}/commit`)
    .set("Authorization", `Bearer ${bearerToken}`)
    .set("X-CSRF-Token", csrfToken)
    .send({})
    .expect(200);
  assert.equal(committed.body.reservation.status, "committed");
  assert.equal(committed.body.pool.usedUnits, 1600);

  const released = await supertest(app)
    .post(`/api/quotas/shared-pool/reservations/${a2Res.body.reservation.id}/release`)
    .set("Authorization", `Bearer ${bearerToken}`)
    .set("X-CSRF-Token", csrfToken)
    .send({})
    .expect(200);
  assert.equal(released.body.reservation.status, "released");
  assert.equal(released.body.pool.reservedUnits, 1600);

  // Direct repository sanity check
  const db = createDemoStorageAdapter();
  await runMigrations(db);
  assert.ok(new PostgresSharedQuotaRepository(db));
});
