BEGIN;
-- Rollback for deferred telemetry_bandwidth_and_cloud_watchdog migration.

DROP INDEX IF EXISTS idx_cloud_watchdog_heartbeats_instance;
DROP INDEX IF EXISTS idx_cloud_watchdog_heartbeats_checked_at;
DROP TABLE IF EXISTS cloud_watchdog_heartbeats;

ALTER TABLE production_cost_telemetry
  DROP COLUMN IF EXISTS bandwidth_bytes;

COMMIT;
