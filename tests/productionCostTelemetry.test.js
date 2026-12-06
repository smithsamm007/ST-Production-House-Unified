import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import supertest from "supertest";

import {
  TELEMETRY_COST_BASIS,
  buildMeasurementSnapshot,
  computeCostPerCompletedMinuteMinor,
  summarizeProductionTelemetry,
  toSafeProductionTelemetryDto,
  validateProductionTelemetryInput,
} from "../src/production/productionCostTelemetry.js";
import { createTelemetryRouter } from "../src/api/telemetryRouter.js";

test("G10: unmeasured fields remain null/'unknown' and never coerce to zero", () => {
  const validated = validateProductionTelemetryInput({
    directorId: "agent-01",
    idempotencyKey: "run-001-telemetry",
    releaseId: "rel-001",
    productionRunId: "prod-run-001",
    environmentLabel: "sandbox-node22",
    completedVideoSeconds: 1800,
    storageBytesWritten: 45_000_000,
  });

  const dto = toSafeProductionTelemetryDto({
    id: "tel-1",
    owner_id: "owner-1",
    director_id: validated.directorId,
    idempotency_key: validated.idempotencyKey,
    release_id: validated.releaseId,
    production_run_id: validated.productionRunId,
    artifact_sha256: validated.artifactSha256,
    completed_video_seconds: validated.completedVideoSeconds,
    render_wall_clock_ms: validated.renderWallClockMs,
    vcpu_minutes: validated.vcpuMinutes,
    gpu_minutes: validated.gpuMinutes,
    storage_bytes_written: validated.storageBytesWritten,
    storage_bytes_retained: validated.storageBytesRetained,
    object_count: validated.objectCount,
    provider_quota_usage: validated.providerQuotaUsage,
    cost_basis: validated.costBasis,
    currency: validated.currency,
    recorded_cost_minor: validated.recordedCostMinor,
    cost_per_completed_minute_minor: validated.costPerCompletedMinuteMinor,
    environment_label: validated.environmentLabel,
    measurement_conditions: validated.measurementConditions,
    recorded_at: "2026-12-06T12:00:00Z",
  });

  assert.equal(dto.completedVideoSeconds, 1800);
  assert.equal(dto.completedVideoStatus, "measured");
  assert.equal(dto.renderWallClockMs, null);
  assert.equal(dto.renderWallClockStatus, "unknown");
  assert.equal(dto.vcpuMinutes, null);
  assert.equal(dto.vcpuMinutesStatus, "unknown");
  assert.equal(dto.gpuMinutes, null);
  assert.equal(dto.gpuMinutesStatus, "unknown");
  assert.equal(dto.recordedCostMinor, null);
  assert.equal(dto.costPerCompletedMinuteMinor, null);
  assert.equal(dto.costPerCompletedMinuteStatus, "unknown");
});

test("G10: computes exact cost per completed minute on actual_recorded_cost and free_tier_zero_direct", () => {
  assert.deepEqual(TELEMETRY_COST_BASIS, [
    "actual_recorded_cost",
    "free_tier_zero_direct",
    "unknown",
  ]);

  const paid = validateProductionTelemetryInput({
    directorId: "agent-01",
    idempotencyKey: "run-paid-1",
    releaseId: "rel-paid-1",
    productionRunId: "prod-paid-1",
    artifactSha256: "a".repeat(64),
    completedVideoSeconds: 1800,
    renderWallClockMs: 120_000,
    vcpuMinutes: 1.5,
    gpuMinutes: null,
    storageBytesWritten: 120_000_000,
    storageBytesRetained: 120_000_000,
    objectCount: 4,
    providerQuotaUsage: [{ provider: "gemini-text", unit: "requests", unitsConsumed: 12 }],
    costBasis: "actual_recorded_cost",
    currency: "USD",
    recordedCostMinor: 450,
    environmentLabel: "cloud-worker-1",
  });
  assert.equal(paid.costPerCompletedMinuteMinor, 15);

  const freeTier = validateProductionTelemetryInput({
    directorId: "agent-01",
    idempotencyKey: "run-free-1",
    releaseId: "rel-free-1",
    productionRunId: "prod-free-1",
    completedVideoSeconds: 3000,
    costBasis: "free_tier_zero_direct",
    currency: "USD",
    environmentLabel: "cloud-free-tier",
  });
  assert.equal(freeTier.recordedCostMinor, 0);
  assert.equal(freeTier.costPerCompletedMinuteMinor, 0);

  assert.equal(
    computeCostPerCompletedMinuteMinor({
      costBasis: "actual_recorded_cost",
      recordedCostMinor: 100,
      completedVideoSeconds: 0,
    }),
    null
  );
});

