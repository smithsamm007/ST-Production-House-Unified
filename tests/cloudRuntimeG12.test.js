import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";

import {
  S3ObjectStorageAdapter,
  buildDirectorObjectKey,
  createObjectStorageFromEnv,
  signS3Request,
  validateObjectStorageEndpoint,
} from "../src/storage/objectStorage.js";
import { assertValidRuntimeEnv, validateRuntimeEnv } from "../src/runtime/envContract.js";
import { runWatchdogCycle } from "../src/runtime/watchdogEntrypoint.js";
import { runSchedulerCycle } from "../src/runtime/schedulerEntrypoint.js";
import {
  isVaultAdapterConfigured,
  loadVaultAdapterConfig,
} from "../src/credentials/vaultSecretManagerAdapter.js";
import {
  isSecretManagerConfigured,
  loadSecretManagerConfig,
  loadConfiguredSecretManager,
} from "../src/credentials/oauthSecretManagerAdapter.js";

test("G12 Object Storage: enforces HTTPS-only endpoints, fail-closed unconfigured behavior, and Rule 15 keys", () => {
  assert.throws(
    () => new S3ObjectStorageAdapter({ endpoint: "", bucket: "b" }),
    (err) => err.code === "OBJECT_STORAGE_UNCONFIGURED"
  );
  assert.equal(createObjectStorageFromEnv({}), null);

  assert.throws(
    () => validateObjectStorageEndpoint("http://r2.example.com", { NODE_ENV: "production" }),
    (err) => err.code === "OBJECT_STORAGE_HTTPS_REQUIRED"
  );
  assert.equal(
    validateObjectStorageEndpoint("https://acct.r2.cloudflarestorage.com/", { NODE_ENV: "production" }),
    "https://acct.r2.cloudflarestorage.com"
  );
  assert.equal(
    validateObjectStorageEndpoint("http://127.0.0.1:9000", { NODE_ENV: "development" }),
    "http://127.0.0.1:9000"
  );

  const key = buildDirectorObjectKey({
    ownerId: "owner-1",
    directorId: "agent-01",
    releaseId: "rel-42",
    artifactKind: "episode",
    version: "v2",
    filename: "master.mp4",
  });
  assert.equal(key, "stph/owners/owner-1/directors/agent-01/releases/rel-42/episode/v2/master.mp4");
  assert.throws(
    () =>
      buildDirectorObjectKey({
        ownerId: "owner-1",
        directorId: "../agent-02",
        releaseId: "rel-42",
        artifactKind: "episode",
        filename: "master.mp4",
      }),
    (err) => err.code === "OBJECT_STORAGE_KEY_INVALID"
  );
});

