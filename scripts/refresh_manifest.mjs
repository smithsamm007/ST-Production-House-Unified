#!/usr/bin/env node
// Refresh MANIFEST.sha256 from git-tracked files (excluding the manifest
// itself, which cannot contain its own hash). Run after changing tracked
// files:  node scripts/refresh_manifest.mjs
// Verify with:  sha256sum -c MANIFEST.sha256
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const files = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], { cwd: root, encoding: "utf8" })
  .split("\n")
  .filter((f) => f && f !== "MANIFEST.sha256")
  .sort();

const lines = files.map((file) => {
  const hash = createHash("sha256")
    .update(readFileSync(path.join(root, file)))
    .digest("hex");
  return `${hash}  ${file}`;
});

writeFileSync(path.join(root, "MANIFEST.sha256"), lines.join("\n") + "\n");
console.log(`MANIFEST_REFRESHED ${lines.length} files`);
