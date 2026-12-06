/**
 * ST Production House — Zero-Dependency S3-Compatible Cloud Object Storage Adapter
 * (Blueprint §8.2, §19.7 Plane 4 Media Storage, §19.8 M6 Round-Trip Hash Integrity).
 *
 * Targets free-first S3-compatible providers without runtime vendor lock-in:
 *   - Cloudflare R2 (10 GB/month free storage, zero egress fees)
 *   - Backblaze B2 S3-compatible API (10 GB free storage, free daily egress cap)
 *   - Self-hosted MinIO (local/private Docker profile for development/staging)
 *
 * Security & Honesty Rules:
 *   - Uses Node built-ins (`node:crypto`, `fetch`) — zero external npm packages.
 *   - Enforces HTTPS-only endpoints (AGENTS.md R3); plain HTTP is rejected unless
 *     host is loopback (`localhost`, `127.0.0.1`, `0.0.0.0`) or explicit
 *     non-production local container opt-in (`STPH_OBJECT_STORAGE_ALLOW_INSECURE_LOCAL=1`).
 *   - Fail closed: missing configuration throws `OBJECT_STORAGE_UNCONFIGURED` — never
 *     falls back silently to process-local disk and never fabricates object receipts.
 *   - Secrets (`accessKeyId`, `secretAccessKey`) never appear in errors, DTOs, or logs (Rule 17).
 *   - Keys never carry internal Director names (Rule 15) or path traversal segments.
 */

import { createHash, createHmac } from "node:crypto";

const SAFE_SEGMENT_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,119}$/;
const SHA256_RE = /^[0-9a-f]{64}$/;
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "0.0.0.0", "::1"]);

function storageError(code, detail = null, httpStatus = 503) {
  const err = new Error(detail ? `${code}: ${detail}` : code);
  err.code = code;
  err.httpStatus = httpStatus;
  return err;
}

function sha256Hex(data) {
  return createHash("sha256").update(data).digest("hex");
}

function hmacSha256(key, data) {
  return createHmac("sha256", key).update(data, "utf8").digest();
}

