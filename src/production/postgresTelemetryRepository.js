/**
 * ST Production House — PostgreSQL 15 Repository for Render, Compute, Storage,
 * Quota & Cost-per-Minute Telemetry (sql/051_production_cost_telemetry.sql, Gap G10).
 */

import {
  isValidTelemetryDirectorId,
  summarizeProductionTelemetry,
  toSafeProductionTelemetryDto,
  validateProductionTelemetryInput,
} from "./productionCostTelemetry.js";

function repoError(code, httpStatus = 400) {
  const err = new Error(code);
  err.code = code;
  err.httpStatus = httpStatus;
  return err;
}

export class PostgresTelemetryRepository {
  constructor(pool) {
    if (!pool || typeof pool.connect !== "function" || typeof pool.query !== "function") {
      throw new Error("POSTGRES_POOL_REQUIRED");
    }
    this.pool = pool;
  }

  isDurable() {
    return true;
  }

  async recordTelemetry(ownerId, rawInput) {
    const validated = validateProductionTelemetryInput(rawInput);
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const existing = await client.query(
        `SELECT * FROM production_cost_telemetry WHERE owner_id = $1 AND idempotency_key = $2`,
        [ownerId, validated.idempotencyKey]
      );
      if (existing.rows[0]) {
        await client.query("COMMIT");
        return { deduplicated: true, record: toSafeProductionTelemetryDto(existing.rows[0]) };
      }

      const inserted = await client.query(
        `INSERT INTO production_cost_telemetry (
          owner_id,
          director_id,
          idempotency_key,
          release_id,
          production_run_id,
          artifact_sha256,
          completed_video_seconds,
          render_wall_clock_ms,
          vcpu_minutes,
          gpu_minutes,
          storage_bytes_written,
          storage_bytes_retained,
          object_count,
          bandwidth_bytes,
          provider_quota_usage,
          cost_basis,
          currency,
          recorded_cost_minor,
          cost_per_completed_minute_minor,
          environment_label,
          measurement_conditions
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15::jsonb,$16,$17,$18,$19,$20,$21::jsonb)
        ON CONFLICT (owner_id, idempotency_key) DO NOTHING
        RETURNING *`,
        [
          ownerId,
          validated.directorId,
          validated.idempotencyKey,
          validated.releaseId,
          validated.productionRunId,
          validated.artifactSha256,
          validated.completedVideoSeconds,
          validated.renderWallClockMs,
          validated.vcpuMinutes,
          validated.gpuMinutes,
          validated.storageBytesWritten,
          validated.storageBytesRetained,
          validated.objectCount,
          validated.bandwidthBytes,
          JSON.stringify(validated.providerQuotaUsage),
          validated.costBasis,
          validated.currency,
          validated.recordedCostMinor,
          validated.costPerCompletedMinuteMinor,
          validated.environmentLabel,
          JSON.stringify(validated.measurementConditions),
        ]
      );

      if (!inserted.rows[0]) {
        const raced = await client.query(
          `SELECT * FROM production_cost_telemetry WHERE owner_id = $1 AND idempotency_key = $2`,
          [ownerId, validated.idempotencyKey]
        );
        await client.query("COMMIT");
        return { deduplicated: true, record: toSafeProductionTelemetryDto(raced.rows[0]) };
      }

      await client.query("COMMIT");
      return { deduplicated: false, record: toSafeProductionTelemetryDto(inserted.rows[0]) };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }

  async listTelemetry(ownerId, { directorId = null, productionRunId = null, limit = 50 } = {}) {
    if (directorId !== null && !isValidTelemetryDirectorId(directorId)) {
      throw repoError("TELEMETRY_DIRECTOR_ID_INVALID", 400);
    }
    const boundedLimit = Number.isSafeInteger(limit) && limit > 0 ? Math.min(limit, 200) : 50;
    const clauses = ["owner_id = $1"];
    const params = [ownerId];

    if (directorId !== null) {
      params.push(directorId);
      clauses.push(`director_id = $${params.length}`);
    }
    if (productionRunId !== null) {
      params.push(productionRunId);
      clauses.push(`production_run_id = $${params.length}`);
    }
    params.push(boundedLimit);

    const result = await this.pool.query(
      `SELECT * FROM production_cost_telemetry
        WHERE ${clauses.join(" AND ")}
        ORDER BY recorded_at DESC
        LIMIT $${params.length}`,
      params
    );
    return result.rows.map(toSafeProductionTelemetryDto);
  }

  async summarizeTelemetry(ownerId, { directorId = null } = {}) {
    const records = await this.listTelemetry(ownerId, { directorId, limit: 200 });
    return {
      directorId,
      summary: summarizeProductionTelemetry(records),
    };
  }
}
