import test from "node:test";
import assert from "node:assert/strict";

import { DirectorWorkerRuntime } from "../src/worker/workerRuntime.js";
import { WORKER_STATE } from "../src/fleet/workerRepository.js";
import { StageHandlerRegistry } from "../src/worker/stageHandlers.js";
import { DirectorCommunicationService } from "../src/communication/directorCommunicationService.js";

test("DirectorWorkerRuntime: automatically sweeps recoverExpiredLeasesNow on startup and periodic ticks (M7)", async () => {
  const recoveryCalls = [];
  const workerRepo = {
    async registerWorker() {
      return { duplicate: false };
    },
    async setState() {
      return {};
    },
    async heartbeat() {
      return { restartRequested: false };
    },
    async getWorker(workerKey) {
      return { workerKey, state: WORKER_STATE.IDLE };
    },
    async claimTask() {
      return null;
    },
  };
  const fleetRepo = {
    async recoverExpiredLeases({ directorId }) {
      recoveryCalls.push(directorId);
      return recoveryCalls.length === 1 ? [{ taskId: "task-reclaimed-1" }] : [];
    },
  };

  const runtime = new DirectorWorkerRuntime({
    repository: workerRepo,
    fleet: fleetRepo,
    registry: new StageHandlerRegistry(),
    workerKey: "recovery-test-worker",
    directorScope: ["agent-01"],
    leaseSeconds: 10,
    heartbeatSeconds: 60,
    logger: { log() {}, warn() {}, error() {} },
  });

  // 1. Direct boot-time sweep (also invoked inside start() before claiming)
  const first = await runtime.recoverExpiredLeasesNow();
  assert.equal(first.length, 1);
  assert.equal(runtime.counters.recoveredLeases, 1);
  assert.deepEqual(recoveryCalls, ["agent-01"]);

  // 2. Tick before recoveryIntervalSeconds elapses should NOT hammer recovery
  await runtime.tickOnce();
  assert.equal(recoveryCalls.length, 1);

  // 3. Tick after recoveryIntervalSeconds elapses automatically triggers recovery
  runtime.lastRecoveryAt = Date.now() - runtime.recoveryIntervalSeconds * 1000 - 50;
  await runtime.tickOnce();
  assert.equal(recoveryCalls.length, 2);
});

test("DirectorWorkerRuntime: recovery sweep errors degrade honestly without crashing tickOnce", async () => {
  const warnings = [];
  const runtime = new DirectorWorkerRuntime({
    repository: {
      async registerWorker() { return { duplicate: false }; },
      async setState() { return {}; },
      async heartbeat() { return { restartRequested: false }; },
      async getWorker(workerKey) { return { workerKey, state: WORKER_STATE.IDLE }; },
      async claimTask() { return null; },
    },
    fleet: {
      async recoverExpiredLeases() {
        const err = new Error("DB_TEMPORARY_ERROR");
        err.code = "DB_TEMPORARY_ERROR";
        throw err;
      },
    },
    registry: new StageHandlerRegistry(),
    workerKey: "recovery-resilience-worker",
    leaseSeconds: 10,
    logger: {
      log() {},
      warn(line) { warnings.push(line); },
      error() {},
    },
  });

  const result = await runtime.tickOnce();
  assert.equal(result.claimed, 0);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /DIRECTOR_WORKER_LEASE_RECOVERY_FAILED/);
});

test("DirectorCommunicationService: non-PG fallback isolates conversations by both ownerId and agentId", async () => {
  const service = new DirectorCommunicationService({
    provider: {
      model: "gemini-4-hydrogen",
      async generateReply({ message }) {
        return { text: `[DIRECTOR_RESPONDED] Echo: ${message}`, model: "gemini-4-hydrogen" };
      },
    },
  });

  await service.handleOwnerMessage({
    ownerId: "owner-alpha",
    agentId: "agent-01",
    body: "Alpha owner secret direction",
  });
  await service.handleOwnerMessage({
    ownerId: "owner-beta",
    agentId: "agent-01",
    body: "Beta owner direction",
  });

  const alphaConv = await service.getConversation("agent-01", { ownerId: "owner-alpha" });
  const betaConv = await service.getConversation("agent-01", { ownerId: "owner-beta" });

  assert.equal(alphaConv.length, 2);
  assert.equal(betaConv.length, 2);
  assert.equal(betaConv.some((m) => m.body.includes("Alpha owner")), false);
  assert.equal(alphaConv.some((m) => m.body.includes("Beta owner")), false);
});
