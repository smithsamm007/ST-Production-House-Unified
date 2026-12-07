/**
 * ST Production House — Durable Shared Platform Quota Pool Repository (G4, sql/054).
 *
 * Atomic transaction-safe quota reservation, commit, and release compatible with
 * both PostgreSQL 15+ and DemoStorageAdapter.
 */

import {
  evaluatePoolFairShare,
  isValidQuotaDirectorId,
  sharedQuotaError,
  toSafeSharedPoolDto,
  toSafeSharedReservationDto,
  validateReservationInput,
  validateSharedPoolInput,
} from "./sharedQuotaPool.js";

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

export class PostgresSharedQuotaRepository {
  constructor(db) {
    if (!db || typeof db.query !== "function") {
      throw new Error("SHARED_QUOTA_DB_REQUIRED");
    }
    this.db = db;
    this.isDemo = Boolean(db.isDemoStorage);
  }

  async listPoolsAndReservations(ownerId, { platform = null, directorId = null } = {}) {
    if (directorId !== null && !isValidQuotaDirectorId(directorId)) {
      throw sharedQuotaError("QUOTA_DIRECTOR_ID_INVALID", 400);
    }

    const poolClauses = ["owner_id = $1"];
    const poolParams = [ownerId];
    if (platform !== null) {
      poolParams.push(platform);
      poolClauses.push(`platform = $${poolParams.length}`);
    }
    const poolsRes = await this.db.query(
      `SELECT * FROM shared_platform_quota_pools WHERE ${poolClauses.join(" AND ")} ORDER BY platform ASC, pool_key ASC LIMIT 100`,
      poolParams
    );

    const resClauses = ["owner_id = $1"];
    const resParams = [ownerId];
    if (platform !== null) {
      resParams.push(platform);
      resClauses.push(`platform = $${resParams.length}`);
    }
    if (directorId !== null) {
      resParams.push(directorId);
      resClauses.push(`director_id = $${resParams.length}`);
    }
    const resRows = await this.db.query(
      `SELECT * FROM shared_platform_quota_reservations WHERE ${resClauses.join(" AND ")} ORDER BY created_at DESC LIMIT 200`,
      resParams
    );

    return {
      pools: poolsRes.rows.map(toSafeSharedPoolDto),
      reservations: resRows.rows.map(toSafeSharedReservationDto),
    };
  }

  async upsertPool(ownerId, input) {
    const valid = validateSharedPoolInput(input);
    const nowIso = new Date().toISOString();

    return runTx(this.db, async (client) => {
      const existingRes = await client.query(
        `SELECT * FROM shared_platform_quota_pools WHERE owner_id = $1 AND platform = $2 AND pool_key = $3 LIMIT 1`,
        [ownerId, valid.platform, valid.poolKey]
      );
      if (!existingRes.rows[0]) {
        const inserted = await client.query(
          `INSERT INTO shared_platform_quota_pools (
            owner_id, platform, pool_key, daily_limit_units, reserved_headroom_units,
            per_director_fair_share_units, used_units, reserved_units, reset_at, status, updated_at
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
          RETURNING *`,
          [
            ownerId,
            valid.platform,
            valid.poolKey,
            valid.dailyLimitUnits,
            valid.reservedHeadroomUnits,
            valid.perDirectorFairShareUnits,
            0,
            0,
            valid.resetAt,
            valid.status,
            nowIso,
          ]
        );
        return { created: true, pool: toSafeSharedPoolDto(inserted.rows[0]) };
      }

      const updated = await client.query(
        `UPDATE shared_platform_quota_pools
            SET daily_limit_units = $1,
                reserved_headroom_units = $2,
                per_director_fair_share_units = $3,
                reset_at = $4,
                status = $5,
                updated_at = $6
          WHERE id = $7 AND owner_id = $8
          RETURNING *`,
        [
          valid.dailyLimitUnits,
          valid.reservedHeadroomUnits,
          valid.perDirectorFairShareUnits,
          valid.resetAt,
          valid.status,
          nowIso,
          existingRes.rows[0].id,
          ownerId,
        ]
      );
      return { created: false, pool: toSafeSharedPoolDto(updated.rows[0]) };
    });
  }

