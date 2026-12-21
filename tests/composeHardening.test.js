import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";

const compose = readFileSync(new URL("../docker-compose.yml", import.meta.url), "utf8");
const envExample = readFileSync(new URL("../.env.example", import.meta.url), "utf8");

test("app planes use least-privilege DB role, migrate keeps admin (H8)", () => {
  assert.equal((compose.match(/STPH_APP_DATABASE_URL/g) || []).length, 4);
  assert.ok(existsSync(new URL("../sql/050_app_role_least_privilege.sql", import.meta.url)));
  const sql = readFileSync(new URL("../sql/050_app_role_least_privilege.sql", import.meta.url), "utf8");
  assert.match(sql, /NOSUPERUSER/);
  assert.doesNotMatch(sql.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n"), /PASSWORD\s+'/); // no committed password
});

test("PGSSLMODE does not default to disable (H8)", () => {
  assert.doesNotMatch(compose, /PGSSLMODE: \$\{PGSSLMODE:-disable\}/);
});

test("container PORT pinned to 3000 (M3)", () => {
  assert.match(compose, /PORT: "3000"/);
  assert.doesNotMatch(compose, /PORT: \$\{PORT:-3000\}/);
});

test("OAuth/social/Postiz/Redis env passthrough present (M4)", () => {
  for (const name of [
    "STPH_YOUTUBE_OAUTH_CLIENT_ID", "STPH_YOUTUBE_OAUTH_CLIENT_SECRET",
    "STPH_SOCIAL_OAUTH_REDIRECT_BASE_URL", "STPH_FACEBOOK_OAUTH_CLIENT_ID",
    "STPH_INSTAGRAM_OAUTH_CLIENT_SECRET", "OAUTH_SECRET_BROKER_URL",
    "POSTIZ_BASE_URL", "REDIS_URL", "BOOTSTRAP_OWNER_TOKEN",
  ]) {
    assert.ok(compose.includes(name), `compose missing ${name}`);
    assert.ok(envExample.includes(name), `.env.example missing ${name}`);
  }
});

test("watchdog has no object-storage secret keys (M4)", () => {
  const watchdog = compose.split("  watchdog:")[1].split("  vault:")[0];
  assert.doesNotMatch(watchdog, /STPH_OBJECT_STORAGE_SECRET_ACCESS_KEY/);
  assert.doesNotMatch(watchdog, /STPH_OBJECT_STORAGE_ACCESS_KEY_ID/);
});

test("vault sealed is unhealthy and mlock enabled (H7)", () => {
  assert.doesNotMatch(compose, /-eq 2/);
  assert.match(compose, /"disable_mlock":false/);
  assert.match(compose, /never put the\n\s+# Vault root token/);
});
