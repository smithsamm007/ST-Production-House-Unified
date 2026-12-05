BEGIN;
-- Rollback for 049 — Per-Director Commercial Operations & 9-Class Financial Ledger.

DROP TRIGGER IF EXISTS trg_commercial_ledger_entries_append_only ON commercial_ledger_entries;
DROP FUNCTION IF EXISTS commercial_ledger_entries_append_only();
DROP TABLE IF EXISTS commercial_ledger_entries;
DROP TABLE IF EXISTS commercial_programs;

COMMIT;
