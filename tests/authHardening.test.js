/**
 * Auth hardening regression tests (audit H1/H2/H5/H6):
 *  - H1 MFA assurance enforced server-side for password-only sessions
 *  - H2 bootstrap env consumed at boot; production registration gated;
 *       bootstrapAvailable not advertised in production health
 *  - H5 session cookie SameSite=Lax; Secure not spoofable via headers
 *  - H6 no bearerToken in login/MFA JSON; cookie sessions always need CSRF
 */
import test from "node:test";
import assert from "node:assert/strict";
import request from "supertest";

process.env.STPH_DEMO_STORAGE = "1";
process.env.RATE_LIMIT_PER_MINUTE = "5000";
process.env.AUTH_RATE_LIMIT_PER_MINUTE = "5000";
delete process.env.NODE_ENV;
delete process.env.BOOTSTRAP_OWNER_TOKEN;
process.env.MFA_ENCRYPTION_KEY = "ab".repeat(32);
process.env.BOOTSTRAP_OWNER_EMAIL = "bootstrap-owner@stph.test";
process.env.BOOTSTRAP_OWNER_PASSWORD = "BootstrapOwnerPassword2026!";

const serverModule = await import("../src/catalog/server.js");
const { default: app, configureRuntime, seedDemoData, secureCookieHeader } =
  serverModule;
const { generateTotpCode } = await import("../src/catalog/ownerAuthentication.js");
const { bootstrapOwner } = await import("../src/catalog/bootstrap.js");
const { OwnerApiClient } = await import("../src/api/client.js");

const runtime = await configureRuntime();
await seedDemoData();

const BOOTSTRAP_EMAIL = "bootstrap-owner@stph.test";
const BOOTSTRAP_PASSWORD = "BootstrapOwnerPassword2026!";

function sessionCookie(response) {
  return (response.headers["set-cookie"]?.[0] ?? "").split(";")[0];
}

async function login(email = BOOTSTRAP_EMAIL, password = BOOTSTRAP_PASSWORD) {
  return request(app).post("/api/auth/login").send({ email, password }).expect(200);
}

test("H2: bootstrap env is consumed at boot and creates the first owner", async () => {
  assert.equal(runtime.bootstrap, "created");
  // Consumed: the password does not linger in the process environment.
  assert.equal(process.env.BOOTSTRAP_OWNER_EMAIL, undefined);
  assert.equal(process.env.BOOTSTRAP_OWNER_PASSWORD, undefined);

  const res = await login();
  assert.equal(res.body.owner.email, BOOTSTRAP_EMAIL);
  // H6: no bearer token in JSON; session is cookie-only.
  assert.equal("bearerToken" in res.body, false);
  assert.equal(typeof res.body.csrfToken, "string");

  const cookie = res.headers["set-cookie"]?.[0] ?? "";
  assert.match(cookie, /session_token=[^;]+/);
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Lax/);

  // Registration is closed once the bootstrap owner exists.
  const register = await request(app)
    .post("/api/auth/register")
    .send({ email: "attacker@stph.test", password: "AttackerPassword2026!" })
    .expect(403);
  assert.equal(register.body.error, "OWNER_BOOTSTRAP_ALREADY_COMPLETED");

  // Re-running bootstrap with fresh env is a no-op that still consumes it.
  process.env.BOOTSTRAP_OWNER_EMAIL = "second@stph.test";
  process.env.BOOTSTRAP_OWNER_PASSWORD = "SecondOwnerPassword2026!";
  const again = await bootstrapOwner({ adapter: serverModule.__demoAdapterForDiagnostics });
  assert.equal(again.status, "already_completed");
  assert.equal(process.env.BOOTSTRAP_OWNER_PASSWORD, undefined);
});

test("H5: cookie attributes cannot be spoofed via Origin/Referer/x-forwarded-proto", async () => {
  const spoofed = secureCookieHeader("session_token", "value", 86400, {
    secure: false,
    headers: {
      origin: "https://evil.example.test",
      referer: "https://evil.example.test/",
      "x-forwarded-proto": "https",
    },
  });
  assert.match(spoofed, /SameSite=Lax/);
  assert.doesNotMatch(spoofed, /SameSite=None/);
  assert.doesNotMatch(spoofed, /Partitioned/);
  assert.doesNotMatch(spoofed, /; Secure/);

  const trustedTls = secureCookieHeader("session_token", "value", 86400, {
    secure: true,
    headers: {},
  });
  assert.match(trustedTls, /SameSite=Lax/);
  assert.match(trustedTls, /; Secure/);

  // Same over HTTP: spoofed headers on login do not weaken the cookie.
  const res = await request(app)
    .post("/api/auth/login")
    .set("Origin", "https://evil.example.test")
    .set("x-forwarded-proto", "https")
    .send({ email: BOOTSTRAP_EMAIL, password: BOOTSTRAP_PASSWORD })
    .expect(200);
  const cookie = res.headers["set-cookie"]?.[0] ?? "";
  assert.match(cookie, /SameSite=Lax/);
  assert.doesNotMatch(cookie, /Partitioned/);
  assert.doesNotMatch(cookie, /; Secure/);
});

