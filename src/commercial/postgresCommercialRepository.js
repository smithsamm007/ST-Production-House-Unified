/**
 * ST Production House — PostgreSQL 15 Repository for Per-Director Commercial
 * Operations & 9-Class Financial Ledger (sql/049_commercial_ledger.sql, Gap G2).
 */

import { randomUUID } from "node:crypto";
import {
  validateCommercialProgramInput,
  validateCommercialProgramTransition,
  validateLedgerEntryInput,
  summarizeFinancialLedger,
  toSafeCommercialProgramDto,
  toSafeLedgerEntryDto,
} from "./commercialLedger.js";

function repoError(code, httpStatus = 400) {
  const err = new Error(code);
  err.code = code;
  err.httpStatus = httpStatus;
  return err;
}

export class PostgresCommercialRepository {
  constructor(pool) {
    if (!pool || typeof pool.connect !== "function" || typeof pool.query !== "function") {
      throw new Error("POSTGRES_POOL_REQUIRED");
    }
    this.pool = pool;
  }

  isDurable() {
    return true;
  }

  async createProgram(ownerId, rawInput) {
    const validated = validateCommercialProgramInput(rawInput);
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const existing = await client.query(
        `SELECT * FROM commercial_programs WHERE owner_id = $1 AND idempotency_key = $2`,
        [ownerId, validated.idempotencyKey]
      );
      if (existing.rows[0]) {
        await client.query("COMMIT");
        return { deduplicated: true, program: toSafeCommercialProgramDto(existing.rows[0]) };
      }

      const inserted = await client.query(
        `INSERT INTO commercial_programs (
          owner_id,
          director_id,
          idempotency_key,
          stream_type,
          title,
          counterparty_name,
          product_identity,
          promote_main_video,
          disclosure_text,
          rights_verified,
          owner_approval_ref,
          status,
          metadata
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb)
        ON CONFLICT (owner_id, idempotency_key) DO NOTHING
        RETURNING *`,
        [
          ownerId,
          validated.directorId,
          validated.idempotencyKey,
          validated.streamType,
          validated.title,
          validated.counterpartyName,
          validated.productIdentity,
          validated.promoteMainVideo,
          validated.disclosureText,
          validated.rightsVerified,
          validated.ownerApprovalRef,
          validated.status,
          JSON.stringify(validated.metadata),
        ]
      );

      if (!inserted.rows[0]) {
        const raced = await client.query(
          `SELECT * FROM commercial_programs WHERE owner_id = $1 AND idempotency_key = $2`,
          [ownerId, validated.idempotencyKey]
        );
        await client.query("COMMIT");
        return { deduplicated: true, program: toSafeCommercialProgramDto(raced.rows[0]) };
      }

      await client.query("COMMIT");
      return { deduplicated: false, program: toSafeCommercialProgramDto(inserted.rows[0]) };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }

  async transitionProgramStatus(ownerId, programId, rawInput) {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const currentRes = await client.query(
        `SELECT * FROM commercial_programs WHERE id = $1 AND owner_id = $2 FOR UPDATE`,
        [programId, ownerId]
      );
      if (!currentRes.rows[0]) {
        throw repoError("COMMERCIAL_PROGRAM_NOT_FOUND", 404);
      }
      const current = toSafeCommercialProgramDto(currentRes.rows[0]);
      const transition = validateCommercialProgramTransition(current, rawInput);

      const updated = await client.query(
        `UPDATE commercial_programs
            SET status = $3,
                owner_approval_ref = COALESCE($4, owner_approval_ref),
                rights_verified = $5,
                updated_at = clock_timestamp()
          WHERE id = $1 AND owner_id = $2
          RETURNING *`,
        [
          programId,
          ownerId,
          transition.toStatus,
          transition.ownerApprovalRef,
          transition.rightsVerified,
        ]
      );

      await client.query("COMMIT");
      return toSafeCommercialProgramDto(updated.rows[0]);
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }

