/**
 * ST Production House — Durable Distribution Profile, Capability Matrix,
 * Compliance Audit & Credential Lifecycle Repository (sql/054).
 *
 * Works cleanly on BOTH PostgreSQL 15+ (`PostgresAdapter` / `pg.Pool`) and
 * `DemoStorageAdapter` using single-table parameterized SQL queries.
 */

import { normalizePublishingDestination } from "./destinationCatalog.js";
import {
  DEFAULT_PLATFORM_COMPLIANCE_AUDITS,
  DISTRIBUTION_PLATFORMS,
  evaluateCredentialLifecycleAction,
  isValidDistributionDirectorId,
  profileError,
  toSafeCapabilityDto,
  toSafeComplianceAuditDto,
  toSafeDistributionAuditDto,
  toSafeDistributionProfileDto,
  validateCapabilityInput,
  validateComplianceAuditInput,
  validateDistributionProfileInput,
  validateProfileTransition,
} from "./distributionProfileService.js";

function normalizePlatformKey(platform) {
  const cleaned = String(platform ?? "").trim().toLowerCase();
  return normalizePublishingDestination(cleaned) ?? cleaned;
}

async function runTx(db, fn) {
  if (typeof db.withTransaction === "function") {
    return db.withTransaction(fn);
  }
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const out = await fn(client);
    await client.query("COMMIT");
    return out;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export class PostgresDistributionProfileRepository {
  constructor(db) {
    if (!db || typeof db.query !== "function") {
      throw new Error("DISTRIBUTION_DB_REQUIRED");
    }
    this.db = db;
    this.isDemo = Boolean(db.isDemoStorage);
  }

  async #verifyReceiptExists(client, receiptId) {
    if (!receiptId) return false;
    try {
      const pub = await client.query(
        `SELECT id FROM publishing_receipts WHERE id = $1 OR platform_post_id = $2 LIMIT 1`,
        [receiptId, receiptId]
      );
      if (pub.rows.length > 0) return true;
    } catch {
      // Ignore if UUID comparison failed on non-UUID string receiptId in PG
    }
    try {
      const ev = await client.query(
        `SELECT id FROM evidence_events WHERE event_hash = $1 OR subject_id = $2 LIMIT 1`,
        [receiptId, receiptId]
      );
      if (ev.rows.length > 0) return true;
    } catch {
      // Ignore query errors
    }
    return false;
  }

  async listProfiles(ownerId, { directorId = null, platform = null } = {}) {
    if (directorId !== null && !isValidDistributionDirectorId(directorId)) {
      throw profileError("PROFILE_DIRECTOR_ID_INVALID", 400);
    }
    const clauses = ["owner_id = $1"];
    const params = [ownerId];
    if (directorId !== null) {
      params.push(directorId);
      clauses.push(`director_id = $${params.length}`);
    }
    if (platform !== null) {
      const normalizedPlatform = normalizePlatformKey(platform);
      params.push(normalizedPlatform);
      clauses.push(`platform = $${params.length}`);
    }
    const res = await this.db.query(
      `SELECT * FROM director_distribution_profiles WHERE ${clauses.join(" AND ")} ORDER BY platform ASC, director_id ASC LIMIT 500`,
      params
    );
    return res.rows.map(toSafeDistributionProfileDto);
  }

  async upsertProfile(ownerId, input) {
    const valid = validateDistributionProfileInput(input);
    const nowIso = new Date().toISOString();

    return runTx(this.db, async (client) => {
      const existingRes = await client.query(
        `SELECT * FROM director_distribution_profiles WHERE owner_id = $1 AND director_id = $2 AND platform = $3 LIMIT 1`,
        [ownerId, valid.directorId, valid.platform]
      );
      const existing = existingRes.rows[0] ?? null;

      if (!existing) {
        const nextStatus = valid.accountRef || valid.oauthConnectionId ? "access_unverified" : "not_configured";
        const inserted = await client.query(
          `INSERT INTO director_distribution_profiles (
            owner_id, director_id, platform, destination, account_ref, account_owner,
            language, region, allowed_formats, disclosure_defaults, status,
            charter_version, oauth_connection_id, created_at, updated_at
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10,$11,$12,$13,$14,$15)
          RETURNING *`,
          [
            ownerId,
            valid.directorId,
            valid.platform,
            valid.destination,
            valid.accountRef,
            valid.accountOwner,
            valid.language,
            valid.region,
            JSON.stringify(valid.allowedFormats),
            valid.disclosureDefaults,
            nextStatus,
            1,
            valid.oauthConnectionId,
            nowIso,
            nowIso,
          ]
        );
        await client.query(
          `INSERT INTO director_distribution_audit (
            owner_id, director_id, platform, from_status, to_status, reason, receipt_id, actor_role, charter_version, created_at
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
          [
            ownerId,
            valid.directorId,
            valid.platform,
            null,
            nextStatus,
            "Initial distribution profile registered",
            null,
            "OWNER",
            1,
            nowIso,
          ]
        );
        return { created: true, profile: toSafeDistributionProfileDto(inserted.rows[0]) };
      }

      const nextVersion = Number(existing.charter_version ?? 1) + 1;
      const nextStatus =
        existing.status === "not_configured" && (valid.accountRef || valid.oauthConnectionId)
          ? "access_unverified"
          : existing.status;

      const updated = await client.query(
        `UPDATE director_distribution_profiles
            SET destination = $1,
                account_ref = $2,
                account_owner = $3,
                language = $4,
                region = $5,
                allowed_formats = $6::jsonb,
                disclosure_defaults = $7,
                oauth_connection_id = $8,
                status = $9,
                charter_version = $10,
                updated_at = $11
          WHERE id = $12 AND owner_id = $13
          RETURNING *`,
        [
          valid.destination,
          valid.accountRef,
          valid.accountOwner,
          valid.language,
          valid.region,
          JSON.stringify(valid.allowedFormats),
          valid.disclosureDefaults,
          valid.oauthConnectionId,
          nextStatus,
          nextVersion,
          nowIso,
          existing.id,
          ownerId,
        ]
      );
      if (nextStatus !== existing.status) {
        await client.query(
          `INSERT INTO director_distribution_audit (
            owner_id, director_id, platform, from_status, to_status, reason, receipt_id, actor_role, charter_version, created_at
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
          [
            ownerId,
            valid.directorId,
            valid.platform,
            existing.status,
            nextStatus,
            "Profile updated with connection details",
            null,
            "OWNER",
            nextVersion,
            nowIso,
          ]
        );
      }
      return { created: false, profile: toSafeDistributionProfileDto(updated.rows[0]) };
    });
  }

  async transitionProfile(ownerId, directorId, platform, payload = {}) {
    if (!isValidDistributionDirectorId(directorId)) {
      throw profileError("PROFILE_DIRECTOR_ID_INVALID", 400);
    }
    const validPlatform = normalizePlatformKey(platform);
    if (!DISTRIBUTION_PLATFORMS.includes(validPlatform)) {
      throw profileError("PROFILE_PLATFORM_INVALID", 400);
    }

    const nowIso = new Date().toISOString();
    return runTx(this.db, async (client) => {
      let res = await client.query(
        `SELECT * FROM director_distribution_profiles WHERE owner_id = $1 AND director_id = $2 AND platform = $3 LIMIT 1`,
        [ownerId, directorId, validPlatform]
      );
      if (!res.rows[0] && validPlatform === "youtube_shorts") {
        res = await client.query(
          `SELECT * FROM director_distribution_profiles WHERE owner_id = $1 AND director_id = $2 AND platform = $3 LIMIT 1`,
          [ownerId, directorId, "shorts"]
        );
      }
      const existing = res.rows[0];
      if (!existing) {
        throw profileError("PROFILE_NOT_FOUND", 404);
      }

      let receiptVerified = false;
      if (payload?.receiptId) {
        receiptVerified = await this.#verifyReceiptExists(client, String(payload.receiptId));
      }

      const checked = validateProfileTransition({
        fromStatus: existing.status,
        targetStatus: payload?.targetStatus,
        reason: payload?.reason,
        receiptId: payload?.receiptId ?? null,
        receiptVerified,
        ownerApproved: payload?.ownerApproved === true,
        actorRole: payload?.actorRole ?? "OWNER",
      });

      const nextVersion = Number(existing.charter_version ?? 1) + 1;
      const nextSuspensionReason = checked.toStatus === "suspended" ? checked.reason : null;

      const updated = await client.query(
        `UPDATE director_distribution_profiles
            SET platform = $1,
                destination = $2,
                status = $3,
                suspension_reason = $4,
                receipt_id = $5,
                charter_version = $6,
                updated_at = $7
          WHERE id = $8 AND owner_id = $9
          RETURNING *`,
        [
          validPlatform,
          validPlatform,
          checked.toStatus,
          nextSuspensionReason,
          checked.receiptId ?? existing.receipt_id ?? null,
          nextVersion,
          nowIso,
          existing.id,
          ownerId,
        ]
      );

      await client.query(
        `INSERT INTO director_distribution_audit (
          owner_id, director_id, platform, from_status, to_status, reason, receipt_id, actor_role, charter_version, created_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [
          ownerId,
          directorId,
          validPlatform,
          checked.fromStatus,
          checked.toStatus,
          checked.reason,
          checked.receiptId,
          checked.actorRole,
          nextVersion,
          nowIso,
        ]
      );

      return { profile: toSafeDistributionProfileDto(updated.rows[0]) };
    });
  }

  async applyCredentialLifecycle(ownerId, directorId, platform, payload = {}) {
    const nowIso = new Date().toISOString();
    const validPlatform = normalizePlatformKey(platform);
    return runTx(this.db, async (client) => {
      const existingRes = await client.query(
        `SELECT * FROM director_distribution_profiles WHERE owner_id = $1 AND director_id = $2 AND platform = $3 LIMIT 1`,
        [ownerId, directorId, validPlatform]
      );
      const existing = existingRes.rows[0] ?? null;

      const outcome = evaluateCredentialLifecycleAction({
        directorId,
        platform,
        action: payload?.action,
        reason: payload?.reason,
        ownerApproved: payload?.ownerApproved === true,
        currentStatus: existing?.status ?? "access_unverified",
      });

      let savedRow;
      if (!existing) {
        const inserted = await client.query(
          `INSERT INTO director_distribution_profiles (
            owner_id, director_id, platform, destination, status, charter_version, created_at, updated_at
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
          RETURNING *`,
          [
            ownerId,
            outcome.directorId,
            outcome.platform,
            outcome.platform,
            outcome.nextStatus,
            1,
            nowIso,
            nowIso,
          ]
        );
        savedRow = inserted.rows[0];
      } else {
        const nextVersion = Number(existing.charter_version ?? 1) + 1;
        const updated = await client.query(
          `UPDATE director_distribution_profiles
              SET status = $1,
                  charter_version = $2,
                  updated_at = $3
            WHERE id = $4 AND owner_id = $5
            RETURNING *`,
          [outcome.nextStatus, nextVersion, nowIso, existing.id, ownerId]
        );
        savedRow = updated.rows[0];
      }

      await client.query(
        `INSERT INTO director_distribution_audit (
          owner_id, director_id, platform, from_status, to_status, reason, receipt_id, actor_role, charter_version, created_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [
          ownerId,
          outcome.directorId,
          outcome.platform,
          existing?.status ?? null,
          outcome.nextStatus,
          `[credential:${outcome.action}] ${outcome.reason}`,
          null,
          outcome.action === "revoke" ? "OWNER" : "SYSTEM",
          Number(savedRow.charter_version ?? 1),
          nowIso,
        ]
      );

      return {
        lifecycle: outcome,
        profile: toSafeDistributionProfileDto(savedRow),
      };
    });
  }

  async listAudit(ownerId, { directorId = null, platform = null, limit = 100 } = {}) {
    if (directorId !== null && !isValidDistributionDirectorId(directorId)) {
      throw profileError("PROFILE_DIRECTOR_ID_INVALID", 400);
    }
    const clauses = ["owner_id = $1"];
    const params = [ownerId];
    if (directorId !== null) {
      params.push(directorId);
      clauses.push(`director_id = $${params.length}`);
    }
    if (platform !== null) {
      params.push(platform);
      clauses.push(`platform = $${params.length}`);
    }
    const safeLimit = Math.min(Math.max(Number(limit) || 100, 1), 300);
    const res = await this.db.query(
      `SELECT * FROM director_distribution_audit WHERE ${clauses.join(" AND ")} ORDER BY created_at DESC LIMIT ${safeLimit}`,
      params
    );
    return res.rows.map(toSafeDistributionAuditDto);
  }

  async listCapabilities(ownerId, { directorId = null, platform = null } = {}) {
    if (directorId !== null && !isValidDistributionDirectorId(directorId)) {
      throw profileError("PROFILE_DIRECTOR_ID_INVALID", 400);
    }
    const clauses = ["owner_id = $1"];
    const params = [ownerId];
    if (directorId !== null) {
      params.push(directorId);
      clauses.push(`director_id = $${params.length}`);
    }
    if (platform !== null) {
      params.push(platform);
      clauses.push(`platform = $${params.length}`);
    }
    const res = await this.db.query(
      `SELECT * FROM platform_capability_matrix WHERE ${clauses.join(" AND ")} ORDER BY platform ASC, feature ASC LIMIT 500`,
      params
    );
    return res.rows.map(toSafeCapabilityDto);
  }

  async upsertCapability(ownerId, input) {
    const valid = validateCapabilityInput(input);
    const nowIso = new Date().toISOString();

    return runTx(this.db, async (client) => {
      const existingRes = await client.query(
        `SELECT * FROM platform_capability_matrix WHERE owner_id = $1 AND director_id = $2 AND platform = $3 AND feature = $4 LIMIT 1`,
        [ownerId, valid.directorId, valid.platform, valid.feature]
      );
      if (!existingRes.rows[0]) {
        const inserted = await client.query(
          `INSERT INTO platform_capability_matrix (
            owner_id, director_id, platform, feature, support_state, media_specs, evidence_receipt_id, observed_at, updated_at
          ) VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9)
          RETURNING *`,
          [
            ownerId,
            valid.directorId,
            valid.platform,
            valid.feature,
            valid.supportState,
            JSON.stringify(valid.mediaSpecs),
            valid.evidenceReceiptId,
            valid.supportState !== "unknown" ? nowIso : null,
            nowIso,
          ]
        );
        return { capability: toSafeCapabilityDto(inserted.rows[0]) };
      }

      const updated = await client.query(
        `UPDATE platform_capability_matrix
            SET support_state = $1,
                media_specs = $2::jsonb,
                evidence_receipt_id = $3,
                observed_at = $4,
                updated_at = $5
          WHERE id = $6 AND owner_id = $7
          RETURNING *`,
        [
          valid.supportState,
          JSON.stringify(valid.mediaSpecs),
          valid.evidenceReceiptId,
          valid.supportState !== "unknown" ? nowIso : existingRes.rows[0].observed_at,
          nowIso,
          existingRes.rows[0].id,
          ownerId,
        ]
      );
      return { capability: toSafeCapabilityDto(updated.rows[0]) };
    });
  }

  async listComplianceAudits(ownerId, { directorId = null, platform = null } = {}) {
    if (directorId !== null && !isValidDistributionDirectorId(directorId)) {
      throw profileError("PROFILE_DIRECTOR_ID_INVALID", 400);
    }
    const clauses = ["owner_id = $1"];
    const params = [ownerId];
    if (directorId !== null) {
      params.push(directorId);
      clauses.push(`director_id = $${params.length}`);
    }
    if (platform !== null) {
      params.push(platform);
      clauses.push(`platform = $${params.length}`);
    }
    const res = await this.db.query(
      `SELECT * FROM platform_compliance_audits WHERE ${clauses.join(" AND ")} ORDER BY platform ASC, audit_kind ASC LIMIT 200`,
      params
    );
    const stored = res.rows.map(toSafeComplianceAuditDto);
    if (stored.length > 0 || !directorId) {
      return stored;
    }

    // Surface honest default compliance audit slots as `not_submitted` for a Director
    // before any record has been persisted.
    const defaults = [];
    const targetPlatforms = platform ? [platform] : DISTRIBUTION_PLATFORMS;
    for (const p of targetPlatforms) {
      const kinds = DEFAULT_PLATFORM_COMPLIANCE_AUDITS[p] ?? [];
      for (const kind of kinds) {
        defaults.push(
          Object.freeze({
            id: null,
            directorId,
            platform: p,
            auditKind: kind,
            status: "not_submitted",
            evidenceRef: null,
            notes: null,
            updatedAt: null,
          })
        );
      }
    }
    return defaults;
  }

  async upsertComplianceAudit(ownerId, input) {
    const valid = validateComplianceAuditInput(input);
    const nowIso = new Date().toISOString();

    return runTx(this.db, async (client) => {
      const existingRes = await client.query(
        `SELECT * FROM platform_compliance_audits WHERE owner_id = $1 AND director_id = $2 AND platform = $3 AND audit_kind = $4 LIMIT 1`,
        [ownerId, valid.directorId, valid.platform, valid.auditKind]
      );
      if (!existingRes.rows[0]) {
        const inserted = await client.query(
          `INSERT INTO platform_compliance_audits (
            owner_id, director_id, platform, audit_kind, status, evidence_ref, notes, updated_at
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
          RETURNING *`,
          [
            ownerId,
            valid.directorId,
            valid.platform,
            valid.auditKind,
            valid.status,
            valid.evidenceRef,
            valid.notes,
            nowIso,
          ]
        );
        return { complianceAudit: toSafeComplianceAuditDto(inserted.rows[0]) };
      }

      const updated = await client.query(
        `UPDATE platform_compliance_audits
            SET status = $1,
                evidence_ref = $2,
                notes = $3,
                updated_at = $4
          WHERE id = $5 AND owner_id = $6
          RETURNING *`,
        [
          valid.status,
          valid.evidenceRef,
          valid.notes,
          nowIso,
          existingRes.rows[0].id,
          ownerId,
        ]
      );
      return { complianceAudit: toSafeComplianceAuditDto(updated.rows[0]) };
    });
  }
}