test("G12 Object Storage M6: SigV4 deterministic signing, upload/download round-trip SHA-256 verification, and tamper detection", async () => {
  const now = new Date("2026-12-06T12:00:00Z");
  const sigA = signS3Request({
    method: "PUT",
    url: "https://acct.r2.cloudflarestorage.com/st-media/test.bin",
    region: "auto",
    accessKeyId: "AKIAEXAMPLE123",
    secretAccessKey: "secret-example-key-value",
    payloadHash: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    nowDate: now,
  });
  const sigB = signS3Request({
    method: "PUT",
    url: "https://acct.r2.cloudflarestorage.com/st-media/test.bin",
    region: "auto",
    accessKeyId: "AKIAEXAMPLE123",
    secretAccessKey: "secret-example-key-value",
    payloadHash: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    nowDate: now,
  });
  assert.equal(sigA.authorization, sigB.authorization);
  assert.equal(sigA["x-amz-date"], "20261206T120000Z");

  const backingStore = new Map();
  const fakeFetch = async (url, init) => {
    if (init.method === "HEAD") {
      return { ok: true, status: 200, headers: new Map() };
    }
    if (init.method === "PUT") {
      backingStore.set(url, Buffer.from(init.body));
      return {
        ok: true,
        status: 200,
        headers: new Headers({ etag: '"etag-1"' }),
      };
    }
    if (init.method === "GET") {
      const data = backingStore.get(url);
      if (!data) return { ok: false, status: 404, headers: new Headers() };
      return {
        ok: true,
        status: 200,
        headers: new Headers(),
        arrayBuffer: async () => data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength),
      };
    }
    if (init.method === "DELETE") {
      backingStore.delete(url);
      return { ok: true, status: 204, headers: new Headers() };
    }
    throw new Error(`Unexpected method ${init.method}`);
  };

  const adapter = new S3ObjectStorageAdapter(
    {
      endpoint: "https://acct.r2.cloudflarestorage.com",
      bucket: "st-media",
      region: "auto",
      accessKeyId: "AKIAEXAMPLE123",
      secretAccessKey: "secret-example-key-value",
    },
    { fetchImpl: fakeFetch, env: { NODE_ENV: "production" } }
  );

  const health = await adapter.headBucket();
  assert.equal(health.healthy, true);

  const payload = Buffer.from("rendered-mp4-binary-payload-bytes");
  const expectedSha = createHash("sha256").update(payload).digest("hex");
  const uploadReceipt = await adapter.putObject({
    key: "owners/o1/directors/agent-01/ep.mp4",
    body: payload,
    contentType: "video/mp4",
  });
  assert.equal(uploadReceipt.sha256, expectedSha);
  assert.equal(uploadReceipt.sizeBytes, payload.length);

  const downloaded = await adapter.getObjectAndVerify({
    key: "owners/o1/directors/agent-01/ep.mp4",
    expectedSha256: expectedSha,
  });
  assert.equal(downloaded.verified, true);
  assert.equal(downloaded.sha256, expectedSha);

  const transfer = adapter.getTransferMetrics();
  assert.equal(transfer.bytesUploaded, payload.length);
  assert.equal(transfer.bytesDownloaded, payload.length);
  assert.equal(transfer.totalBandwidthBytes, payload.length * 2);

  // Tamper test: M6 must fail closed on SHA-256 mismatch.
  const fullUrl = "https://acct.r2.cloudflarestorage.com/st-media/owners/o1/directors/agent-01/ep.mp4";
  backingStore.set(fullUrl, Buffer.from("corrupted-bytes"));
  await assert.rejects(
    () =>
      adapter.getObjectAndVerify({
        key: "owners/o1/directors/agent-01/ep.mp4",
        expectedSha256: expectedSha,
      }),
    (err) => err.code === "OBJECT_STORAGE_HASH_MISMATCH"
  );

  const deleted = await adapter.deleteObject({ key: "owners/o1/directors/agent-01/ep.mp4" });
  assert.equal(deleted.deleted, true);
});

test("G12 Env Contract: enforces role-based fail-closed production custody and HTTPS guards", () => {
  const demoInProd = validateRuntimeEnv({
    role: "control-plane",
    env: { NODE_ENV: "production", STPH_DEMO_STORAGE: "1" },
  });
  assert.equal(demoInProd.ok, false);
  assert.equal(demoInProd.errors[0].code, "PRODUCTION_DEMO_STORAGE_REFUSED");

  const workerNoDb = validateRuntimeEnv({
    role: "worker",
    env: { NODE_ENV: "production" },
  });
  assert.equal(workerNoDb.ok, false);
  assert.ok(workerNoDb.errors.some((e) => e.code === "DATABASE_CONFIG_REQUIRED"));

  assert.throws(
    () =>
      assertValidRuntimeEnv({
        role: "scheduler",
        env: { NODE_ENV: "production", STPH_SCHEDULER_TICK_MINUTES: "0" },
      }),
    (err) => err.code === "RUNTIME_ENV_CONTRACT_FAILED"
  );

  const validWorker = validateRuntimeEnv({
    role: "worker",
    env: {
      NODE_ENV: "production",
      DATABASE_URL: "postgres://user:pass@pg.internal:5432/stph",
      STPH_OBJECT_STORAGE_ENDPOINT: "https://acct.r2.cloudflarestorage.com",
      STPH_OBJECT_STORAGE_BUCKET: "stph-media",
      STPH_OBJECT_STORAGE_ACCESS_KEY_ID: "key-id",
      STPH_OBJECT_STORAGE_SECRET_ACCESS_KEY: "key-secret",
      STPH_SECRET_MANAGER_ADAPTER: "vault-http",
      STPH_WORKER_CONCURRENCY: "2",
      STPH_WORKER_LEASE_SECONDS: "120",
    },
  });
  assert.equal(validWorker.ok, true);
  assert.equal(validWorker.objectStorageConfigured, true);
  assert.equal(validWorker.secretManagerConfigured, true);

  const watchdogInternalHttp = validateRuntimeEnv({
    role: "watchdog",
    env: {
      NODE_ENV: "production",
      DATABASE_URL: "postgres://user:pass@pg.internal:5432/stph",
      STPH_CONTROL_PLANE_HEALTH_URL: "http://control-plane:3000/api/ready",
      STPH_ALLOW_INTERNAL_HTTP: "1",
    },
  });
  assert.equal(watchdogInternalHttp.ok, true);

  const watchdogExternalHttp = validateRuntimeEnv({
    role: "watchdog",
    env: {
      NODE_ENV: "production",
      DATABASE_URL: "postgres://user:pass@pg.internal:5432/stph",
      STPH_CONTROL_PLANE_HEALTH_URL: "http://public.example.com/api/ready",
      STPH_ALLOW_INTERNAL_HTTP: "1",
    },
  });
  assert.equal(watchdogExternalHttp.ok, false);
  assert.ok(watchdogExternalHttp.errors.some((e) => e.code === "CONTROL_PLANE_HTTPS_REQUIRED"));
});

