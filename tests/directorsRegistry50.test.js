/**
 * Regression test: 50 unique Directors, zero duplicates, clean namespaces.
 *
 * Covers two bugs reported by the Owner:
 *   1. DemoStorageAdapter previously failed to match parameterless `ON CONFLICT DO NOTHING`
 *      (sql/002_seed_agents.sql), corrupting `agent-20.namespace` into `{ __raw: ... }`
 *      ("[object Object]") and letting `seedDemoData()` insert `agent-01..agent-21` twice.
 *   2. Only 27 unique Directors existed in SQL; sql/050 completes the 50-Director
 *      registry with 50 distinct IDs, names, and namespaces (niches unassigned).
 */
process.env.STPH_DEMO_STORAGE = "1";
process.env.RATE_LIMIT_PER_MINUTE = "5000";
process.env.AUTH_RATE_LIMIT_PER_MINUTE = "5000";

import test from "node:test";
import assert from "node:assert/strict";
import request from "supertest";

import { readdirSync } from "node:fs";
import path from "node:path";

import { createDemoStorageAdapter } from "../src/db/demoStorageAdapter.js";
import { runMigrations } from "../src/db/index.js";

test("DemoStorageAdapter handles parameterless ON CONFLICT DO NOTHING and enforces UNIQUE constraints", async () => {
  const db = createDemoStorageAdapter();
  const res = await runMigrations(db);
  const expectedMigrationCount = readdirSync(path.resolve("sql"))
    .filter((name) => /^\d{3}_[a-z0-9_]+\.sql$/.test(name))
    .length;
  assert.ok(res.appliedCount >= 50);
  assert.equal(res.appliedCount, expectedMigrationCount);

  const agents = (await db.query("SELECT id, name, namespace FROM agents ORDER BY id")).rows;
  assert.equal(agents.length, 50);

  const agent20 = agents.find((a) => a.id === "agent-20");
  assert.ok(agent20);
  assert.equal(agent20.name, "NISHA");
  assert.equal(typeof agent20.namespace, "string");
  assert.equal(agent20.namespace, "st.agent.nisha");

  // Re-inserting with parameterless ON CONFLICT DO NOTHING leaves count at 50
  await db.query(
    "INSERT INTO agents (id, name, namespace) VALUES ('agent-20', 'NISHA', 'st.agent.nisha') ON CONFLICT DO NOTHING"
  );
  assert.equal((await db.query("SELECT count(*) FROM agents")).rows[0].count, 50);

  // Inserting without ON CONFLICT violates PRIMARY KEY / UNIQUE
  await assert.rejects(
    () => db.query("INSERT INTO agents (id, name, namespace) VALUES ('agent-20', 'OTHER', 'st.agent.other')"),
    /unique/i
  );
  await assert.rejects(
    () => db.query("INSERT INTO agents (id, name, namespace) VALUES ('agent-99', 'NISHA', 'st.agent.other')"),
    /unique/i
  );
});

test("Runtime GET /api/agents serves exactly 50 unique Directors with no duplicates and enforces 50-Director cap", async () => {
  const { default: app, configureRuntime, finalizeRuntimeStartup } = await import("../src/catalog/server.js");
  await configureRuntime();
  await finalizeRuntimeStartup();

  const loginRes = await request(app)
    .post("/api/auth/login")
    .send({
      email: "owner@stproduction.demo",
      password: process.env.STPH_DEMO_OWNER_PASSWORD || "demo-production-house-2026",
    })
    .expect(200);

  const cookieHeader = loginRes.headers["set-cookie"]?.[0] ?? "";
  const sessionToken = /session_token=([^;]+)/.exec(cookieHeader)?.[1] ?? "";
  assert.ok(sessionToken);

  const listRes = await request(app)
    .get("/api/agents")
    .set("Authorization", `Bearer ${sessionToken}`)
    .expect(200);

  const directors = listRes.body;
  assert.equal(directors.length, 50, "catalog must contain exactly 50 Directors");

  const ids = new Set(directors.map((d) => d.id));
  const names = new Set(directors.map((d) => String(d.name).trim().toUpperCase()));
  const namespaces = new Set(directors.map((d) => String(d.namespace).trim().toLowerCase()));

  assert.equal(ids.size, 50, "all 50 Director IDs must be unique");
  assert.equal(names.size, 50, "all 50 Director names must be unique");
  assert.equal(namespaces.size, 50, "all 50 Director namespaces must be unique");

  for (const d of directors) {
    assert.equal(typeof d.id, "string");
    assert.equal(typeof d.name, "string");
    assert.equal(typeof d.namespace, "string");
    assert.notEqual(d.namespace, "[object Object]");
    assert.ok(d.namespace.startsWith("st.agent."), `unexpected namespace on ${d.id}: ${d.namespace}`);
  }

  // Attempting to register a 51st Director fails with AGENT_CAP_REACHED
  const overflowRes = await request(app)
    .post("/api/agents")
    .set("Authorization", `Bearer ${sessionToken}`)
    .set("x-csrf-token", loginRes.body.csrfToken)
    .send({
      id: "agent-51",
      name: "OVERFLOW",
      namespace: "st.agent.overflow",
      enabled: true,
    })
    .expect(400);
  assert.equal(overflowRes.body.error, "AGENT_CAP_REACHED");
});