test("G10: enforces Rules 15 & 17 and cost basis consistency", () => {
  assert.throws(
    () =>
      validateProductionTelemetryInput({
        directorId: "agent-01",
        idempotencyKey: "bad-unknown-cost",
        releaseId: "rel-1",
        productionRunId: "run-1",
        costBasis: "unknown",
        recordedCostMinor: 10,
        environmentLabel: "local",
      }),
    (err) => err.code === "TELEMETRY_UNKNOWN_BASIS_CANNOT_HAVE_COST"
  );

  assert.throws(
    () =>
      validateProductionTelemetryInput({
        directorId: "agent-01",
        idempotencyKey: "bad-secret",
        releaseId: "rel-1",
        productionRunId: "run-1",
        environmentLabel: "vault://secrets/key",
      }),
    (err) => err.code === "TELEMETRY_SECRET_REJECTED"
  );

  assert.throws(
    () =>
      validateProductionTelemetryInput({
        directorId: "agent-01",
        idempotencyKey: "bad-agent-name",
        releaseId: "rel-1",
        productionRunId: "run-1",
        environmentLabel: "render-on-jarvis",
      }),
    (err) => err.code === "TELEMETRY_INTERNAL_NAME_REJECTED"
  );
});

test("G10: buildMeasurementSnapshot & summarizeProductionTelemetry report real metrics and unknowns honestly", () => {
  const snap = buildMeasurementSnapshot({
    startedMs: 1000,
    finishedMs: 31_000,
    cpuDeltaMicros: { user: 15_000_000, system: 15_000_000 },
    completedVideoSeconds: 1800,
    storageBytesWritten: 90_000_000,
    storageBytesRetained: 90_000_000,
    objectCount: 4,
    providerQuotaUsage: [{ provider: "espeak-ng", unit: "runs", unitsConsumed: 2 }],
    costBasis: "unknown",
    environmentLabel: "sandbox-m1",
  });

  assert.equal(snap.renderWallClockMs, 30_000);
  assert.equal(snap.vcpuMinutes, 0.5);
  assert.equal(snap.gpuMinutes, null);
  assert.equal(snap.gpuMinutesStatus, "unknown");
  assert.equal(snap.costPerCompletedMinuteMinor, null);
  assert.equal(snap.costPerCompletedMinuteStatus, "unknown");

  const summary = summarizeProductionTelemetry([
    {
      id: "t1",
      ownerId: "o1",
      directorId: "agent-01",
      idempotencyKey: "k1",
      releaseId: "r1",
      productionRunId: "p1",
      completedVideoSeconds: 1800,
      renderWallClockMs: 60_000,
      vcpuMinutes: 1.0,
      gpuMinutes: null,
      storageBytesWritten: 60_000_000,
      storageBytesRetained: 60_000_000,
      objectCount: 4,
      providerQuotaUsage: [{ provider: "yt", unit: "units", unitsConsumed: 1600 }],
      costBasis: "actual_recorded_cost",
      currency: "USD",
      recordedCostMinor: 300,
      costPerCompletedMinuteMinor: 10,
      environmentLabel: "worker-1",
      measurementConditions: {},
      recordedAt: "2026-12-06T12:00:00Z",
    },
  ]);

  assert.equal(summary.runCount, 1);
  assert.equal(summary.averageStorageBytesPerCompletedMinute, 2_000_000);
  assert.equal(summary.averageWallClockSecondsPerCompletedMinute, 2);
  assert.equal(summary.unknownMetricRuns, 1); // gpuMinutes was null -> unknown
  assert.equal(summary.totalGpuMinutes, null);
  assert.equal(summary.byCurrency.USD.costPerCompletedMinuteMinor, 10);
  assert.equal(summary.providerQuotaTotals[0].totalUnitsConsumed, 1600);
});

