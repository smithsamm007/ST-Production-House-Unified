-- 050: least-privilege application role (audit H8).
-- App planes (control-plane/scheduler/worker/watchdog) must connect as
-- stph_app, NOT the superuser/owner used by migrations. Superusers bypass
-- row-level security even with FORCE ROW LEVEL SECURITY (sql/038-040), so
-- the role split is what makes those policies effective.
-- The role is created without a password: it cannot log in until the
-- operator sets one out-of-band (never commit a password):
--   ALTER ROLE stph_app WITH LOGIN PASSWORD '<from password manager>';
-- and puts the same value in STPH_APP_DB_PASSWORD / STPH_APP_DATABASE_URL.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'stph_app') THEN
    CREATE ROLE stph_app NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
  END IF;
END $$;

ALTER ROLE stph_app NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;

GRANT USAGE ON SCHEMA public TO stph_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO stph_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO stph_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO stph_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO stph_app;
-- No DDL, no ownership: schema changes stay with the migrate/admin role.
REVOKE CREATE ON SCHEMA public FROM stph_app;
