BEGIN;
-- 054 — Per-Director Distribution Profiles, Platform Capability Matrix,
-- Compliance Audits, Shared Platform Quota Pools & Localization Packages
-- (Blueprint §6.1, §10.4, §19.6–19.9; Gaps G1, G3, G4, G5, G9).
--
-- Additive only: sql/001..053 are untouched (AGENTS.md R1). PostgreSQL 15+ compatible.

CREATE TABLE IF NOT EXISTS director_distribution_profiles (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id            TEXT NOT NULL CHECK (length(owner_id) BETWEEN 1 AND 80),
  director_id         TEXT NOT NULL CHECK (length(director_id) BETWEEN 1 AND 80),
  platform            TEXT NOT NULL CHECK (platform IN ('youtube', 'instagram', 'facebook', 'snapchat', 'bilibili')),
  destination         TEXT NOT NULL DEFAULT 'youtube' CHECK (destination IN ('youtube', 'shorts', 'instagram', 'facebook', 'snapchat', 'bilibili')),
  account_ref         TEXT NULL CHECK (account_ref IS NULL OR length(account_ref) <= 160),
  account_owner       TEXT NULL CHECK (account_owner IS NULL OR length(account_owner) <= 160),
  language            TEXT NOT NULL DEFAULT 'en' CHECK (length(language) BETWEEN 2 AND 24),
  region              TEXT NOT NULL DEFAULT 'global' CHECK (length(region) BETWEEN 2 AND 32),
  allowed_formats     JSONB NOT NULL DEFAULT '["longform","reels"]'::jsonb CHECK (jsonb_typeof(allowed_formats) = 'array'),
  disclosure_defaults TEXT NULL CHECK (disclosure_defaults IS NULL OR length(disclosure_defaults) <= 400),
  status              TEXT NOT NULL DEFAULT 'not_configured' CHECK (
    status IN (
      'not_configured',
      'access_unverified',
      'credentials_pending',
      'approved_private_only',
      'live_enabled',
      'suspended'
    )
  ),
  suspension_reason   TEXT NULL CHECK (suspension_reason IS NULL OR length(suspension_reason) <= 300),
  receipt_id          TEXT NULL CHECK (receipt_id IS NULL OR length(receipt_id) <= 120),
  charter_version     INTEGER NOT NULL DEFAULT 1 CHECK (charter_version >= 1),
  oauth_connection_id TEXT NULL CHECK (oauth_connection_id IS NULL OR length(oauth_connection_id) <= 120),
  created_at          TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (owner_id, director_id, platform)
);

CREATE INDEX IF NOT EXISTS idx_director_distribution_profiles_owner
  ON director_distribution_profiles (owner_id, director_id, status);

CREATE TABLE IF NOT EXISTS director_distribution_audit (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id        TEXT NOT NULL CHECK (length(owner_id) BETWEEN 1 AND 80),
  director_id     TEXT NOT NULL CHECK (length(director_id) BETWEEN 1 AND 80),
  platform        TEXT NOT NULL CHECK (platform IN ('youtube', 'instagram', 'facebook', 'snapchat', 'bilibili')),
  from_status     TEXT NULL,
  to_status       TEXT NOT NULL CHECK (
    to_status IN (
      'not_configured',
      'access_unverified',
      'credentials_pending',
      'approved_private_only',
      'live_enabled',
      'suspended'
    )
  ),
  reason          TEXT NOT NULL CHECK (length(reason) BETWEEN 1 AND 400),
  receipt_id      TEXT NULL CHECK (receipt_id IS NULL OR length(receipt_id) <= 120),
  actor_role      TEXT NOT NULL CHECK (actor_role IN ('OWNER', 'HERMES', 'SYSTEM')),
  charter_version INTEGER NOT NULL DEFAULT 1 CHECK (charter_version >= 1),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX IF NOT EXISTS idx_director_distribution_audit_lookup
  ON director_distribution_audit (owner_id, director_id, platform, created_at DESC);

CREATE OR REPLACE FUNCTION director_distribution_audit_append_only()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'APPEND_ONLY_VIOLATION';
END;
$$;

DROP TRIGGER IF EXISTS trg_director_distribution_audit_append_only ON director_distribution_audit;
CREATE TRIGGER trg_director_distribution_audit_append_only
  BEFORE UPDATE OR DELETE ON director_distribution_audit
  FOR EACH ROW EXECUTE FUNCTION director_distribution_audit_append_only();

CREATE TABLE IF NOT EXISTS platform_capability_matrix (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id            TEXT NOT NULL CHECK (length(owner_id) BETWEEN 1 AND 80),
  director_id         TEXT NOT NULL CHECK (length(director_id) BETWEEN 1 AND 80),
  platform            TEXT NOT NULL CHECK (platform IN ('youtube', 'instagram', 'facebook', 'snapchat', 'bilibili')),
  feature             TEXT NOT NULL CHECK (length(feature) BETWEEN 2 AND 80),
  support_state       TEXT NOT NULL DEFAULT 'unknown' CHECK (support_state IN ('verified', 'unsupported', 'unknown')),
  media_specs         JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(media_specs) = 'object'),
  evidence_receipt_id TEXT NULL CHECK (evidence_receipt_id IS NULL OR length(evidence_receipt_id) <= 120),
  observed_at         TIMESTAMPTZ NULL,
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (owner_id, director_id, platform, feature)
);

