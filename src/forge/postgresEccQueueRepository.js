/**
 * ST Production House — PostgreSQL 15 Repository for HERMES -> ECC Engineering
 * Work Queue (sql/048_ecc_engineering_queue.sql, Gap G11).
 *
 * Uses parameterized SQL, transactional status transitions + append-only event
 * rows, and strict owner_id scoping on every read and write.
 */

import { randomUUID } from "node:crypto";
import {
  validateEngineeringRequestInput,
  validateTriageTransition,
  validateClosureInput,
  toSafeEngineeringRequestDto,
  toSafeEngineeringEventDto,
} from "./eccEngineeringQueue.js";

function repoError(code, httpStatus = 400) {
  const err = new Error(code);
  err.code = code;
  err.httpStatus = httpStatus;
  return err;
}

export class PostgresEccQueueRepository {
  constructor(pool) {
    if (!pool || typeof pool.connect !== "function" || typeof pool.query !== "function") {
      throw new Error("POSTGRES_POOL_REQUIRED");
    }
    this.pool = pool;
  }

  isDurable() {
    return true;
  }

  async submitRequest(ownerId, rawInput, { actorRole = "HERMES" } = {}) {
    const validated = validateEngineeringRequestInput(rawInput);
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");

      const existing = await client.query(
        `SELECT * FROM ecc_engineering_requests WHERE owner_id = $1 AND idempotency_key = $2`,
        [ownerId, validated.idempotencyKey]
      );
      if (existing.rows[0]) {
        await client.query("COMMIT");
        return { deduplicated: true, request: toSafeEngineeringRequestDto(existing.rows[0]) };
      }

      const inserted = await client.query(
        `INSERT INTO ecc_engineering_requests (
          owner_id,
          idempotency_key,
          requesting_domain,
          title,
          motivation_evidence,
          affected_systems,
          acceptance_test,
          authority_class,
          owner_approval_ref,
          priority,
          status
        ) VALUES ($1,$2,$3,$4,$5::jsonb,$6::text[],$7,$8,$9,$10,$11)
        ON CONFLICT (owner_id, idempotency_key) DO NOTHING
        RETURNING *`,
        [
          ownerId,
          validated.idempotencyKey,
          validated.requestingDomain,
          validated.title,
          JSON.stringify(validated.motivationEvidence),
          validated.affectedSystems,
          validated.acceptanceTest,
          validated.authorityClass,
          validated.ownerApprovalRef,
          validated.priority,
          validated.initialStatus,
        ]
      );

      if (!inserted.rows[0]) {
        const raced = await client.query(
          `SELECT * FROM ecc_engineering_requests WHERE owner_id = $1 AND idempotency_key = $2`,
          [ownerId, validated.idempotencyKey]
        );
        await client.query("COMMIT");
        return { deduplicated: true, request: toSafeEngineeringRequestDto(raced.rows[0]) };
      }

      const created = inserted.rows[0];
      await client.query(
        `INSERT INTO ecc_engineering_request_events (
          request_id, owner_id, action, from_status, to_status, actor_role, detail
        ) VALUES ($1,$2,'SUBMITTED',NULL,$3,$4,$5::jsonb)`,
        [
          created.id,
          ownerId,
          created.status,
          actorRole,
          JSON.stringify({
            requestingDomain: validated.requestingDomain,
            authorityClass: validated.authorityClass,
            priority: validated.priority,
          }),
        ]
      );

      await client.query("COMMIT");
      return { deduplicated: false, request: toSafeEngineeringRequestDto(created) };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }

  async listRequests(ownerId, { status = null, domain = null, limit = 50 } = {}) {
    const boundedLimit = Math.min(Math.max(Number(limit) || 50, 1), 200);
    const params = [ownerId];
    const clauses = ["owner_id = $1"];

    if (status) {
      params.push(String(status));
      clauses.push(`status = $${params.length}`);
    }
    if (domain) {
      params.push(String(domain));
      clauses.push(`requesting_domain = $${params.length}`);
    }
    params.push(boundedLimit);

    const { rows } = await this.pool.query(
      `SELECT * FROM ecc_engineering_requests
        WHERE ${clauses.join(" AND ")}
        ORDER BY created_at DESC, request_number DESC
        LIMIT $${params.length}`,
      params
    );
    return rows.map(toSafeEngineeringRequestDto);
  }