function encodeRfc3986(str) {
  return encodeURIComponent(str).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

function sanitizeKeySegment(value, label) {
  if (typeof value !== "string" || !SAFE_SEGMENT_RE.test(value) || value.includes("..")) {
    throw storageError("OBJECT_STORAGE_KEY_INVALID", `${label} segment invalid`, 400);
  }
  return value;
}

/**
 * Validates object storage endpoint against HTTPS-only policy (R3).
 */
export function validateObjectStorageEndpoint(endpoint, env = process.env) {
  if (typeof endpoint !== "string" || endpoint.trim().length === 0) {
    throw storageError("OBJECT_STORAGE_UNCONFIGURED", "STPH_OBJECT_STORAGE_ENDPOINT is missing");
  }
  let parsed;
  try {
    parsed = new URL(endpoint.trim());
  } catch {
    throw storageError("OBJECT_STORAGE_ENDPOINT_INVALID", "Invalid endpoint URL", 400);
  }
  if (parsed.username || parsed.password) {
    throw storageError("OBJECT_STORAGE_ENDPOINT_INVALID", "Embedded credentials in URL are forbidden", 400);
  }
  const protocol = parsed.protocol.toLowerCase();
  const hostname = parsed.hostname.toLowerCase();
  const isProduction = env.NODE_ENV === "production";
  const allowInsecureLocal =
    !isProduction && env.STPH_OBJECT_STORAGE_ALLOW_INSECURE_LOCAL === "1" && hostname === "minio";

  if (protocol === "https:") {
    return parsed.toString().replace(/\/+$/, "");
  }
  if (protocol === "http:" && (LOOPBACK_HOSTS.has(hostname) || allowInsecureLocal)) {
    return parsed.toString().replace(/\/+$/, "");
  }
  throw storageError("OBJECT_STORAGE_HTTPS_REQUIRED", "Non-loopback endpoints must use HTTPS (Rule R3)", 400);
}

/**
 * Loads sanitized configuration from environment without logging secrets.
 */
export function loadObjectStorageConfig(env = process.env) {
  const endpointRaw = env.STPH_OBJECT_STORAGE_ENDPOINT?.trim() || null;
  const bucket = env.STPH_OBJECT_STORAGE_BUCKET?.trim() || null;
  const region = env.STPH_OBJECT_STORAGE_REGION?.trim() || "auto";
  const accessKeyId = env.STPH_OBJECT_STORAGE_ACCESS_KEY_ID?.trim() || null;
  const secretAccessKey = env.STPH_OBJECT_STORAGE_SECRET_ACCESS_KEY?.trim() || null;
  const keyPrefix = (env.STPH_OBJECT_STORAGE_PREFIX?.trim() || "stph").replace(/^\/+|\/+$/g, "");
  const forcePathStyle = env.STPH_OBJECT_STORAGE_FORCE_PATH_STYLE !== "0";

  return {
    endpoint: endpointRaw,
    bucket,
    region,
    accessKeyId,
    secretAccessKey,
    keyPrefix,
    forcePathStyle,
  };
}

export function isObjectStorageConfigured(env = process.env) {
  const cfg = loadObjectStorageConfig(env);
  return Boolean(cfg.endpoint && cfg.bucket && cfg.accessKeyId && cfg.secretAccessKey);
}

/**
 * Deterministic, Director-isolated S3 object key layout (Rule 15: agent IDs only).
 */
export function buildDirectorObjectKey({
  prefix = "stph",
  ownerId,
  directorId,
  releaseId,
  artifactKind,
  version = "v1",
  filename,
}) {
  const safePrefix = prefix ? `${sanitizeKeySegment(prefix, "prefix")}/` : "";
  const safeOwner = sanitizeKeySegment(ownerId, "ownerId");
  const safeDirector = sanitizeKeySegment(directorId, "directorId");
  const safeRelease = sanitizeKeySegment(releaseId, "releaseId");
  const safeKind = sanitizeKeySegment(artifactKind, "artifactKind");
  const safeVersion = sanitizeKeySegment(String(version), "version");
  const safeFilename = sanitizeKeySegment(filename, "filename");

  return `${safePrefix}owners/${safeOwner}/directors/${safeDirector}/releases/${safeRelease}/${safeKind}/${safeVersion}/${safeFilename}`;
}

/**
 * Computes AWS Signature Version 4 headers for S3-compatible requests.
 * Pure, deterministic given `nowDate`, zero external dependencies.
 */
export function signS3Request({
  method,
  url,
  region,
  accessKeyId,
  secretAccessKey,
  payloadHash = "UNSIGNED-PAYLOAD",
  extraHeaders = {},
  nowDate = new Date(),
}) {
  const parsed = new URL(url);
  const amzDate = nowDate.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const dateStamp = amzDate.slice(0, 8);
  const service = "s3";

  const canonicalUri = parsed.pathname
    .split("/")
    .map((segment) => encodeRfc3986(decodeURIComponent(segment)))
    .join("/") || "/";

  const queryPairs = [];
  for (const [k, v] of parsed.searchParams.entries()) {
    queryPairs.push([encodeRfc3986(k), encodeRfc3986(v)]);
  }
  queryPairs.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1].localeCompare(b[1])));
  const canonicalQueryString = queryPairs.map(([k, v]) => `${k}=${v}`).join("&");

  const normalizedHeaders = {
    host: parsed.host,
    "x-amz-content-sha256": payloadHash,
    "x-amz-date": amzDate,
  };
  for (const [k, v] of Object.entries(extraHeaders)) {
    if (v !== undefined && v !== null) {
      normalizedHeaders[k.toLowerCase()] = String(v).trim().replace(/\s+/g, " ");
    }
  }

  const sortedHeaderKeys = Object.keys(normalizedHeaders).sort();
  const canonicalHeaders = sortedHeaderKeys.map((k) => `${k}:${normalizedHeaders[k]}\n`).join("");
  const signedHeaders = sortedHeaderKeys.join(";");

  const canonicalRequest = [
    method.toUpperCase(),
    canonicalUri,
    canonicalQueryString,
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join("\n");

  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join("\n");

  const kDate = hmacSha256(`AWS4${secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, service);
  const kSigning = hmacSha256(kService, "aws4_request");
  const signature = createHmac("sha256", kSigning).update(stringToSign, "utf8").digest("hex");

  return {
    ...normalizedHeaders,
    authorization: `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
  };
}