CREATE INDEX IF NOT EXISTS idx_platform_capability_matrix_lookup
  ON platform_capability_matrix (owner_id, director_id, platform);

CREATE TABLE IF NOT EXISTS platform_compliance_audits (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id     TEXT NOT NULL CHECK (length(owner_id) BETWEEN 1 AND 80),
  director_id  TEXT NOT NULL CHECK (length(director_id) BETWEEN 1 AND 80),
  platform     TEXT NOT NULL CHECK (platform IN ('youtube', 'instagram', 'facebook', 'snapchat', 'bilibili')),
  audit_kind   TEXT NOT NULL CHECK (length(audit_kind) BETWEEN 2 AND 80),
  status       TEXT NOT NULL DEFAULT 'unknown' CHECK (status IN ('not_submitted', 'pending_review', 'approved', 'rejected', 'unknown')),
  evidence_ref TEXT NULL CHECK (evidence_ref IS NULL OR length(evidence_ref) <= 200),
  notes        TEXT NULL CHECK (notes IS NULL OR length(notes) <= 500),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (owner_id, director_id, platform, audit_kind)
);

CREATE TABLE IF NOT EXISTS shared_platform_quota_pools (
  id                         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id                   TEXT NOT NULL CHECK (length(owner_id) BETWEEN 1 AND 80),
  platform                   TEXT NOT NULL CHECK (platform IN ('youtube', 'instagram', 'facebook', 'snapchat', 'bilibili')),
  pool_key                   TEXT NOT NULL CHECK (length(pool_key) BETWEEN 2 AND 80),
  daily_limit_units          INTEGER NOT NULL CHECK (daily_limit_units >= 1),
  reserved_headroom_units    INTEGER NOT NULL DEFAULT 0 CHECK (reserved_headroom_units >= 0),
  per_director_fair_share_units INTEGER NOT NULL CHECK (per_director_fair_share_units >= 1),
  used_units                 INTEGER NOT NULL DEFAULT 0 CHECK (used_units >= 0),
  reserved_units             INTEGER NOT NULL DEFAULT 0 CHECK (reserved_units >= 0),
  reset_at                   TIMESTAMPTZ NOT NULL,
  status                     TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'exhausted', 'paused')),
  updated_at                 TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (owner_id, platform, pool_key)
);