test("H6: cookie session mutations need CSRF even with an Authorization header", async () => {
  const res = await login();
  const cookie = sessionCookie(res);
  const token = cookie.split("=")[1];

  // Cookie + bearer header, no CSRF token: must not be exempted.
  const exemptAttempt = await request(app)
    .post("/api/channels")
    .set("Cookie", cookie)
    .set("Authorization", `Bearer ${token}`)
    .send({})
    .expect(403);
  assert.match(exemptAttempt.body.error, /CSRF/);

  // Cookie + CSRF token reaches the handler (400 = payload validation).
  await request(app)
    .post("/api/channels")
    .set("Cookie", cookie)
    .set("x-csrf-token", res.body.csrfToken)
    .send({})
    .expect(400);

  // Pure bearer API client (no ambient cookie) keeps the CSRF exemption.
  await request(app)
    .post("/api/channels")
    .set("Authorization", `Bearer ${token}`)
    .send({})
    .expect(400);

  // The console client itself never stores or sends a bearer token.
  const calls = [];
  const client = new OwnerApiClient({
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      return {
        ok: true,
        status: 200,
        headers: { get: () => "application/json" },
        json: async () => ({}),
        text: async () => "{}",
      };
    },
  });
  assert.equal(client.setBearerToken, undefined);
  await client.get("/api/auth/me");
  assert.equal(calls[0].init.headers.Authorization, undefined);
  assert.equal(calls[0].init.credentials, "same-origin");
});

test("H1: password-only session is confined until MFA verification", async () => {
  // Enrol + confirm MFA for the bootstrap owner.
  const first = await login();
  const firstCookie = sessionCookie(first);
  const enroll = await request(app)
    .post("/api/auth/mfa/enroll")
    .set("Cookie", firstCookie)
    .set("x-csrf-token", first.body.csrfToken)
    .send({})
    .expect(200);
  const secret = enroll.body.secret;
  assert.equal(typeof secret, "string");
  // Mark the enrolment confirmed + MFA enabled directly in demo storage.
  // (The demo adapter cannot match boolean literals in
  // MfaRepository.confirmTotpEnrollment/findConfirmedTotpEnrollment, so the
  // HTTP confirm/verify storage path is exercised in-memory below instead;
  // the gate behaviour under test here is storage-independent.)
  const db = serverModule.__demoAdapterForDiagnostics;
  await db.query(
    "UPDATE owner_totp_enrollments SET is_confirmed = $2 WHERE id = $1",
    [enroll.body.enrollmentId, true]
  );
  await db.query("UPDATE owners SET mfa_enabled = $2 WHERE email = $1", [
    BOOTSTRAP_EMAIL,
    true,
  ]);
  await request(app)
    .post("/api/auth/logout")
    .set("Cookie", firstCookie)
    .set("x-csrf-token", first.body.csrfToken)
    .send({})
    .expect(200);

  // Password-only login: session exists but assurance is not high.
  const pending = await login();
  assert.equal(pending.body.owner.mfaEnabled, true);
  assert.equal(pending.body.session.mfaAssuranceLevel, "password_only");
  assert.equal("bearerToken" in pending.body, false);
  const pendingCookie = sessionCookie(pending);

  // Allowed: identity read.
  const me = await request(app)
    .get("/api/auth/me")
    .set("Cookie", pendingCookie)
    .expect(200);
  assert.equal(me.body.session.mfaAssuranceLevel, "password_only");

  // Blocked: sensitive read, mutating route, and MFA re-enrolment.
  const agents = await request(app)
    .get("/api/agents")
    .set("Cookie", pendingCookie)
    .expect(403);
  assert.equal(agents.body.error, "MFA_ASSURANCE_REQUIRED");

  const mutate = await request(app)
    .post("/api/agents")
    .set("Cookie", pendingCookie)
    .set("x-csrf-token", pending.body.csrfToken)
    .send({ id: "agent-99", name: "TESTER", namespace: "st.agent.tester" })
    .expect(403);
  assert.equal(mutate.body.error, "MFA_ASSURANCE_REQUIRED");

  const reenroll = await request(app)
    .post("/api/auth/mfa/enroll")
    .set("Cookie", pendingCookie)
    .set("x-csrf-token", pending.body.csrfToken)
    .send({})
    .expect(403);
  assert.equal(reenroll.body.error, "MFA_ASSURANCE_REQUIRED");

  // The MFA challenge route itself is reachable by the password-only
  // session (the gate lets it through to the handler; in demo storage the
  // handler currently reports MFA_NOT_ENROLLED due to the boolean-literal
  // limitation noted above, while PostgreSQL elevates the session).
  const verified = await request(app)
    .post("/api/auth/mfa/verify")
    .set("Cookie", pendingCookie)
    .set("x-csrf-token", me.body.csrfToken)
    .send({ totpCode: generateTotpCode(secret, Date.now() + 30_000).code });
  assert.notEqual(verified.status, 403);
  assert.equal("bearerToken" in verified.body, false);
  if (verified.status === 200) {
    assert.equal(typeof verified.body.csrfToken, "string");
    assert.equal(verified.body.session.mfaAssuranceLevel, "high_assurance");
    assert.match(verified.headers["set-cookie"]?.[0] ?? "", /SameSite=Lax/);
    await request(app)
      .get("/api/agents")
      .set("Cookie", sessionCookie(verified))
      .expect(200);
  } else {
    // Logout remains available to a password-only session.
    await request(app)
      .post("/api/auth/logout")
      .set("Cookie", pendingCookie)
      .set("x-csrf-token", me.body.csrfToken)
      .send({})
      .expect(200);
  }
});

