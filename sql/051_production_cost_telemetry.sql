BEGIN;
-- 051 — Production Render, Compute, Storage, Quota & Cost-per-Minute Telemetry
-- (Blueprint §19.3 Measurement Duty, §19.8 M11, Gap G10).
--
-- Additive only: sql/001..050 are untouched (AGENTS.md R1). PostgreSQL 15+ compatible.
--
-- Design notes:
--   * Every completed production records measured wall-clock time, CPU/GPU compute
--     minutes, storage bytes written/retained, object count, per-provider quota
--     consumption, and actual recorded cost per completed minute.
--   * Unmeasured values remain NULL (serialized as "unknown") — never defaulted
--     to 0 and never fabricated from estimates.
--   * Append-only (BEFORE UPDATE/DELETE trigger) and Director-isolated via RLS.

CREATE TABLE IF NOT EXISTS production_cost_telemetry (
  id                              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id                        TEXT NOT NULL CHECK (length(owner_id) BETWEEN 1 AND 80),
  director_id                     TEXT NOT NULL CHECK (length(director_id) BETWEEN 1 AND 80),
  idempotency_key                 TEXT NOT NULL CHECK (length(idempotency_key) BETWEEN 1 AND 120),
  release_id                      TEXT NOT NULL CHECK (length(release_id) BETWEEN 1 AND 80),
  production_run_id               TEXT NOT NULL CHECK (length(production_run_id) BETWEEN 1 AND 120),
  artifact_sha256                 TEXT NULL CHECK (artifact_sha256 IS NULL OR artifact_sha256 ~ '^[0-9a-f]{64}$'),
  completed_video_seconds         NUMERIC(12, 3) NULL CHECK (completed_video_seconds IS NULL OR completed_video_seconds >= 0),
  render_wall_clock_ms            BIGINT NULL CHECK (render_wall_clock_ms IS NULL OR render_wall_clock_ms >= 0),
  vcpu_minutes                    NUMERIC(14, 4) NULL CHECK (vcpu_minutes IS NULL OR vcpu_minutes >= 0),
  gpu_minutes                     NUMERIC(14, 4) NULL CHECK (gpu_minutes IS NULL OR gpu_minutes >= 0),
  storage_bytes_written           BIGINT NULL CHECK (storage_bytes_written IS NULL OR storage_bytes_written >= 0),
  storage_bytes_retained          BIGINT NULL CHECK (storage_bytes_retained IS NULL OR storage_bytes_retained >= 0),
  object_count                    INTEGER NULL CHECK (object_count IS NULL OR object_count >= 0),
  provider_quota_usage            JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(provider_quota_usage) = 'array'),
  cost_basis                      TEXT NOT NULL CHECK (cost_basis IN ('actual_recorded_cost', 'free_tier_zero_direct', 'unknown')),
  currency                        TEXT NULL CHECK (currency IS NULL OR currency ~ '^[A-Z]{3}$'),
  recorded_cost_minor             BIGINT NULL CHECK (recorded_cost_minor IS NULL OR recorded_cost_minor >= 0),
  cost_per_completed_minute_minor NUMERIC(18, 4) NULL CHECK (cost_per_completed_minute_minor IS NULL OR cost_per_completed_minute_minor >= 0),
  environment_label               TEXT NOT NULL CHECK (length(environment_label) BETWEEN 2 AND 80),
  measurement_conditions          JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(measurement_conditions) = 'object'),
  recorded_at                     TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (owner_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_production_cost_telemetry_owner_director
  ON production_cost_telemetry (owner_id, director_id, recorded_at DESC);

CREATE INDEX IF NOT EXISTS idx_production_cost_telemetry_run
  ON production_cost_telemetry (owner_id, production_run_id);

CREATE OR REPLACE FUNCTION production_cost_telemetry_append_only()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'APPEND_ONLY_VIOLATION';
END;
$$;

DROP TRIGGER IF EXISTS trg_production_cost_telemetry_append_only ON production_cost_telemetry;
CREATE TRIGGER trg_production_cost_telemetry_append_only
  BEFORE UPDATE OR DELETE ON production_cost_telemetry
  FOR EACH ROW EXECUTE FUNCTION production_cost_telemetry_append_only();

ALTER TABLE production_cost_telemetry ENABLE ROW LEVEL SECURITY;
ALTER TABLE production_cost_telemetry FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS production_cost_telemetry_self_policy ON production_cost_telemetry;
CREATE POLICY production_cost_telemetry_self_policy
  ON production_cost_telemetry
  USING (current_user NOT LIKE 'st_dir_%' OR forge_director_role_for_agent(director_id) = current_user)
  WITH CHECK (current_user NOT LIKE 'st_dir_%' OR forge_director_role_for_agent(director_id) = current_user);

COMMIT;
