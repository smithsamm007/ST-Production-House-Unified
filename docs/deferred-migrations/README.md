# Deferred SQL Migrations

The migrations in this directory are **intentionally unnumbered and deferred** from the active `sql/` migration sequence (`001`–`049`) so the active chain remains the minimum set needed for the first JARVIS episode, 50 Directors x 6 canonical destinations, and the updated 5-hour Owner/HERMES approval workflow (`ESCALATED_PAUSED`).

None of these schemas are lost; when their subsystems move beyond in-memory/mock stores to live PostgreSQL storage, they can be assigned sequential numbers after `049` (Owner sets exact numbering):

- `ecc_engineering_queue.sql` / `ecc_engineering_queue_rollback.sql` (originally `sql/048_ecc_engineering_queue.sql`)
- `commercial_ledger.sql` / `commercial_ledger_rollback.sql` (originally `sql/049_commercial_ledger.sql`)
- `production_cost_telemetry.sql` / `production_cost_telemetry_rollback.sql` (originally `sql/051_production_cost_telemetry.sql`)
- `character_world_continuity.sql` / `character_world_continuity_rollback.sql` (originally `sql/052_character_world_continuity.sql`)
- `telemetry_bandwidth_and_cloud_watchdog.sql` / `telemetry_bandwidth_and_cloud_watchdog_rollback.sql` (originally `sql/053_telemetry_bandwidth_and_cloud_watchdog.sql`)
