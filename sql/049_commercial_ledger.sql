BEGIN;
-- 049 — Per-Director Commercial Operations & 9-Class Financial Ledger
-- (Blueprint §11, §19.2, Gap G2).
--
-- Additive only: sql/001..048 are untouched. PostgreSQL 15+ compatible.
--
-- Design notes:
--   * Scoped by owner_id and director_id so each Independent Director owns
--     isolated commercial programs and financial records.
--   * Enforces the 5 normative revenue streams (§11.1) and the 9-class
--     financial reporting model (§11.3), never mixing estimated or potential
--     figures with contracted, earned, platform-reported, affiliate, or
--     received amounts.
--   * commercial_ledger_entries is append-only (BEFORE UPDATE/DELETE trigger).

CREATE TABLE IF NOT EXISTS commercial_programs (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id           TEXT NOT NULL CHECK (length(owner_id) BETWEEN 1 AND 80),
  director_id        TEXT NOT NULL CHECK (length(director_id) BETWEEN 1 AND 80),
  idempotency_key    TEXT NOT NULL CHECK (length(idempotency_key) BETWEEN 1 AND 120),
  stream_type        TEXT NOT NULL CHECK (
    stream_type IN (
      'platform_monetisation',
      'affiliate_marketing',
      'brand_collaboration',
      'brand_sponsorship',
      'ip_licensing'
    )
  ),
  title              TEXT NOT NULL CHECK (length(title) BETWEEN 2 AND 200),
  counterparty_name  TEXT NULL CHECK (counterparty_name IS NULL OR length(counterparty_name) <= 160),
  product_identity   TEXT NULL CHECK (product_identity IS NULL OR length(product_identity) <= 160),
  promote_main_video BOOLEAN NOT NULL DEFAULT FALSE,
  disclosure_text    TEXT NULL CHECK (disclosure_text IS NULL OR length(disclosure_text) <= 500),
  rights_verified    BOOLEAN NOT NULL DEFAULT FALSE,
  owner_approval_ref TEXT NULL CHECK (owner_approval_ref IS NULL OR length(owner_approval_ref) BETWEEN 1 AND 160),
  status             TEXT NOT NULL CHECK (
    status IN ('PROPOSED', 'OWNER_APPROVED', 'ACTIVE', 'COMPLETED', 'REJECTED', 'ARCHIVED')
  ),
  metadata           JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(metadata) = 'object'),
  created_at         TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (owner_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_commercial_programs_owner_director
  ON commercial_programs (owner_id, director_id, stream_type, status);

CREATE TABLE IF NOT EXISTS commercial_ledger_entries (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id            TEXT NOT NULL CHECK (length(owner_id) BETWEEN 1 AND 80),
  director_id         TEXT NOT NULL CHECK (length(director_id) BETWEEN 1 AND 80),
  program_id          UUID NULL REFERENCES commercial_programs(id) ON DELETE SET NULL,
  idempotency_key     TEXT NOT NULL CHECK (length(idempotency_key) BETWEEN 1 AND 120),
  entry_class         TEXT NOT NULL CHECK (
    entry_class IN (
      'estimated_revenue',
      'potential_revenue',
      'contracted_revenue',
      'earned_revenue',
      'verified_platform_revenue',
      'affiliate_commission',
      'received_payment',
      'operating_cost',
      'provider_cost'
    )
  ),
  currency            TEXT NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  amount_minor        BIGINT NOT NULL CHECK (amount_minor > 0),
  occurred_on         DATE NOT NULL,
  source_reference    TEXT NOT NULL CHECK (length(source_reference) BETWEEN 2 AND 160),
  artifact_sha256     TEXT NULL CHECK (artifact_sha256 IS NULL OR artifact_sha256 ~ '^[0-9a-f]{64}$'),
  release_id          TEXT NULL CHECK (release_id IS NULL OR length(release_id) <= 80),
  disclosure_verified BOOLEAN NOT NULL DEFAULT FALSE,
  owner_approval_ref  TEXT NULL CHECK (owner_approval_ref IS NULL OR length(owner_approval_ref) BETWEEN 1 AND 160),
  notes               TEXT NULL CHECK (notes IS NULL OR length(notes) <= 500),
  created_at          TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (owner_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_commercial_ledger_owner_director_class
  ON commercial_ledger_entries (owner_id, director_id, entry_class, occurred_on DESC);

CREATE OR REPLACE FUNCTION commercial_ledger_entries_append_only()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'APPEND_ONLY_VIOLATION';
END;
$$;

DROP TRIGGER IF EXISTS trg_commercial_ledger_entries_append_only ON commercial_ledger_entries;
CREATE TRIGGER trg_commercial_ledger_entries_append_only
  BEFORE UPDATE OR DELETE ON commercial_ledger_entries
  FOR EACH ROW EXECUTE FUNCTION commercial_ledger_entries_append_only();

COMMIT;
