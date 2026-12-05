# HERMES → ECC Durable Engineering Request Queue (Blueprint §19.5, Gap G11)

## Purpose

Separates operational business requests (`HERMES → ECC`) from the episode **production job queue** (`src/manager/hermesJobBridge.js`). A chat note or dashboard memo is not an engineering work request; every engineering change requested by HERMES enters through `/api/ecc/engineering-requests`.

## Persistence & Database Schema (`sql/048_ecc_engineering_queue.sql`)

- **`ecc_engineering_requests`**: Stores Owner-scoped, idempotent `(owner_id, idempotency_key)` requests with `requesting_domain`, `title`, `motivation_evidence` (`jsonb`), `affected_systems` (`text[]`), `acceptance_test`, `authority_class` (`ecc_engineering | hermes_operational | owner_reserved`), `owner_approval_ref`, `priority`, `status`, `triage_note`, `blocker_reason`, and structured `closure_evidence`.
- **`ecc_engineering_request_events`**: Append-only audit trail protected by PostgreSQL triggers (`BEFORE UPDATE OR DELETE` raises `APPEND_ONLY_VIOLATION`).

## Authority & Safety Enforcements (`src/forge/eccEngineeringQueue.js`)

1. **Owner-Reserved Gate**: Requests classified as `owner_reserved` cannot transition to `IN_PROGRESS` (`403 OWNER_AUTHORIZATION_REQUIRED`) unless `ownerApprovalRef` is bound.
2. **Evidence-Backed Closure**: Transition to `CLOSED_VERIFIED` requires `actorRole` of `ECC` or `OWNER` and structured `closureEvidence` containing `outcome: "PASS"`, `verificationCommand`, and `artifactRef`.
3. **Rule 15 & Rule 17 Hygiene**: Internal agent names (loaded dynamically from `PRELOADED_AGENTS`) and secret-like strings (`vault://`, API keys, tokens) are rejected before persistence. All responses use strict DTO allowlists.
4. **Honest Storage Degradation**: When PostgreSQL is unavailable, `/api/ecc/*` fails closed with `503 ECC_QUEUE_STORAGE_UNAVAILABLE`.

## HTTP Endpoints (`/api/ecc`, `src/api/eccQueueRouter.js`)

- `GET /api/ecc/engineering-requests` — Filterable by `status`, `domain`, `limit`.
- `GET /api/ecc/engineering-requests/:id` — Returns request + chronological append-only event log.
- `POST /api/ecc/engineering-requests` — Idempotent submission (returns `201` on creation, `200` on idempotent replay).
- `POST /api/ecc/engineering-requests/:id/triage` — State transitions (`TRIAGED`, `IN_PROGRESS`, `BLOCKED`, `REJECTED`).
- `POST /api/ecc/engineering-requests/:id/close` — Verified closure (`CLOSED_VERIFIED`).