export class S3ObjectStorageAdapter {
  constructor(config = loadObjectStorageConfig(), { fetchImpl = globalThis.fetch, env = process.env, timeoutMs = 30_000 } = {}) {
    if (!config?.endpoint || !config?.bucket || !config?.accessKeyId || !config?.secretAccessKey) {
      throw storageError(
        "OBJECT_STORAGE_UNCONFIGURED",
        "STPH_OBJECT_STORAGE_ENDPOINT, BUCKET, ACCESS_KEY_ID, and SECRET_ACCESS_KEY are required."
      );
    }
    this.endpoint = validateObjectStorageEndpoint(config.endpoint, env);
    this.bucket = config.bucket;
    this.region = config.region || "auto";
    this.accessKeyId = config.accessKeyId;
    this.secretAccessKey = config.secretAccessKey;
    this.keyPrefix = config.keyPrefix || "";
    this.forcePathStyle = config.forcePathStyle !== false;
    this.fetchImpl = fetchImpl;
    this.timeoutMs = timeoutMs;
    this.metrics = {
      bytesUploaded: 0,
      bytesDownloaded: 0,
      objectsUploaded: 0,
      objectsDownloaded: 0,
    };
  }

  #buildUrl(objectKey = "") {
    const cleanKey = objectKey.replace(/^\/+/, "");
    const base = new URL(this.endpoint);
    if (this.forcePathStyle) {
      const basePath = base.pathname.replace(/\/+$/, "");
      base.pathname = cleanKey ? `${basePath}/${this.bucket}/${cleanKey}` : `${basePath}/${this.bucket}`;
    } else {
      base.hostname = `${this.bucket}.${base.hostname}`;
      const basePath = base.pathname.replace(/\/+$/, "");
      base.pathname = cleanKey ? `${basePath}/${cleanKey}` : `${basePath}/`;
    }
    return base.toString();
  }

  /**
   * Blueprint §19.8 M6: upload bytes and bind returned receipt to SHA-256.
   */
  async putObject({ key, body, contentType = "application/octet-stream", metadata = {} }) {
    if (typeof key !== "string" || key.length === 0 || key.includes("..")) {
      throw storageError("OBJECT_STORAGE_KEY_INVALID", "Invalid object key", 400);
    }
    const buf = Buffer.isBuffer(body) ? body : Buffer.from(body ?? "");
    const contentSha256 = sha256Hex(buf);
    const url = this.#buildUrl(key);
    const metaHeaders = {};
    for (const [mk, mv] of Object.entries(metadata)) {
      if (typeof mk === "string" && /^[a-z0-9-]+$/i.test(mk)) {
        metaHeaders[`x-amz-meta-${mk.toLowerCase()}`] = String(mv).slice(0, 200);
      }
    }
    const headers = signS3Request({
      method: "PUT",
      url,
      region: this.region,
      accessKeyId: this.accessKeyId,
      secretAccessKey: this.secretAccessKey,
      payloadHash: contentSha256,
      extraHeaders: {
        "content-type": contentType,
        "content-length": String(buf.length),
        "x-amz-meta-sha256": contentSha256,
        ...metaHeaders,
      },
    });
    const res = await this.fetchImpl(url, {
      method: "PUT",
      headers,
      body: buf,
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (!res.ok) {
      throw storageError("OBJECT_STORAGE_UPLOAD_FAILED", `HTTP ${res.status}`, res.status >= 500 ? 503 : res.status);
    }
    this.metrics.bytesUploaded += buf.length;
    this.metrics.objectsUploaded += 1;
    return Object.freeze({
      bucket: this.bucket,
      key,
      sha256: contentSha256,
      sizeBytes: buf.length,
      etag: res.headers?.get?.("etag")?.replace(/"/g, "") ?? null,
      uploadedAt: new Date().toISOString(),
    });
  }

  /**
   * Blueprint §19.8 M6: download stored object and verify retrieved bytes
   * hash-match expectedSha256 (fail-closed on tamper or truncation).
   */
  async getObjectAndVerify({ key, expectedSha256 = null }) {
    if (typeof key !== "string" || key.length === 0 || key.includes("..")) {
      throw storageError("OBJECT_STORAGE_KEY_INVALID", "Invalid object key", 400);
    }
    if (expectedSha256 !== null && !SHA256_RE.test(expectedSha256)) {
      throw storageError("OBJECT_STORAGE_EXPECTED_SHA256_INVALID", "Invalid SHA-256 digest", 400);
    }
    const url = this.#buildUrl(key);
    const payloadHash = sha256Hex("");
    const headers = signS3Request({
      method: "GET",
      url,
      region: this.region,
      accessKeyId: this.accessKeyId,
      secretAccessKey: this.secretAccessKey,
      payloadHash,
    });
    const res = await this.fetchImpl(url, {
      method: "GET",
      headers,
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (!res.ok) {
      throw storageError(
        res.status === 404 ? "OBJECT_STORAGE_NOT_FOUND" : "OBJECT_STORAGE_DOWNLOAD_FAILED",
        `HTTP ${res.status}`,
        res.status
      );
    }
    const buf = Buffer.from(await res.arrayBuffer());
    const actualSha256 = sha256Hex(buf);
    this.metrics.bytesDownloaded += buf.length;
    this.metrics.objectsDownloaded += 1;

    if (expectedSha256 && actualSha256 !== expectedSha256) {
      throw storageError(
        "OBJECT_STORAGE_HASH_MISMATCH",
        `Retrieved bytes SHA-256 mismatch for key ${key}`,
        502
      );
    }
    return Object.freeze({
      bucket: this.bucket,
      key,
      sha256: actualSha256,
      verified: expectedSha256 ? actualSha256 === expectedSha256 : true,
      sizeBytes: buf.length,
      body: buf,
    });
  }

  async headBucket() {
    const url = this.#buildUrl("");
    const payloadHash = sha256Hex("");
    const headers = signS3Request({
      method: "HEAD",
      url,
      region: this.region,
      accessKeyId: this.accessKeyId,
      secretAccessKey: this.secretAccessKey,
      payloadHash,
    });
    const res = await this.fetchImpl(url, {
      method: "HEAD",
      headers,
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (!res.ok) {
      throw storageError("OBJECT_STORAGE_HEALTHCHECK_FAILED", `HTTP ${res.status}`, 503);
    }
    return Object.freeze({
      healthy: true,
      bucket: this.bucket,
      checkedAt: new Date().toISOString(),
    });
  }

  /**
   * Deletes an object by key (used for safe post-verification probe cleanup).
   */
  async deleteObject({ key }) {
    if (typeof key !== "string" || key.length === 0 || key.includes("..")) {
      throw storageError("OBJECT_STORAGE_KEY_INVALID", "Invalid object key", 400);
    }
    const url = this.#buildUrl(key);
    const payloadHash = sha256Hex("");
    const headers = signS3Request({
      method: "DELETE",
      url,
      region: this.region,
      accessKeyId: this.accessKeyId,
      secretAccessKey: this.secretAccessKey,
      payloadHash,
    });
    const res = await this.fetchImpl(url, {
      method: "DELETE",
      headers,
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (!res.ok && res.status !== 204) {
      throw storageError("OBJECT_STORAGE_DELETE_FAILED", `HTTP ${res.status}`, res.status);
    }
    return Object.freeze({
      bucket: this.bucket,
      key,
      deleted: true,
      deletedAt: new Date().toISOString(),
    });
  }

  getTransferMetrics() {
    return Object.freeze({
      bytesUploaded: this.metrics.bytesUploaded,
      bytesDownloaded: this.metrics.bytesDownloaded,
      totalBandwidthBytes: this.metrics.bytesUploaded + this.metrics.bytesDownloaded,
      objectsUploaded: this.metrics.objectsUploaded,
      objectsDownloaded: this.metrics.objectsDownloaded,
    });
  }
}

export function createObjectStorageFromEnv(env = process.env, options = {}) {
  if (!isObjectStorageConfigured(env)) return null;
  return new S3ObjectStorageAdapter(loadObjectStorageConfig(env), { ...options, env });
}
