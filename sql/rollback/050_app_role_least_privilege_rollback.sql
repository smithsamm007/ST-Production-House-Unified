-- Rollback 050: remove least-privilege app role grants (role kept if in use).
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM stph_app;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM stph_app;
REVOKE USAGE ON SCHEMA public FROM stph_app;
ALTER ROLE stph_app NOLOGIN;