test("G12 Watchdog & Scheduler Cycles: automatic job/director lease recovery, heartbeat write, and honest degraded probing", async () => {
  const insertedHeartbeats = [];
  const fakeDb = {
    async query(sql, params = []) {
      if (sql.includes("SELECT 1")) return { rows: [{ "?column?": 1 }] };
      if (sql.includes("SELECT id FROM agents")) {
        return { rows: [{ id: "agent-01" }, { id: "agent-02" }] };
      }
      if (sql.includes("stalled_count")) {
        return { rows: [{ stalled_count: 1, dead_letter_count: 2 }] };
      }
      if (sql.includes("INSERT INTO cloud_watchdog_heartbeats")) {
        insertedHeartbeats.push(params);
        return { rows: [] };
      }
      return { rows: [] };
    },
  };

  const reclaimedCalls = [];
  const report = await runWatchdogCycle({
    db: fakeDb,
    fleetRepo: {
      async recoverExpiredLeases() {
        return [{ taskId: "task-1" }];
      },
    },
    objectStorage: {
      async headBucket() {
        return { healthy: true };
      },
    },
    controlPlaneHealthUrl: "https://control.st.local/api/ready",
    fetchImpl: async () => ({ ok: true }),
    reclaimJobsFn: async (_db, { agentId }) => {
      reclaimedCalls.push(agentId);
      return agentId === "agent-01" ? [{ id: "job-expired-1" }] : [];
    },
    instanceId: "watchdog-test-1",
    environmentLabel: "test",
    logger: { log() {} },
  });

  assert.equal(report.databaseHealthy, true);
  assert.equal(report.controlPlaneReady, true);
  assert.equal(report.objectStorageStatus, "healthy");
  assert.equal(report.reclaimedJobLeases, 1);
  assert.equal(report.recoveredDirectorTasks, 1);
  assert.equal(report.stalledJobsDetected, 1);
  assert.equal(report.deadLetterJobsDetected, 2);
  assert.deepEqual(reclaimedCalls, ["agent-01", "agent-02"]);
  assert.equal(insertedHeartbeats.length, 1);
  assert.equal(insertedHeartbeats[0][0], "watchdog-test-1");

  const degraded = await runWatchdogCycle({
    db: null,
    controlPlaneHealthUrl: "https://control.st.local/api/ready",
    fetchImpl: async () => ({ ok: false }),
    objectStorage: {
      async headBucket() {
        throw new Error("BUCKET_DOWN");
      },
    },
    logger: { log() {} },
  });
  assert.equal(degraded.databaseHealthy, false);
  assert.equal(degraded.controlPlaneReady, false);
  assert.equal(degraded.objectStorageStatus, "degraded");
  assert.ok(degraded.findings.some((f) => f.code === "DATABASE_UNCONFIGURED"));
  assert.ok(degraded.findings.some((f) => f.code === "CONTROL_PLANE_UNHEALTHY"));
  assert.ok(degraded.findings.some((f) => f.code === "OBJECT_STORAGE_DEGRADED"));

  await assert.rejects(
    () => runSchedulerCycle({ db: null }),
    (err) => err.code === "SCHEDULER_DATABASE_REQUIRED"
  );
});