test("H2/H5: production health hides bootstrap state and registration is gated", async () => {
  const previousNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  try {
    const health = await request(app).get("/api/health").expect(200);
    assert.equal("bootstrapAvailable" in health.body, false);

    // No bootstrap token configured: registration disabled in production.
    delete process.env.BOOTSTRAP_OWNER_TOKEN;
    const disabled = await request(app)
      .post("/api/auth/register")
      .send({ email: "late@stph.test", password: "LateOwnerPassword2026!" })
      .expect(403);
    assert.equal(disabled.body.error, "OWNER_BOOTSTRAP_REGISTRATION_DISABLED");

    // Token configured: missing/wrong token refused, correct token passes
    // the gate (and then hits the already-completed owner check).
    process.env.BOOTSTRAP_OWNER_TOKEN = "one-time-bootstrap-token-for-tests";
    const missing = await request(app)
      .post("/api/auth/register")
      .send({ email: "late@stph.test", password: "LateOwnerPassword2026!" })
      .expect(403);
    assert.equal(missing.body.error, "BOOTSTRAP_TOKEN_INVALID");

    const wrong = await request(app)
      .post("/api/auth/register")
      .set("x-bootstrap-token", "not-the-token")
      .send({ email: "late@stph.test", password: "LateOwnerPassword2026!" })
      .expect(403);
    assert.equal(wrong.body.error, "BOOTSTRAP_TOKEN_INVALID");

    const correct = await request(app)
      .post("/api/auth/register")
      .set("x-bootstrap-token", "one-time-bootstrap-token-for-tests")
      .send({ email: "late@stph.test", password: "LateOwnerPassword2026!" })
      .expect(403);
    assert.equal(correct.body.error, "OWNER_BOOTSTRAP_ALREADY_COMPLETED");

    // Production cookies are Secure + SameSite=Lax.
    const res = await login();
    const cookie = res.headers["set-cookie"]?.[0] ?? "";
    assert.match(cookie, /SameSite=Lax/);
    assert.match(cookie, /; Secure/);
    assert.equal("bearerToken" in res.body, false);
  } finally {
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousNodeEnv;
    delete process.env.BOOTSTRAP_OWNER_TOKEN;
  }
});

test("H1: TOTP verification elevates a password-only session to high assurance", async () => {
  const auth = await import("../src/catalog/ownerAuthentication.js");
  auth.useInMemoryOwnerAuthenticationForTests();
  const owner = await auth.registerOwner(
    "mfa-owner@stph.test",
    "MfaOwnerPassword2026!"
  );
  const first = await auth.loginOwner("mfa-owner@stph.test", "MfaOwnerPassword2026!");
  const enroll = await auth.enrollTotpMfa(owner.id, first.session.token);
  await auth.confirmTotpMfa(
    owner.id,
    enroll.enrollmentId,
    generateTotpCode(enroll.secret).code
  );

  const pending = await auth.loginOwner("mfa-owner@stph.test", "MfaOwnerPassword2026!");
  assert.equal(pending.session.session.mfaAssuranceLevel, "password_only");
  assert.equal(
    auth.isMfaAssuranceRequired(pending.owner, pending.session.session),
    true
  );
  assert.equal(auth.isPasswordOnlySessionRouteAllowed("GET", "/api/agents"), false);
  assert.equal(auth.isPasswordOnlySessionRouteAllowed("POST", "/api/auth/mfa/verify"), true);
  assert.equal(auth.isPasswordOnlySessionRouteAllowed("POST", "/api/auth/mfa/enroll"), false);

  const elevated = await auth.verifyTotpAndElevateSession(
    owner.id,
    pending.session.token,
    generateTotpCode(enroll.secret, Date.now() + 30_000).code
  );
  assert.equal(elevated.session.mfaAssuranceLevel, "high_assurance");
  assert.equal(auth.isMfaAssuranceRequired(pending.owner, elevated.session), false);
});
