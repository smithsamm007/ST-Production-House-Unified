BEGIN;
DROP TRIGGER IF EXISTS trg_ecc_engineering_request_events_append_only ON ecc_engineering_request_events;
DROP FUNCTION IF EXISTS ecc_engineering_request_events_append_only();
DROP TABLE IF EXISTS ecc_engineering_request_events;
DROP TABLE IF EXISTS ecc_engineering_requests;
COMMIT;