test("G12 Option A Deployment Readiness: internal Vault DNS gate, Compose wiring, and CLOUD_RUNTIME_G12 schema accuracy", async () => {
  const internalVaultEnv = {
    STPH_SECRET_MANAGER_ADAPTER: "vault-http",
    STPH_SECRET_MANAGER_VAULT_ADDRESS: "http://vault:8200",
    STPH_SECRET_MANAGER_VAULT_TOKEN: "test-token-value",
  };
  assert.equal(
    isVaultAdapterConfigured(loadVaultAdapterConfig(internalVaultEnv), internalVaultEnv),
    false,
    "single-label internal HTTP Vault address must fail closed without STPH_ALLOW_INTERNAL_HTTP=1"
  );
  assert.equal(
    isSecretManagerConfigured(loadSecretManagerConfig(internalVaultEnv), internalVaultEnv),
    false
  );

  const optedInInternalEnv = { ...internalVaultEnv, STPH_ALLOW_INTERNAL_HTTP: "1" };
  assert.equal(
    isVaultAdapterConfigured(loadVaultAdapterConfig(optedInInternalEnv), optedInInternalEnv),
    true
  );
  assert.equal(
    isSecretManagerConfigured(loadSecretManagerConfig(optedInInternalEnv), optedInInternalEnv),
    true
  );
  const manager = await loadConfiguredSecretManager(optedInInternalEnv);
  assert.equal(manager.nonDurable, false);
  assert.match(manager.label, /vault-http/);

  const dottedInternalEnv = {
    STPH_SECRET_MANAGER_ADAPTER: "vault-http",
    STPH_SECRET_MANAGER_VAULT_ADDRESS: "http://vault.internal:8200",
    STPH_SECRET_MANAGER_VAULT_TOKEN: "test-token-value",
    STPH_ALLOW_INTERNAL_HTTP: "1",
  };
  assert.equal(
    isVaultAdapterConfigured(loadVaultAdapterConfig(dottedInternalEnv), dottedInternalEnv),
    false,
    "dotted non-loopback HTTP hosts remain rejected even when STPH_ALLOW_INTERNAL_HTTP=1"
  );

  const compose = readFileSync(path.join(process.cwd(), "docker-compose.yml"), "utf8");
  assert.match(compose, /\$\{STPH_BIND_HOST:-127\.0\.0\.1\}:\$\{PORT:-3000\}:3000/);
  assert.match(compose, /\$\{STPH_BIND_HOST:-127\.0\.0\.1\}:9000:9000/);
  assert.match(compose, /\$\{STPH_BIND_HOST:-127\.0\.0\.1\}:9001:9001/);
  assert.doesNotMatch(compose, /"127\.0\.0\.1:9000:9000"/);
  assert.doesNotMatch(compose, /"127\.0\.0\.1:9001:9001"/);
  assert.match(compose, /BOOTSTRAP_OWNER_EMAIL:/);
  assert.match(compose, /BOOTSTRAP_OWNER_PASSWORD:/);
  assert.match(compose, /STPH_OBJECT_STORAGE_FORCE_PATH_STYLE:/);
  assert.match(compose, /profiles:\s*\["vault"\]/);
  assert.match(compose, /image:\s*hashicorp\/vault:1\.18/);

  const g12Doc = readFileSync(path.join(process.cwd(), "docs/deployment/CLOUD_RUNTIME_G12.md"), "utf8");
  for (const staleIdentifier of [
    "watchdog_instance_id",
    "object_storage_ready",
    "stalled_jobs_count",
    "dlq_jobs_count",
    "recorded_at",
    "\"appliedCount\":53",
    "sql/001..053",
    "sql/001..049",
    "after `sql/049`",
    "49 active applied migrations",
    "51+ once telemetry/watchdog SQL are promoted",
  ]) {
    assert.equal(
      g12Doc.includes(staleIdentifier),
      false,
      `CLOUD_RUNTIME_G12.md must not reference stale identifier ${staleIdentifier}`
    );
  }
  assert.ok(g12Doc.includes("sql/001..050"));
  assert.ok(g12Doc.includes("after `sql/050`"));
  assert.ok(g12Doc.includes("50 active applied migrations"));
  assert.ok(g12Doc.includes("52 once telemetry/watchdog SQL are promoted"));
  assert.ok(g12Doc.includes("instance_id, control_plane_ready, database_healthy, object_storage_status"));
});
