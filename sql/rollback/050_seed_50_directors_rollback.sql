BEGIN;
-- Rollback for 050_seed_50_directors.sql
-- Removes only unreferenced Directors seeded by migration 050 (agent-22 .. agent-44).
-- agent_email_connections and agent_social_accounts cascade on delete.

DELETE FROM agents
WHERE id ~ '^agent-(2[2-9]|3[0-9]|4[0-4])$';

COMMIT;
