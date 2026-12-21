import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("MANIFEST.sha256 matches every git-tracked file (refresh: node scripts/refresh_manifest.mjs)", () => {
  const tracked = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], {
    cwd: root,
    encoding: "utf8",
  })
    .split("\n")
    .filter((f) => f && f !== "MANIFEST.sha256")
    .sort();

  const entries = new Map();
  for (const line of readFileSync(path.join(root, "MANIFEST.sha256"), "utf8")
    .split("\n")
    .filter(Boolean)) {
    const match = line.match(/^([0-9a-f]{64})  (.+)$/);
    assert.ok(match, `malformed manifest line: ${line}`);
    entries.set(match[2], match[1]);
  }

  assert.deepEqual(
    [...entries.keys()].sort(),
    tracked,
    "manifest file set differs from git-tracked files; run node scripts/refresh_manifest.mjs",
  );

  for (const file of tracked) {
    const full = path.join(root, file);
    assert.ok(existsSync(full), `manifest lists missing file: ${file}`);
    const hash = createHash("sha256").update(readFileSync(full)).digest("hex");
    assert.equal(hash, entries.get(file), `hash mismatch: ${file}`);
  }
});