  async getRequestWithEvents(ownerId, requestId) {
    const reqRes = await this.pool.query(
      `SELECT * FROM ecc_engineering_requests WHERE id = $1 AND owner_id = $2`,
      [requestId, ownerId]
    );
    if (!reqRes.rows[0]) return null;

    const eventsRes = await this.pool.query(
      `SELECT * FROM ecc_engineering_request_events
        WHERE request_id = $1 AND owner_id = $2
        ORDER BY created_at ASC`,
      [requestId, ownerId]
    );

    return {
      request: toSafeEngineeringRequestDto(reqRes.rows[0]),
      events: eventsRes.rows.map(toSafeEngineeringEventDto),
    };
  }

  async triageRequest(ownerId, requestId, rawInput) {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const currentRes = await client.query(
        `SELECT * FROM ecc_engineering_requests WHERE id = $1 AND owner_id = $2 FOR UPDATE`,
        [requestId, ownerId]
      );
      if (!currentRes.rows[0]) {
        throw repoError("ECC_REQUEST_NOT_FOUND", 404);
      }
      const current = toSafeEngineeringRequestDto(currentRes.rows[0]);
      const transition = validateTriageTransition(current, rawInput);

      const updated = await client.query(
        `UPDATE ecc_engineering_requests
            SET status = $3,
                triage_note = COALESCE($4, triage_note),
                triage_actor = $5,
                blocker_reason = $6,
                owner_approval_ref = COALESCE($7, owner_approval_ref),
                updated_at = clock_timestamp()
          WHERE id = $1 AND owner_id = $2
          RETURNING *`,
        [
          requestId,
          ownerId,
          transition.toStatus,
          transition.triageNote,
          transition.actorRole,
          transition.blockerReason,
          transition.ownerApprovalRef,
        ]
      );

      await client.query(
        `INSERT INTO ecc_engineering_request_events (
          request_id, owner_id, action, from_status, to_status, actor_role, detail
        ) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb)`,
        [
          requestId,
          ownerId,
          transition.action,
          transition.fromStatus,
          transition.toStatus,
          transition.actorRole,
          JSON.stringify({
            triageNote: transition.triageNote,
            blockerReason: transition.blockerReason,
          }),
        ]
      );

      await client.query("COMMIT");
      return toSafeEngineeringRequestDto(updated.rows[0]);
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }

  async closeRequest(ownerId, requestId, rawInput) {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const currentRes = await client.query(
        `SELECT * FROM ecc_engineering_requests WHERE id = $1 AND owner_id = $2 FOR UPDATE`,
        [requestId, ownerId]
      );
      if (!currentRes.rows[0]) {
        throw repoError("ECC_REQUEST_NOT_FOUND", 404);
      }
      const current = toSafeEngineeringRequestDto(currentRes.rows[0]);
      const closure = validateClosureInput(current, rawInput);

      const updated = await client.query(
        `UPDATE ecc_engineering_requests
            SET status = 'CLOSED_VERIFIED',
                triage_note = COALESCE($3, triage_note),
                triage_actor = $4,
                blocker_reason = NULL,
                closure_evidence = $5::jsonb,
                closed_at = clock_timestamp(),
                updated_at = clock_timestamp()
          WHERE id = $1 AND owner_id = $2
          RETURNING *`,
        [
          requestId,
          ownerId,
          closure.triageNote,
          closure.actorRole,
          JSON.stringify(closure.closureEvidence),
        ]
      );

      await client.query(
        `INSERT INTO ecc_engineering_request_events (
          request_id, owner_id, action, from_status, to_status, actor_role, detail
        ) VALUES ($1,$2,'CLOSED_VERIFIED',$3,'CLOSED_VERIFIED',$4,$5::jsonb)`,
        [
          requestId,
          ownerId,
          closure.fromStatus,
          closure.actorRole,
          JSON.stringify(closure.closureEvidence),
        ]
      );

      await client.query("COMMIT");
      return toSafeEngineeringRequestDto(updated.rows[0]);
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }
}

/**
 * Explicit non-durable in-memory repository for unit tests & labelled demo adapters.
 */
export class InMemoryEccQueueRepository {
  constructor() {
    this.requests = [];
    this.events = [];
    this.seq = 0;
  }

  isDurable() {
    return false;
  }