test("G10 HTTP router: enforces auth, CSRF, fail-closed 503 without DB, and records idempotent telemetry", async () => {
  const unavailableApp = express();
  unavailableApp.use(
    "/api/telemetry",
    createTelemetryRouter({
      repository: null,
      getOwnerId: () => "owner-1",
      verifyCsrf: () => true,
    })
  );
  const res503 = await supertest(unavailableApp).get("/api/telemetry");
  assert.equal(res503.status, 503);
  assert.equal(res503.body.error, "TELEMETRY_STORAGE_UNAVAILABLE");

  const stored = [];
  const audits = [];
  const fakeRepo = {
    async recordTelemetry(ownerId, input) {
      const existing = stored.find(
        (r) => r.ownerId === ownerId && r.idempotencyKey === input.idempotencyKey
      );
      if (existing) return { deduplicated: true, record: existing };
      const validated = validateProductionTelemetryInput(input);
      const record = toSafeProductionTelemetryDto({
        id: `tel-${stored.length + 1}`,
        ownerId,
        ...validated,
        recordedAt: "2026-12-06T12:00:00Z",
      });
      stored.push(record);
      return { deduplicated: false, record };
    },
    async listTelemetry(ownerId, { directorId = null } = {}) {
      return stored.filter((r) => r.ownerId === ownerId && (!directorId || r.directorId === directorId));
    },
    async summarizeTelemetry(ownerId, { directorId = null } = {}) {
      const rows = await this.listTelemetry(ownerId, { directorId });
      return { directorId, summary: summarizeProductionTelemetry(rows) };
    },
  };

  const app = express();
  app.use(
    "/api/telemetry",
    createTelemetryRouter({
      repository: fakeRepo,
      getOwnerId: (req) => req.headers["x-test-owner"] ?? null,
      verifyCsrf: (req) => req.headers["x-csrf-token"] === "valid-csrf",
      recordAuditEvent: async (evt) => {
        audits.push(evt);
      },
    })
  );

  const unauth = await supertest(app).get("/api/telemetry");
  assert.equal(unauth.status, 401);

  const noCsrf = await supertest(app)
    .post("/api/telemetry")
    .set("x-test-owner", "owner-1")
    .send({ directorId: "agent-01" });
  assert.equal(noCsrf.status, 403);

  const created = await supertest(app)
    .post("/api/telemetry")
    .set("x-test-owner", "owner-1")
    .set("x-csrf-token", "valid-csrf")
    .send({
      directorId: "agent-01",
      idempotencyKey: "run-100",
      releaseId: "rel-100",
      productionRunId: "prod-100",
      completedVideoSeconds: 1800,
      renderWallClockMs: 90_000,
      storageBytesWritten: 30_000_000,
      costBasis: "actual_recorded_cost",
      currency: "USD",
      recordedCostMinor: 600,
      environmentLabel: "cloud-runner-1",
    });
  assert.equal(created.status, 201);
  assert.equal(created.body.deduplicated, false);
  assert.equal(created.body.record.costPerCompletedMinuteMinor, 20);
  assert.equal(audits.length, 1);

  const replay = await supertest(app)
    .post("/api/telemetry")
    .set("x-test-owner", "owner-1")
    .set("x-csrf-token", "valid-csrf")
    .send({
      directorId: "agent-01",
      idempotencyKey: "run-100",
      releaseId: "rel-100",
      productionRunId: "prod-100",
      completedVideoSeconds: 1800,
      costBasis: "actual_recorded_cost",
      currency: "USD",
      recordedCostMinor: 600,
      environmentLabel: "cloud-runner-1",
    });
  assert.equal(replay.status, 200);
  assert.equal(replay.body.deduplicated, true);
  assert.equal(audits.length, 1);

  const summary = await supertest(app)
    .get("/api/telemetry/summary?directorId=agent-01")
    .set("x-test-owner", "owner-1");
  assert.equal(summary.status, 200);
  assert.equal(summary.body.summary.byCurrency.USD.costPerCompletedMinuteMinor, 20);
});

test("G10 bandwidth: records measured bandwidthBytes or keeps null/'unknown' without zero coercion", () => {
  const unmeasured = validateProductionTelemetryInput({
    directorId: "agent-01",
    idempotencyKey: "bw-unknown",
    releaseId: "rel-bw-1",
    productionRunId: "run-bw-1",
    environmentLabel: "worker-1",
  });
  assert.equal(unmeasured.bandwidthBytes, null);

  const measured = validateProductionTelemetryInput({
    directorId: "agent-01",
    idempotencyKey: "bw-measured",
    releaseId: "rel-bw-2",
    productionRunId: "run-bw-2",
    bandwidthBytes: 125_000_000,
    environmentLabel: "worker-1",
  });
  assert.equal(measured.bandwidthBytes, 125_000_000);

  const snap = buildMeasurementSnapshot({
    startedMs: 1000,
    finishedMs: 2000,
    bandwidthBytes: 50_000_000,
  });
  assert.equal(snap.bandwidthBytes, 50_000_000);
  assert.equal(snap.bandwidthStatus, "measured");

  const summary = summarizeProductionTelemetry([
    {
      ownerId: "o1",
      directorId: "agent-01",
      idempotencyKey: "k1",
      releaseId: "r1",
      productionRunId: "p1",
      bandwidthBytes: 125_000_000,
      costBasis: "unknown",
      environmentLabel: "worker-1",
    },
    {
      ownerId: "o1",
      directorId: "agent-01",
      idempotencyKey: "k2",
      releaseId: "r2",
      productionRunId: "p2",
      bandwidthBytes: null,
      costBasis: "unknown",
      environmentLabel: "worker-1",
    },
  ]);
  assert.equal(summary.measuredBandwidthRuns, 1);
  assert.equal(summary.totalBandwidthBytes, 125_000_000);
});