  async listPrograms(ownerId, { directorId = null, streamType = null, status = null, limit = 50 } = {}) {
    const bounded = Math.min(Math.max(Number(limit) || 50, 1), 200);
    const params = [ownerId];
    const clauses = ["owner_id = $1"];
    if (directorId) {
      params.push(String(directorId));
      clauses.push(`director_id = $${params.length}`);
    }
    if (streamType) {
      params.push(String(streamType));
      clauses.push(`stream_type = $${params.length}`);
    }
    if (status) {
      params.push(String(status));
      clauses.push(`status = $${params.length}`);
    }
    params.push(bounded);

    const { rows } = await this.pool.query(
      `SELECT * FROM commercial_programs
        WHERE ${clauses.join(" AND ")}
        ORDER BY created_at DESC
        LIMIT $${params.length}`,
      params
    );
    return rows.map(toSafeCommercialProgramDto);
  }

  async recordLedgerEntry(ownerId, rawInput) {
    const validated = validateLedgerEntryInput(rawInput);
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");

      const existing = await client.query(
        `SELECT * FROM commercial_ledger_entries WHERE owner_id = $1 AND idempotency_key = $2`,
        [ownerId, validated.idempotencyKey]
      );
      if (existing.rows[0]) {
        await client.query("COMMIT");
        return { deduplicated: true, entry: toSafeLedgerEntryDto(existing.rows[0]) };
      }

      if (validated.programId) {
        const progRes = await client.query(
          `SELECT id, director_id FROM commercial_programs WHERE id = $1 AND owner_id = $2`,
          [validated.programId, ownerId]
        );
        const prog = progRes.rows[0];
        if (!prog || prog.director_id !== validated.directorId) {
          throw repoError("COMMERCIAL_PROGRAM_NOT_FOUND", 404);
        }
      }

      const inserted = await client.query(
        `INSERT INTO commercial_ledger_entries (
          owner_id,
          director_id,
          program_id,
          idempotency_key,
          entry_class,
          currency,
          amount_minor,
          occurred_on,
          source_reference,
          artifact_sha256,
          release_id,
          disclosure_verified,
          owner_approval_ref,
          notes
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
        ON CONFLICT (owner_id, idempotency_key) DO NOTHING
        RETURNING *`,
        [
          ownerId,
          validated.directorId,
          validated.programId,
          validated.idempotencyKey,
          validated.entryClass,
          validated.currency,
          validated.amountMinor,
          validated.occurredOn,
          validated.sourceReference,
          validated.artifactSha256,
          validated.releaseId,
          validated.disclosureVerified,
          validated.ownerApprovalRef,
          validated.notes,
        ]
      );

      if (!inserted.rows[0]) {
        const raced = await client.query(
          `SELECT * FROM commercial_ledger_entries WHERE owner_id = $1 AND idempotency_key = $2`,
          [ownerId, validated.idempotencyKey]
        );
        await client.query("COMMIT");
        return { deduplicated: true, entry: toSafeLedgerEntryDto(raced.rows[0]) };
      }

      await client.query("COMMIT");
      return { deduplicated: false, entry: toSafeLedgerEntryDto(inserted.rows[0]) };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }

  async listLedgerEntries(ownerId, { directorId = null, entryClass = null, currency = null, limit = 100 } = {}) {
    const bounded = Math.min(Math.max(Number(limit) || 100, 1), 500);
    const params = [ownerId];
    const clauses = ["owner_id = $1"];
    if (directorId) {
      params.push(String(directorId));
      clauses.push(`director_id = $${params.length}`);
    }
    if (entryClass) {
      params.push(String(entryClass));
      clauses.push(`entry_class = $${params.length}`);
    }
    if (currency) {
      params.push(String(currency).toUpperCase());
      clauses.push(`currency = $${params.length}`);
    }
    params.push(bounded);

    const { rows } = await this.pool.query(
      `SELECT * FROM commercial_ledger_entries
        WHERE ${clauses.join(" AND ")}
        ORDER BY occurred_on DESC, created_at DESC
        LIMIT $${params.length}`,
      params
    );
    return rows.map(toSafeLedgerEntryDto);
  }

  async summarizeLedger(ownerId, { directorId = null } = {}) {
    const params = [ownerId];
    const clauses = ["owner_id = $1"];
    if (directorId) {
      params.push(String(directorId));
      clauses.push(`director_id = $${params.length}`);
    }
    const { rows } = await this.pool.query(
      `SELECT entry_class, currency, SUM(amount_minor)::bigint AS total_minor
         FROM commercial_ledger_entries
        WHERE ${clauses.join(" AND ")}
        GROUP BY entry_class, currency`,
      params
    );
    // Reconstruct synthetic per-bucket entries cleanly so one canonical summary formula applies
    const bucketRows = rows.map((r) => ({
      id: "00000000-0000-0000-0000-000000000000",
      directorId: directorId ?? "ALL",
      entryClass: r.entry_class,
      currency: r.currency,
      amountMinor: Number(r.total_minor),
      occurredOn: "1970-01-01",
      sourceReference: "AGGREGATE",
      createdAt: "",
    }));
    return {
      directorId: directorId ?? null,
      ...summarizeFinancialLedger(bucketRows),
    };
  }
}

