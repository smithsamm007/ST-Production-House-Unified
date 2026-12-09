BEGIN;
-- Rollback for deferred commercial_ledger migration.

DROP TRIGGER IF EXISTS trg_commercial_ledger_entries_append_only ON commercial_ledger_entries;
DROP FUNCTION IF EXISTS commercial_ledger_entries_append_only();
DROP TABLE IF EXISTS commercial_ledger_entries;
DROP TABLE IF EXISTS commercial_programs;

COMMIT;