CREATE TABLE IF NOT EXISTS shared_platform_quota_reservations (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id        TEXT NOT NULL CHECK (length(owner_id) BETWEEN 1 AND 80),
  pool_id         UUID NOT NULL REFERENCES shared_platform_quota_pools(id) ON DELETE CASCADE,
  platform        TEXT NOT NULL CHECK (platform IN ('youtube', 'instagram', 'facebook', 'snapchat', 'bilibili')),
  pool_key        TEXT NOT NULL CHECK (length(pool_key) BETWEEN 2 AND 80),
  director_id     TEXT NOT NULL CHECK (length(director_id) BETWEEN 1 AND 80),
  operation_key   TEXT NOT NULL CHECK (length(operation_key) BETWEEN 2 AND 80),
  units           INTEGER NOT NULL CHECK (units >= 1),
  idempotency_key TEXT NOT NULL CHECK (length(idempotency_key) BETWEEN 3 AND 120),
  status          TEXT NOT NULL DEFAULT 'reserved' CHECK (status IN ('reserved', 'committed', 'released')),
  reason          TEXT NULL CHECK (reason IS NULL OR length(reason) <= 300),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  resolved_at     TIMESTAMPTZ NULL,
  UNIQUE (owner_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_shared_quota_res_owner_pool_dir
  ON shared_platform_quota_reservations (owner_id, pool_id, director_id, status);

CREATE TABLE IF NOT EXISTS localization_packages (
  id                       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id                 TEXT NOT NULL CHECK (length(owner_id) BETWEEN 1 AND 80),
  director_id              TEXT NOT NULL CHECK (length(director_id) BETWEEN 1 AND 80),
  source_release_id        TEXT NOT NULL CHECK (length(source_release_id) BETWEEN 2 AND 80),
  source_language          TEXT NOT NULL CHECK (length(source_language) BETWEEN 2 AND 24),
  target_language          TEXT NOT NULL CHECK (length(target_language) BETWEEN 2 AND 24),
  localized_title          TEXT NOT NULL CHECK (length(localized_title) BETWEEN 2 AND 200),
  localized_disclosure     TEXT NULL CHECK (localized_disclosure IS NULL OR length(localized_disclosure) <= 500),
  voice_profile_ref        TEXT NOT NULL CHECK (length(voice_profile_ref) BETWEEN 2 AND 80),
  subtitle_format          TEXT NOT NULL DEFAULT 'srt' CHECK (subtitle_format IN ('srt', 'vtt')),
  script_adaptation_status TEXT NOT NULL DEFAULT 'planned' CHECK (script_adaptation_status IN ('planned', 'ready', 'verified')),
  dubbing_status           TEXT NOT NULL DEFAULT 'planned' CHECK (dubbing_status IN ('planned', 'ready', 'verified')),
  packaging_status         TEXT NOT NULL DEFAULT 'planned' CHECK (packaging_status IN ('planned', 'ready', 'verified')),
  source_artifact_sha256   TEXT NULL CHECK (source_artifact_sha256 IS NULL OR source_artifact_sha256 ~ '^[0-9a-f]{64}$'),
  package_sha256           TEXT NOT NULL CHECK (package_sha256 ~ '^[0-9a-f]{64}$'),
  overwrites_source_artifact BOOLEAN NOT NULL DEFAULT false,
  updated_at               TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (owner_id, director_id, source_release_id, target_language)
);

CREATE INDEX IF NOT EXISTS idx_localization_packages_lookup
  ON localization_packages (owner_id, director_id, source_release_id);

-- Director RLS policies (mirrors sql/052)
ALTER TABLE director_distribution_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE director_distribution_profiles FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS director_distribution_profiles_self_policy ON director_distribution_profiles;
CREATE POLICY director_distribution_profiles_self_policy
  ON director_distribution_profiles
  USING (current_user NOT LIKE 'st_dir_%' OR forge_director_role_for_agent(director_id) = current_user)
  WITH CHECK (current_user NOT LIKE 'st_dir_%' OR forge_director_role_for_agent(director_id) = current_user);

ALTER TABLE director_distribution_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE director_distribution_audit FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS director_distribution_audit_self_policy ON director_distribution_audit;
CREATE POLICY director_distribution_audit_self_policy
  ON director_distribution_audit
  USING (current_user NOT LIKE 'st_dir_%' OR forge_director_role_for_agent(director_id) = current_user)
  WITH CHECK (current_user NOT LIKE 'st_dir_%' OR forge_director_role_for_agent(director_id) = current_user);

ALTER TABLE platform_capability_matrix ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform_capability_matrix FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS platform_capability_matrix_self_policy ON platform_capability_matrix;
CREATE POLICY platform_capability_matrix_self_policy
  ON platform_capability_matrix
  USING (current_user NOT LIKE 'st_dir_%' OR forge_director_role_for_agent(director_id) = current_user)
  WITH CHECK (current_user NOT LIKE 'st_dir_%' OR forge_director_role_for_agent(director_id) = current_user);

ALTER TABLE platform_compliance_audits ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform_compliance_audits FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS platform_compliance_audits_self_policy ON platform_compliance_audits;
CREATE POLICY platform_compliance_audits_self_policy
  ON platform_compliance_audits
  USING (current_user NOT LIKE 'st_dir_%' OR forge_director_role_for_agent(director_id) = current_user)
  WITH CHECK (current_user NOT LIKE 'st_dir_%' OR forge_director_role_for_agent(director_id) = current_user);

ALTER TABLE shared_platform_quota_reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE shared_platform_quota_reservations FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS shared_platform_quota_reservations_self_policy ON shared_platform_quota_reservations;
CREATE POLICY shared_platform_quota_reservations_self_policy
  ON shared_platform_quota_reservations
  USING (current_user NOT LIKE 'st_dir_%' OR forge_director_role_for_agent(director_id) = current_user)
  WITH CHECK (current_user NOT LIKE 'st_dir_%' OR forge_director_role_for_agent(director_id) = current_user);

ALTER TABLE localization_packages ENABLE ROW LEVEL SECURITY;
ALTER TABLE localization_packages FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS localization_packages_self_policy ON localization_packages;
CREATE POLICY localization_packages_self_policy
  ON localization_packages
  USING (current_user NOT LIKE 'st_dir_%' OR forge_director_role_for_agent(director_id) = current_user)
  WITH CHECK (current_user NOT LIKE 'st_dir_%' OR forge_director_role_for_agent(director_id) = current_user);

COMMIT;