/**
 * Explicit non-durable in-memory repository for unit tests.
 */
export class InMemoryCommercialRepository {
  constructor() {
    this.programs = [];
    this.entries = [];
  }

  isDurable() {
    return false;
  }

  async createProgram(ownerId, rawInput) {
    const validated = validateCommercialProgramInput(rawInput);
    const existing = this.programs.find(
      (p) => p.ownerId === ownerId && p.idempotencyKey === validated.idempotencyKey
    );
    if (existing) {
      return { deduplicated: true, program: toSafeCommercialProgramDto(existing) };
    }
    const now = new Date().toISOString();
    const record = {
      id: randomUUID(),
      ownerId,
      ...validated,
      createdAt: now,
      updatedAt: now,
    };
    this.programs.push(record);
    return { deduplicated: false, program: toSafeCommercialProgramDto(record) };
  }

  async transitionProgramStatus(ownerId, programId, rawInput) {
    const prog = this.programs.find((p) => p.id === programId && p.ownerId === ownerId);
    if (!prog) throw repoError("COMMERCIAL_PROGRAM_NOT_FOUND", 404);
    const transition = validateCommercialProgramTransition(prog, rawInput);
    prog.status = transition.toStatus;
    if (transition.ownerApprovalRef) prog.ownerApprovalRef = transition.ownerApprovalRef;
    prog.rightsVerified = transition.rightsVerified;
    prog.updatedAt = new Date().toISOString();
    return toSafeCommercialProgramDto(prog);
  }

  async listPrograms(ownerId, { directorId = null, streamType = null, status = null, limit = 50 } = {}) {
    const bounded = Math.min(Math.max(Number(limit) || 50, 1), 200);
    return this.programs
      .filter((p) => p.ownerId === ownerId)
      .filter((p) => (!directorId ? true : p.directorId === directorId))
      .filter((p) => (!streamType ? true : p.streamType === streamType))
      .filter((p) => (!status ? true : p.status === status))
      .slice(-bounded)
      .reverse()
      .map(toSafeCommercialProgramDto);
  }

  async recordLedgerEntry(ownerId, rawInput) {
    const validated = validateLedgerEntryInput(rawInput);
    const existing = this.entries.find(
      (e) => e.ownerId === ownerId && e.idempotencyKey === validated.idempotencyKey
    );
    if (existing) {
      return { deduplicated: true, entry: toSafeLedgerEntryDto(existing) };
    }
    if (validated.programId) {
      const prog = this.programs.find(
        (p) => p.id === validated.programId && p.ownerId === ownerId && p.directorId === validated.directorId
      );
      if (!prog) throw repoError("COMMERCIAL_PROGRAM_NOT_FOUND", 404);
    }
    const record = {
      id: randomUUID(),
      ownerId,
      ...validated,
      createdAt: new Date().toISOString(),
    };
    this.entries.push(record);
    return { deduplicated: false, entry: toSafeLedgerEntryDto(record) };
  }

  async listLedgerEntries(ownerId, { directorId = null, entryClass = null, currency = null, limit = 100 } = {}) {
    const bounded = Math.min(Math.max(Number(limit) || 100, 1), 500);
    return this.entries
      .filter((e) => e.ownerId === ownerId)
      .filter((e) => (!directorId ? true : e.directorId === directorId))
      .filter((e) => (!entryClass ? true : e.entryClass === entryClass))
      .filter((e) => (!currency ? true : e.currency === String(currency).toUpperCase()))
      .slice(-bounded)
      .reverse()
      .map(toSafeLedgerEntryDto);
  }

  async summarizeLedger(ownerId, { directorId = null } = {}) {
    const matching = this.entries
      .filter((e) => e.ownerId === ownerId)
      .filter((e) => (!directorId ? true : e.directorId === directorId));
    return {
      directorId: directorId ?? null,
      ...summarizeFinancialLedger(matching),
    };
  }
}
