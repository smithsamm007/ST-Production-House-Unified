BEGIN;
-- Deferred (originally 048) — HERMES → ECC durable engineering work queue (Blueprint §19.5, G11).
--
-- Unnumbered per export preparation so active sql/ contains the minimum sequence
-- needed for the first JARVIS episode and six destinations. PostgreSQL 15+ compatible.
--
-- Design notes:
--   * Separates the durable HERMES → ECC engineering request queue from the
--     production job queue (hermesJobBridge.js).
--   * Idempotent submissions per (owner_id, idempotency_key).
--   * Authority boundary enforcement: 'owner_reserved' requests record
--     owner_approval_ref and cannot enter execution without Owner approval.
--   * Requests close as CLOSED_VERIFIED only with recorded closure_evidence.
--   * ecc_engineering_request_events is append-only (BEFORE UPDATE/DELETE trigger).

CREATE TABLE IF NOT EXISTS ecc_engineering_requests (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_number      BIGINT GENERATED ALWAYS AS IDENTITY,
  owner_id            TEXT NOT NULL CHECK (length(owner_id) BETWEEN 1 AND 80),
  idempotency_key     TEXT NOT NULL CHECK (length(idempotency_key) BETWEEN 1 AND 120),
  requesting_domain   TEXT NOT NULL CHECK (
    requesting_domain IN (
      'production',
      'media',
      'publishing',
      'analytics',
      'commercial',
      'security',
      'reliability',
      'director_ops',
      'owner_console'
    )
  ),
  title               TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
  motivation_evidence JSONB NOT NULL CHECK (jsonb_typeof(motivation_evidence) = 'object'),
  affected_systems    TEXT[] NOT NULL CHECK (array_length(affected_systems, 1) BETWEEN 1 AND 20),
  acceptance_test     TEXT NOT NULL CHECK (length(acceptance_test) BETWEEN 1 AND 500),
  authority_class     TEXT NOT NULL CHECK (
    authority_class IN ('ecc_engineering', 'hermes_operational', 'owner_reserved')
  ),
  owner_approval_ref  TEXT NULL CHECK (owner_approval_ref IS NULL OR length(owner_approval_ref) BETWEEN 1 AND 160),
  priority            TEXT NOT NULL DEFAULT 'normal' CHECK (
    priority IN ('critical', 'high', 'normal', 'low')
  ),
  status              TEXT NOT NULL CHECK (
    status IN ('SUBMITTED', 'TRIAGED', 'IN_PROGRESS', 'BLOCKED', 'CLOSED_VERIFIED', 'REJECTED')
  ),
  triage_note         TEXT NULL CHECK (triage_note IS NULL OR length(triage_note) <= 1000),
  triage_actor        TEXT NULL CHECK (triage_actor IS NULL OR length(triage_actor) <= 80),
  blocker_reason      TEXT NULL CHECK (blocker_reason IS NULL OR length(blocker_reason) <= 500),
  closure_evidence    JSONB NULL CHECK (closure_evidence IS NULL OR jsonb_typeof(closure_evidence) = 'object'),
  closed_at           TIMESTAMPTZ NULL,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (owner_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_ecc_eng_requests_owner_status
  ON ecc_engineering_requests (owner_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_ecc_eng_requests_owner_domain
  ON ecc_engineering_requests (owner_id, requesting_domain, created_at DESC);

CREATE TABLE IF NOT EXISTS ecc_engineering_request_events (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id  UUID NOT NULL REFERENCES ecc_engineering_requests(id) ON DELETE CASCADE,
  owner_id    TEXT NOT NULL CHECK (length(owner_id) BETWEEN 1 AND 80),
  action      TEXT NOT NULL CHECK (
    action IN ('SUBMITTED', 'TRIAGED', 'STARTED', 'BLOCKED', 'CLOSED_VERIFIED', 'REJECTED')
  ),
  from_status TEXT NULL,
  to_status   TEXT NOT NULL CHECK (
    to_status IN ('SUBMITTED', 'TRIAGED', 'IN_PROGRESS', 'BLOCKED', 'CLOSED_VERIFIED', 'REJECTED')
  ),
  actor_role  TEXT NOT NULL CHECK (actor_role IN ('HERMES', 'ECC', 'OWNER')),
  detail      JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX IF NOT EXISTS idx_ecc_eng_events_request
  ON ecc_engineering_request_events (request_id, created_at ASC);

CREATE OR REPLACE FUNCTION ecc_engineering_request_events_append_only()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'APPEND_ONLY_VIOLATION';
END;
$$;

DROP TRIGGER IF EXISTS trg_ecc_engineering_request_events_append_only ON ecc_engineering_request_events;
CREATE TRIGGER trg_ecc_engineering_request_events_append_only
  BEFORE UPDATE OR DELETE ON ecc_engineering_request_events
  FOR EACH ROW EXECUTE FUNCTION ecc_engineering_request_events_append_only();

COMMIT;