  async submitRequest(ownerId, rawInput, { actorRole = "HERMES" } = {}) {
    const validated = validateEngineeringRequestInput(rawInput);
    const existing = this.requests.find(
      (r) => r.ownerId === ownerId && r.idempotencyKey === validated.idempotencyKey
    );
    if (existing) {
      return { deduplicated: true, request: toSafeEngineeringRequestDto(existing) };
    }

    const now = new Date().toISOString();
    this.seq += 1;
    const record = {
      id: randomUUID(),
      requestNumber: this.seq,
      ownerId,
      idempotencyKey: validated.idempotencyKey,
      requestingDomain: validated.requestingDomain,
      title: validated.title,
      motivationEvidence: validated.motivationEvidence,
      affectedSystems: [...validated.affectedSystems],
      acceptanceTest: validated.acceptanceTest,
      authorityClass: validated.authorityClass,
      ownerApprovalRef: validated.ownerApprovalRef,
      priority: validated.priority,
      status: validated.initialStatus,
      triageNote: null,
      triageActor: null,
      blockerReason: null,
      closureEvidence: null,
      closedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    this.requests.push(record);
    this.events.push({
      id: randomUUID(),
      requestId: record.id,
      ownerId,
      action: "SUBMITTED",
      fromStatus: null,
      toStatus: record.status,
      actorRole,
      detail: {
        requestingDomain: validated.requestingDomain,
        authorityClass: validated.authorityClass,
        priority: validated.priority,
      },
      createdAt: now,
    });

    return { deduplicated: false, request: toSafeEngineeringRequestDto(record) };
  }

  async listRequests(ownerId, { status = null, domain = null, limit = 50 } = {}) {
    const bounded = Math.min(Math.max(Number(limit) || 50, 1), 200);
    return this.requests
      .filter((r) => r.ownerId === ownerId)
      .filter((r) => (!status ? true : r.status === status))
      .filter((r) => (!domain ? true : r.requestingDomain === domain))
      .slice(-bounded)
      .reverse()
      .map(toSafeEngineeringRequestDto);
  }

  async getRequestWithEvents(ownerId, requestId) {
    const req = this.requests.find((r) => r.id === requestId && r.ownerId === ownerId);
    if (!req) return null;
    const evs = this.events
      .filter((e) => e.requestId === requestId && e.ownerId === ownerId)
      .map(toSafeEngineeringEventDto);
    return { request: toSafeEngineeringRequestDto(req), events: evs };
  }

  async triageRequest(ownerId, requestId, rawInput) {
    const req = this.requests.find((r) => r.id === requestId && r.ownerId === ownerId);
    if (!req) throw repoError("ECC_REQUEST_NOT_FOUND", 404);
    const transition = validateTriageTransition(req, rawInput);
    const now = new Date().toISOString();

    req.status = transition.toStatus;
    if (transition.triageNote) req.triageNote = transition.triageNote;
    req.triageActor = transition.actorRole;
    req.blockerReason = transition.blockerReason;
    if (transition.ownerApprovalRef) req.ownerApprovalRef = transition.ownerApprovalRef;
    req.updatedAt = now;

    this.events.push({
      id: randomUUID(),
      requestId: req.id,
      ownerId,
      action: transition.action,
      fromStatus: transition.fromStatus,
      toStatus: transition.toStatus,
      actorRole: transition.actorRole,
      detail: {
        triageNote: transition.triageNote,
        blockerReason: transition.blockerReason,
      },
      createdAt: now,
    });

    return toSafeEngineeringRequestDto(req);
  }

  async closeRequest(ownerId, requestId, rawInput) {
    const req = this.requests.find((r) => r.id === requestId && r.ownerId === ownerId);
    if (!req) throw repoError("ECC_REQUEST_NOT_FOUND", 404);
    const closure = validateClosureInput(req, rawInput);
    const now = new Date().toISOString();

    req.status = "CLOSED_VERIFIED";
    if (closure.triageNote) req.triageNote = closure.triageNote;
    req.triageActor = closure.actorRole;
    req.blockerReason = null;
    req.closureEvidence = closure.closureEvidence;
    req.closedAt = now;
    req.updatedAt = now;

    this.events.push({
      id: randomUUID(),
      requestId: req.id,
      ownerId,
      action: "CLOSED_VERIFIED",
      fromStatus: closure.fromStatus,
      toStatus: "CLOSED_VERIFIED",
      actorRole: closure.actorRole,
      detail: closure.closureEvidence,
      createdAt: now,
    });

    return toSafeEngineeringRequestDto(req);
  }
}
