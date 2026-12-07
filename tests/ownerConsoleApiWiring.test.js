/**
 * Owner Console API wiring & authentication security tests (STPH-EXEC-01).
 *
 * Verifies:
 *   1. Real unit execution of `src/utils/ownerApi.ts` (health probe SPA-fallback rejection,
 *      CSRF header attachment on mutations, network/non-JSON failure classification, and auth
 *      error mapping).
 *   2. Static contract invariants across React Owner Console files (`LoginScreen.tsx`,
 *      `useProductionStore.ts`, `AppShell.tsx`, `OverviewScreen.tsx`):
 *      - Never auto-logs in with INITIAL_OWNER from localStorage.
 *      - Never persists CSRF tokens in localStorage.
 *      - Binds auth, channels, scheduling, productions, evidence, HERMES, and runs routes.
 *      - Rule 15 & Rule 17 compliance in modified UI modules.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

async function loadOwnerApiModule() {
  const source = await readFile(path.join(rootDir, "src/utils/ownerApi.ts"), "utf8");
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
    },
  });
  const encoded = Buffer.from(transpiled.outputText, "utf8").toString("base64");
  return import(`data:text/javascript;base64,${encoded}`);
}

const ownerApi = await loadOwnerApiModule();

function jsonResponse(body, { status = 200, contentType = "application/json; charset=utf-8" } = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": contentType },
  });
}

test("ownerApi: probeBackendHealth detects postgres, demo, and rejects HTML SPA fallbacks", async () => {
  const pgRes = await ownerApi.probeBackendHealth(async () =>
    jsonResponse({ ok: true, storage: "postgres", isDemoStorage: false })
  );
  assert.deepEqual(pgRes, { mode: "postgres", rawStorage: "postgres" });

  const demoRes = await ownerApi.probeBackendHealth(async () =>
    jsonResponse({ ok: true, storage: "demo", isDemoStorage: true })
  );
  assert.deepEqual(demoRes, { mode: "demo", rawStorage: "demo" });

  // Vite dev/preview returns 200 text/html for unknown routes; probe must classify as offline.
  const spaFallbackRes = await ownerApi.probeBackendHealth(async () =>
    new Response("<!doctype html><html></html>", {
      status: 200,
      headers: { "content-type": "text/html; charset=utf-8" },
    })
  );
  assert.deepEqual(spaFallbackRes, { mode: "offline", rawStorage: null });

  const networkFail = await ownerApi.probeBackendHealth(async () => {
    throw new Error("ECONNREFUSED");
  });
  assert.deepEqual(networkFail, { mode: "offline", rawStorage: null });
});

test("ownerApi: ownerApiRequest attaches CSRF token on mutating requests via /api/auth/me", async () => {
  ownerApi.clearOwnerCsrfToken();
  const calls = [];

  const mockFetch = async (url, init = {}) => {
    calls.push({ url, method: init.method ?? "GET", headers: init.headers ?? {}, credentials: init.credentials });
    if (url === "/api/auth/me") {
      return jsonResponse({ id: "owner-1", csrfToken: "csrf-test-token-123" });
    }
    return jsonResponse({ ok: true, id: "sched-1" }, { status: 200 });
  };

  const res = await ownerApi.ownerApiRequest("/api/scheduling/directors/agent-01", {
    method: "PUT",
    body: { episodesPerDay: 2 },
    fetchImpl: mockFetch,
  });

  assert.equal(res.ok, true);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].url, "/api/auth/me");
  assert.equal(calls[0].credentials, "same-origin");
  assert.equal(calls[1].url, "/api/scheduling/directors/agent-01");
  assert.equal(calls[1].method, "PUT");
  assert.equal(calls[1].credentials, "same-origin");
  assert.equal(calls[1].headers["x-csrf-token"], "csrf-test-token-123");
  assert.equal(calls[1].headers["Content-Type"], "application/json");
});

test("ownerApi: ownerApiRequest skips CSRF lookup when skipCsrf=true and surfaces API errors cleanly", async () => {
  ownerApi.clearOwnerCsrfToken();
  const calls = [];

  const mockFetch = async (url, init = {}) => {
    calls.push({ url, method: init.method ?? "GET", headers: init.headers ?? {} });
    return jsonResponse({ error: "INVALID_EMAIL_OR_PASSWORD" }, { status: 401 });
  };

  const res = await ownerApi.ownerApiRequest("/api/auth/login", {
    method: "POST",
    body: { email: "owner@example.com", password: "wrong" },
    skipCsrf: true,
    fetchImpl: mockFetch,
  });

  assert.equal(res.ok, false);
  assert.equal(res.status, 401);
  assert.equal(res.error, "INVALID_EMAIL_OR_PASSWORD");
  assert.equal(res.networkError, false);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].headers["x-csrf-token"], undefined);
});

test("ownerApi: ownerApiRequest marks non-JSON responses as network/API mismatch", async () => {
  const res = await ownerApi.ownerApiRequest("/api/channels", {
    fetchImpl: async () =>
      new Response("<html>SPA</html>", {
        status: 200,
        headers: { "content-type": "text/html" },
      }),
  });
  assert.equal(res.ok, false);
  assert.equal(res.error, "API_NON_JSON_RESPONSE");
  assert.equal(res.networkError, true);
});

test("ownerApi: formatOwnerAuthError translates control-plane auth error codes", () => {
  assert.match(ownerApi.formatOwnerAuthError("INVALID_EMAIL_OR_PASSWORD"), /Invalid email or password/);
  assert.match(ownerApi.formatOwnerAuthError("ACCOUNT_TEMPORARILY_LOCKED"), /temporarily locked/);
  assert.match(ownerApi.formatOwnerAuthError("MFA_ASSURANCE_REQUIRED"), /Multi-factor verification/);
  assert.match(ownerApi.formatOwnerAuthError("OWNER_BOOTSTRAP_ALREADY_COMPLETED"), /already registered/);
  assert.match(ownerApi.formatOwnerAuthError("PASSWORD_TOO_SHORT"), /12 strong characters/);
});

test("Owner Console React wiring enforces real auth/API integration and Rule 15/17", async () => {
  const [storeSrc, apiHelperSrc, loginSrc, appShellSrc, overviewSrc, ledgerChartsSrc] = await Promise.all([
    readFile(path.join(rootDir, "src/store/useProductionStore.ts"), "utf8"),
    readFile(path.join(rootDir, "src/api/ownerConsoleApi.js"), "utf8"),
    readFile(path.join(rootDir, "src/screens/LoginScreen.tsx"), "utf8"),
    readFile(path.join(rootDir, "src/components/AppShell.tsx"), "utf8"),
    readFile(path.join(rootDir, "src/screens/OverviewScreen.tsx"), "utf8"),
    readFile(path.join(rootDir, "src/components/OverviewLedgerCharts.tsx"), "utf8"),
  ]);

  // Must never trust localStorage currentOwner or persist CSRF tokens
  assert.doesNotMatch(storeSrc, /parsed\.currentOwner/);
  assert.doesNotMatch(storeSrc, /localStorage\.setItem\([^)]*csrf/i);
  assert.match(storeSrc, /api\.me\(\)/, "useProductionStore must verify session via api.me()");
  assert.match(storeSrc, /api\.login\(/, "useProductionStore must authenticate via api.login()");

  // Required real API routes in ownerConsoleApi.js
  for (const route of [
    "/api/health",
    "/api/auth/me",
    "/api/auth/login",
    "/api/auth/mfa/verify",
    "/api/auth/logout",
    "/api/agents",
    "/api/channels",
    "/api/productions",
    "/api/evidence",
    "/api/hermes/decisions",
    "/api/scheduling/directors",
    "/api/dashboard/ledger-charts",
    "/api/dashboard/acceptance",
    "/api/distribution-profiles/profiles",
    "/api/quotas/shared-pool",
    "/api/localization",
    "/api/commercial/programs",
    "/api/ecc/engineering-requests",
    "/api/continuity/worlds",
    "/api/telemetry",
  ]) {
    assert.ok(apiHelperSrc.includes(route), `Missing API binding in ownerConsoleApi.js: ${route}`);
  }

  // Login screen supports real sign-in and MFA verification without demo shortcuts
  assert.ok(loginSrc.includes("onLogin"));
  assert.ok(loginSrc.includes("onVerifyTotp"));

  // AppShell replaces misleading static DEMO DATA banner with truthful control plane banner
  assert.ok(appShellSrc.includes("AUTHENTICATED CONTROL PLANE"));

  // OverviewScreen renders real authenticated metrics from API DTOs
  assert.ok(overviewSrc.includes("metrics") && overviewSrc.includes("hermesOverview"));

  // Rule 15 & Rule 17 checks on touched UI modules
  const internalNames = [
    "JARVIS", "SHERLOCK", "LAKME", "PANCHI", "VEDA", "BYTE", "CHANAKYA", "KABIR",
    "SHAKTI", "ROHAN", "MAYA", "AAROHI", "VIKRAM", "TARA", "ANANYA", "KARAN",
    "DEV", "AANYA", "ARJUN", "NISHA", "NEWTON",
  ];
  for (const [label, content] of [
    ["ownerApi.ts", await readFile(path.join(rootDir, "src/utils/ownerApi.ts"), "utf8")],
    ["ownerConsoleApi.js", apiHelperSrc],
    ["LoginScreen.tsx", loginSrc],
    ["AppShell.tsx", appShellSrc],
    ["OverviewScreen.tsx", overviewSrc],
    ["OverviewLedgerCharts.tsx", ledgerChartsSrc],
    ["CommercialScreen.tsx", await readFile(path.join(rootDir, "src/screens/CommercialScreen.tsx"), "utf8")],
    ["OperationsScreen.tsx", await readFile(path.join(rootDir, "src/screens/OperationsScreen.tsx"), "utf8")],
    ["ConnectionsScreen.tsx", await readFile(path.join(rootDir, "src/screens/ConnectionsScreen.tsx"), "utf8")],
    ["ProvidersQuotasScreen.tsx", await readFile(path.join(rootDir, "src/screens/ProvidersQuotasScreen.tsx"), "utf8")],
    ["ApprovalsScreen.tsx", await readFile(path.join(rootDir, "src/screens/ApprovalsScreen.tsx"), "utf8")],
  ]) {
    for (const name of internalNames) {
      assert.doesNotMatch(
        content,
        new RegExp(`\\b${name}\\b`),
        `Rule 15 leak in ${label}: ${name}`
      );
    }
    assert.doesNotMatch(
      content,
      /(?:api[_-]?key|secret|password|token)\s*[:=]\s*["'][A-Za-z0-9_\-+/]{12,}["']/i,
      `Rule 17 secret literal check failed in ${label}`
    );
  }
});
