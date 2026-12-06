BEGIN;
-- 053 — G10 Bandwidth Telemetry Completion & G12 Cloud Watchdog Heartbeats
-- (Blueprint §19.3 Measurement Duty bandwidth, §19.7 Plane 7 Monitoring/Recovery).
--
-- Additive only: sql/001..052 are untouched (AGENTS.md R1). PostgreSQL 15+ compatible.

ALTER TABLE production_cost_telemetry
  ADD COLUMN IF NOT EXISTS bandwidth_bytes BIGINT NULL
  CHECK (bandwidth_bytes IS NULL OR bandwidth_bytes >= 0);

CREATE TABLE IF NOT EXISTS cloud_watchdog_heartbeats (
  id                         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  instance_id                TEXT NOT NULL CHECK (length(instance_id) BETWEEN 1 AND 120),
  environment_label          TEXT NOT NULL CHECK (length(environment_label) BETWEEN 1 AND 80),
  control_plane_ready        BOOLEAN NULL,
  database_healthy           BOOLEAN NOT NULL,
  object_storage_status      TEXT NOT NULL CHECK (object_storage_status IN ('healthy', 'unconfigured', 'degraded')),
  reclaimed_job_leases       INTEGER NOT NULL DEFAULT 0 CHECK (reclaimed_job_leases >= 0),
  recovered_director_tasks   INTEGER NOT NULL DEFAULT 0 CHECK (recovered_director_tasks >= 0),
  stalled_jobs_detected      INTEGER NOT NULL DEFAULT 0 CHECK (stalled_jobs_detected >= 0),
  dead_letter_jobs_detected  INTEGER NOT NULL DEFAULT 0 CHECK (dead_letter_jobs_detected >= 0),
  findings                   JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(findings) = 'array'),
  checked_at                 TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX IF NOT EXISTS idx_cloud_watchdog_heartbeats_checked_at
  ON cloud_watchdog_heartbeats (checked_at DESC);

CREATE INDEX IF NOT EXISTS idx_cloud_watchdog_heartbeats_instance
  ON cloud_watchdog_heartbeats (instance_id, checked_at DESC);

COMMIT;
