#!/usr/bin/env node
/**
 * ST Production House — Live S3-Compatible Object Storage Round-Trip Verifier (Gate G12-C / M6).
 *
 * Exercises the production `S3ObjectStorageAdapter` (`src/storage/objectStorage.js`):
 *   - Default mode: generates a harmless text probe artifact, checks `headBucket()`,
 *     uploads via `putObject()`, downloads via `getObjectAndVerify()`, and outputs
 *     SHA-256 + byte-size + bandwidth evidence (never logging secrets).
 *   - Persistence mode (`--verify-only --key=<key> --sha256=<hex>`): re-downloads the
 *     previously stored probe after a process/container restart to prove durability.
 *   - Cleanup mode (`--cleanup --key=<key>`): safely removes the G12-C probe object
 *     only after the operator confirms evidence was recorded.
 *
 * Usage:
 *   node scripts/verify_object_storage_roundtrip.mjs
 *   node scripts/verify_object_storage_roundtrip.mjs --verify-only --key=... --sha256=...
 *   node scripts/verify_object_storage_roundtrip.mjs --cleanup --key=...
 */

import { createHash } from "node:crypto";
import { createObjectStorageFromEnv, buildDirectorObjectKey } from "../src/storage/objectStorage.js";

function parseArgs(argv) {
  const flags = { mode: "roundtrip", key: null, sha256: null };
  for (const arg of argv.slice(2)) {
    if (arg === "--verify-only") flags.mode = "verify-only";
    else if (arg === "--cleanup") flags.mode = "cleanup";
    else if (arg.startsWith("--key=")) flags.key = arg.slice("--key=".length);
    else if (arg.startsWith("--sha256=")) flags.sha256 = arg.slice("--sha256=".length);
  }
  return flags;
}

async function main() {
  const flags = parseArgs(process.argv);
  const adapter = createObjectStorageFromEnv(process.env);
  if (!adapter) {
    console.error(
      JSON.stringify({
        code: "OBJECT_STORAGE_UNCONFIGURED",
        message: "Set STPH_OBJECT_STORAGE_ENDPOINT, BUCKET, ACCESS_KEY_ID, and SECRET_ACCESS_KEY before running G12-C.",
      })
    );
    process.exit(2);
  }

  const health = await adapter.headBucket();

  if (flags.mode === "verify-only") {
    if (!flags.key || !flags.sha256) {
      console.error(JSON.stringify({ code: "VERIFY_ARGS_REQUIRED", message: "Provide --key=... and --sha256=..." }));
      process.exit(1);
    }
    const fetched = await adapter.getObjectAndVerify({
      key: flags.key,
      expectedSha256: flags.sha256,
    });
    console.log(
      JSON.stringify(
        {
          code: "OBJECT_STORAGE_PERSISTENCE_VERIFIED",
          bucket: adapter.bucket,
          key: fetched.key,
          sha256: fetched.sha256,
          verified: fetched.verified,
          sizeBytes: fetched.sizeBytes,
          transferMetrics: adapter.getTransferMetrics(),
          checkedAt: health.checkedAt,
        },
        null,
        2
      )
    );
    return;
  }

  if (flags.mode === "cleanup") {
    if (!flags.key) {
      console.error(JSON.stringify({ code: "CLEANUP_KEY_REQUIRED", message: "Provide --key=..." }));
      process.exit(1);
    }
    const deleted = await adapter.deleteObject({ key: flags.key });
    console.log(JSON.stringify({ code: "OBJECT_STORAGE_PROBE_CLEANED", ...deleted }, null, 2));
    return;
  }

  const stamp = new Date().toISOString().replace(/[^0-9A-Za-z-]/g, "");
  const payload = Buffer.from(
    JSON.stringify({
      probe: "st-production-house-g12c-m6",
      createdAt: new Date().toISOString(),
      note: "Harmless verification artifact for S3 round-trip SHA-256 check.",
    }) + "\n",
    "utf8"
  );
  const expectedSha256 = createHash("sha256").update(payload).digest("hex");
  const key = buildDirectorObjectKey({
    prefix: adapter.keyPrefix || "stph",
    ownerId: "owner-probe",
    directorId: "director-probe",
    releaseId: `g12c-${stamp}`,
    artifactKind: "verification-probe",
    version: "v1",
    filename: "probe.json",
  });

  const uploaded = await adapter.putObject({
    key,
    body: payload,
    contentType: "application/json",
  });
  const downloaded = await adapter.getObjectAndVerify({
    key,
    expectedSha256: uploaded.sha256,
  });

  if (downloaded.sha256 !== expectedSha256 || !downloaded.verified) {
    console.error(JSON.stringify({ code: "OBJECT_STORAGE_ROUNDTRIP_MISMATCH" }));
    process.exit(1);
  }

  console.log(
    JSON.stringify(
      {
        code: "OBJECT_STORAGE_ROUNDTRIP_PASS",
        bucket: adapter.bucket,
        key: uploaded.key,
        sha256: downloaded.sha256,
        sizeBytes: downloaded.sizeBytes,
        verified: downloaded.verified,
        transferMetrics: adapter.getTransferMetrics(),
        nextStep: `After container restart, verify persistence with: npm run verify:storage -- --verify-only --key=${uploaded.key} --sha256=${downloaded.sha256}`,
      },
      null,
      2
    )
  );
}

main().catch((err) => {
  console.error(
    JSON.stringify({
      code: err?.code || "OBJECT_STORAGE_VERIFY_FAILED",
      message: String(err?.message || "Verification failed").slice(0, 240),
    })
  );
  process.exit(1);
});