  async reserveUnits(ownerId, input) {
    const valid = validateReservationInput(input);
    const nowIso = new Date().toISOString();

    return runTx(this.db, async (client) => {
      const existingRes = await client.query(
        `SELECT * FROM shared_platform_quota_reservations WHERE owner_id = $1 AND idempotency_key = $2 LIMIT 1`,
        [ownerId, valid.idempotencyKey]
      );
      if (existingRes.rows[0]) {
        const poolRes = await client.query(
          `SELECT * FROM shared_platform_quota_pools WHERE id = $1 AND owner_id = $2 LIMIT 1`,
          [existingRes.rows[0].pool_id, ownerId]
        );
        return {
          allowed: true,
          deduplicated: true,
          status: existingRes.rows[0].status,
          reasonCode: "IDEMPOTENT_REPLAY",
          reservation: toSafeSharedReservationDto(existingRes.rows[0]),
          pool: toSafeSharedPoolDto(poolRes.rows[0]),
        };
      }

      const lockSuffix = this.isDemo ? "" : " FOR UPDATE";
      const poolRes = await client.query(
        `SELECT * FROM shared_platform_quota_pools WHERE owner_id = $1 AND platform = $2 AND pool_key = $3 LIMIT 1${lockSuffix}`,
        [ownerId, valid.platform, valid.poolKey]
      );
      const pool = poolRes.rows[0] ?? null;
      if (!pool) {
        return {
          allowed: false,
          deduplicated: false,
          status: "WAITING_FOR_QUOTA",
          reasonCode: "POOL_NOT_CONFIGURED",
          reservation: null,
          pool: null,
        };
      }

      const dirRows = await client.query(
        `SELECT * FROM shared_platform_quota_reservations WHERE owner_id = $1 AND pool_id = $2 AND director_id = $3`,
        [ownerId, pool.id, valid.directorId]
      );
      let directorActiveUnits = 0;
      for (const row of dirRows.rows) {
        if (row.status === "reserved" || row.status === "committed") {
          directorActiveUnits += Number(row.units ?? 0);
        }
      }

      const verdict = evaluatePoolFairShare({
        pool,
        directorCommittedAndReservedUnits: directorActiveUnits,
        requestedUnits: valid.units,
      });

      if (!verdict.allowed) {
        return {
          allowed: false,
          deduplicated: false,
          ...verdict,
          reservation: null,
          pool: toSafeSharedPoolDto(pool),
        };
      }

      const inserted = await client.query(
        `INSERT INTO shared_platform_quota_reservations (
          owner_id, pool_id, platform, pool_key, director_id, operation_key,
          units, idempotency_key, status, reason, created_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
        RETURNING *`,
        [
          ownerId,
          pool.id,
          valid.platform,
          valid.poolKey,
          valid.directorId,
          valid.operationKey,
          valid.units,
          valid.idempotencyKey,
          "reserved",
          valid.reason,
          nowIso,
        ]
      );

      const newReserved = Number(pool.reserved_units ?? 0) + valid.units;
      const updatedPool = await client.query(
        `UPDATE shared_platform_quota_pools SET reserved_units = $1, updated_at = $2 WHERE id = $3 AND owner_id = $4 RETURNING *`,
        [newReserved, nowIso, pool.id, ownerId]
      );

      return {
        allowed: true,
        deduplicated: false,
        status: "reserved",
        reasonCode: "WITHIN_QUOTA",
        reservation: toSafeSharedReservationDto(inserted.rows[0]),
        pool: toSafeSharedPoolDto(updatedPool.rows[0]),
      };
    });
  }

  async commitReservation(ownerId, reservationId) {
    const nowIso = new Date().toISOString();
    return runTx(this.db, async (client) => {
      const resRow = await client.query(
        `SELECT * FROM shared_platform_quota_reservations WHERE id = $1 AND owner_id = $2 LIMIT 1`,
        [reservationId, ownerId]
      );
      const reservation = resRow.rows[0];
      if (!reservation) throw sharedQuotaError("QUOTA_RESERVATION_NOT_FOUND", 404);
      if (reservation.status !== "reserved") {
        throw sharedQuotaError("QUOTA_RESERVATION_NOT_RESERVED", 409);
      }

      const poolRes = await client.query(
        `SELECT * FROM shared_platform_quota_pools WHERE id = $1 AND owner_id = $2 LIMIT 1`,
        [reservation.pool_id, ownerId]
      );
      const pool = poolRes.rows[0];
      if (!pool) throw sharedQuotaError("QUOTA_POOL_NOT_FOUND", 404);

      const units = Number(reservation.units);
      const nextReserved = Math.max(0, Number(pool.reserved_units ?? 0) - units);
      const nextUsed = Number(pool.used_units ?? 0) + units;

      const updatedRes = await client.query(
        `UPDATE shared_platform_quota_reservations SET status = $1, resolved_at = $2 WHERE id = $3 AND owner_id = $4 RETURNING *`,
        ["committed", nowIso, reservation.id, ownerId]
      );
      const updatedPool = await client.query(
        `UPDATE shared_platform_quota_pools SET reserved_units = $1, used_units = $2, updated_at = $3 WHERE id = $4 AND owner_id = $5 RETURNING *`,
        [nextReserved, nextUsed, nowIso, pool.id, ownerId]
      );

      return {
        reservation: toSafeSharedReservationDto(updatedRes.rows[0]),
        pool: toSafeSharedPoolDto(updatedPool.rows[0]),
      };
    });
  }

  async releaseReservation(ownerId, reservationId) {
    const nowIso = new Date().toISOString();
    return runTx(this.db, async (client) => {
      const resRow = await client.query(
        `SELECT * FROM shared_platform_quota_reservations WHERE id = $1 AND owner_id = $2 LIMIT 1`,
        [reservationId, ownerId]
      );
      const reservation = resRow.rows[0];
      if (!reservation) throw sharedQuotaError("QUOTA_RESERVATION_NOT_FOUND", 404);
      if (reservation.status !== "reserved") {
        throw sharedQuotaError("QUOTA_RESERVATION_NOT_RESERVED", 409);
      }

      const poolRes = await client.query(
        `SELECT * FROM shared_platform_quota_pools WHERE id = $1 AND owner_id = $2 LIMIT 1`,
        [reservation.pool_id, ownerId]
      );
      const pool = poolRes.rows[0];
      if (!pool) throw sharedQuotaError("QUOTA_POOL_NOT_FOUND", 404);

      const units = Number(reservation.units);
      const nextReserved = Math.max(0, Number(pool.reserved_units ?? 0) - units);

      const updatedRes = await client.query(
        `UPDATE shared_platform_quota_reservations SET status = $1, resolved_at = $2 WHERE id = $3 AND owner_id = $4 RETURNING *`,
        ["released", nowIso, reservation.id, ownerId]
      );
      const updatedPool = await client.query(
        `UPDATE shared_platform_quota_pools SET reserved_units = $1, updated_at = $2 WHERE id = $3 AND owner_id = $4 RETURNING *`,
        [nextReserved, nowIso, pool.id, ownerId]
      );

      return {
        reservation: toSafeSharedReservationDto(updatedRes.rows[0]),
        pool: toSafeSharedPoolDto(updatedPool.rows[0]),
      };
    });
  }
}
