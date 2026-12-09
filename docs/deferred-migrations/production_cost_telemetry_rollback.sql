BEGIN;
-- Rollback for deferred production_cost_telemetry migration.

DROP POLICY IF EXISTS production_cost_telemetry_self_policy ON production_cost_telemetry;
DROP TRIGGER IF EXISTS trg_production_cost_telemetry_append_only ON production_cost_telemetry;
DROP FUNCTION IF EXISTS production_cost_telemetry_append_only();
DROP INDEX IF EXISTS idx_production_cost_telemetry_run;
DROP INDEX IF EXISTS idx_production_cost_telemetry_owner_director;
DROP TABLE IF EXISTS production_cost_telemetry;

COMMIT;
