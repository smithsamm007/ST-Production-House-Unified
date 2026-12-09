BEGIN;
-- Rollback for deferred character_world_continuity migration.

DROP POLICY IF EXISTS scene_continuity_bindings_self_policy ON scene_continuity_bindings;
DROP INDEX IF EXISTS idx_scene_continuity_bindings_run;
DROP TABLE IF EXISTS scene_continuity_bindings;

DROP POLICY IF EXISTS director_character_references_self_policy ON director_character_references;
DROP INDEX IF EXISTS idx_director_character_refs_lookup;
DROP TABLE IF EXISTS director_character_references;

DROP POLICY IF EXISTS director_world_continuity_self_policy ON director_world_continuity;
DROP INDEX IF EXISTS idx_director_world_continuity_lookup;
DROP TABLE IF EXISTS director_world_continuity;

COMMIT;
