/**
 * Preview-mode first-run Owner claim & cross-origin iframe auth resilience tests.
 */
import test from "node:test";
import assert from "node:assert/strict";
import request from "supertest";

process.env.STPH_DEMO_STORAGE = "1";

const { default: app, configureRuntime, seedDemoData } = await import("../src/catalog/server.js");

await configureRuntime();
await seedDemoData();

test("preview demo storage exposes bootstrapAvailable=true until claimed, validates passwords, and issues cookie-only session auth", async () => {
  const before = await request(app).get("/api/health").expect(200);
  assert.equal(before.body.storage, "demo");
  assert.equal(before.body.bootstrapAvailable, true);

  const weak = await request(app)
    .post("/api/auth/register")
    .send({ email: "owner-claim@stph.test", password: "short" })
    .expect(400);
  assert.equal(weak.body.error, "PASSWORD_TOO_SHORT_MUST_BE_AT_LEAST_12_CHARACTERS");

  const claimed = await request(app)
    .post("/api/auth/register")
    .send({ email: "owner-claim@stph.test", password: "StrongOwnerPassword2026!" })
    .expect(201);
  assert.equal(claimed.body.email, "owner-claim@stph.test");

  const after = await request(app).get("/api/health").expect(200);
  assert.equal(after.body.bootstrapAvailable, false);

  const second = await request(app)
    .post("/api/auth/register")
    .send({ email: "attacker@stph.test", password: "StrongOwnerPassword2026!" })
    .expect(403);
  assert.equal(second.body.error, "OWNER_BOOTSTRAP_ALREADY_COMPLETED");

  const login = await request(app)
    .post("/api/auth/login")
    .set("Origin", "https://ais-dev-preview.example.test")
    .send({ email: "owner-claim@stph.test", password: "StrongOwnerPassword2026!" })
    .expect(200);

  assert.equal(login.body.owner.email, "owner-claim@stph.test");
  assert.equal(typeof login.body.csrfToken, "string");
  // H6: the session token is never returned in JSON.
  assert.equal("bearerToken" in login.body, false);

  const cookieHeader = login.headers["set-cookie"]?.[0] ?? "";
  // H5: SameSite=Lax unconditionally; a spoofed https Origin must not flip
  // the cookie to SameSite=None/Partitioned or force Secure outside prod.
  assert.match(cookieHeader, /HttpOnly/);
  assert.match(cookieHeader, /SameSite=Lax/);
  assert.doesNotMatch(cookieHeader, /SameSite=None/);
  assert.doesNotMatch(cookieHeader, /Partitioned/);
  assert.doesNotMatch(cookieHeader, /; Secure/);
  const sessionCookie = cookieHeader.split(";")[0];

  const me = await request(app)
    .get("/api/auth/me")
    .set("Cookie", sessionCookie)
    .expect(200);
  assert.equal(me.body.email, "owner-claim@stph.test");

  // Seeded channels & 50 Directors stay intact under the claimed Owner
  const channels = await request(app)
    .get("/api/channels")
    .set("Cookie", sessionCookie)
    .expect(200);
  assert.ok(Array.isArray(channels.body.channels) && channels.body.channels.length >= 4);

  const agents = await request(app)
    .get("/api/agents")
    .set("Cookie", sessionCookie)
    .expect(200);
  assert.equal(agents.body.length, 50);
});
