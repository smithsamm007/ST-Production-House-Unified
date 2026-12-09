BEGIN;
-- Rollback for 049_distribution_profiles_and_shared_quotas.sql

DROP POLICY IF EXISTS localization_packages_self_policy ON localization_packages;
DROP INDEX IF EXISTS idx_localization_packages_lookup;
DROP TABLE IF EXISTS localization_packages;

DROP POLICY IF EXISTS shared_platform_quota_reservations_self_policy ON shared_platform_quota_reservations;
DROP INDEX IF EXISTS idx_shared_quota_res_owner_pool_dir;
DROP TABLE IF EXISTS shared_platform_quota_reservations;

DROP TABLE IF EXISTS shared_platform_quota_pools;

DROP POLICY IF EXISTS platform_compliance_audits_self_policy ON platform_compliance_audits;
DROP TABLE IF EXISTS platform_compliance_audits;

DROP POLICY IF EXISTS platform_capability_matrix_self_policy ON platform_capability_matrix;
DROP INDEX IF EXISTS idx_platform_capability_matrix_lookup;
DROP TABLE IF EXISTS platform_capability_matrix;

DROP POLICY IF EXISTS director_distribution_audit_self_policy ON director_distribution_audit;
DROP TRIGGER IF EXISTS trg_director_distribution_audit_append_only ON director_distribution_audit;
DROP FUNCTION IF EXISTS director_distribution_audit_append_only();
DROP INDEX IF EXISTS idx_director_distribution_audit_lookup;
DROP TABLE IF EXISTS director_distribution_audit;

DROP POLICY IF EXISTS director_distribution_profiles_self_policy ON director_distribution_profiles;
DROP INDEX IF EXISTS idx_director_distribution_profiles_owner;
DROP TABLE IF EXISTS director_distribution_profiles;

COMMIT;
