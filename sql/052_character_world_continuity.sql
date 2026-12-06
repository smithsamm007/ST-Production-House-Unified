BEGIN;
-- 052 — Character Identity Reference Sets & Persistent World/Story Continuity
-- (Blueprint §19.3, §19.8 M3, Gaps G6 & G7).
--
-- Additive only: sql/001..051 are untouched (AGENTS.md R1). PostgreSQL 15+ compatible.
--
-- Design notes:
--   * Scoped per owner_id and director_id with FORCE ROW LEVEL SECURITY.
--   * World bibles and character reference bindings are content-hashed and
--     versioned (append-only lineage); history is never silently rewritten.
--   * Scene continuity bindings link verified visual requests to exact world
--     rules and verified character reference artifact SHA-256 digests for M3.

CREATE TABLE IF NOT EXISTS director_world_continuity (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id            TEXT NOT NULL CHECK (length(owner_id) BETWEEN 1 AND 80),
  director_id         TEXT NOT NULL CHECK (length(director_id) BETWEEN 1 AND 80),
  world_key           TEXT NOT NULL CHECK (length(world_key) BETWEEN 3 AND 64),
  universe_name       TEXT NOT NULL CHECK (length(universe_name) BETWEEN 2 AND 120),
  setting_summary     TEXT NOT NULL CHECK (length(setting_summary) BETWEEN 4 AND 1200),
  canonical_rules     JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(canonical_rules) = 'array'),
  timeline_epoch      TEXT NULL CHECK (timeline_epoch IS NULL OR length(timeline_epoch) <= 120),
  version             INTEGER NOT NULL CHECK (version >= 1),
  previous_version_id UUID NULL REFERENCES director_world_continuity(id) ON DELETE RESTRICT,
  content_sha256      TEXT NOT NULL CHECK (content_sha256 ~ '^[0-9a-f]{64}$'),
  created_at          TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (owner_id, director_id, world_key, version)
);

CREATE INDEX IF NOT EXISTS idx_director_world_continuity_lookup
  ON director_world_continuity (owner_id, director_id, world_key, version DESC);

CREATE TABLE IF NOT EXISTS director_character_references (
  id                         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id                   TEXT NOT NULL CHECK (length(owner_id) BETWEEN 1 AND 80),
  director_id                TEXT NOT NULL CHECK (length(director_id) BETWEEN 1 AND 80),
  character_key              TEXT NOT NULL CHECK (length(character_key) BETWEEN 3 AND 64),
  display_name               TEXT NOT NULL CHECK (length(display_name) BETWEEN 1 AND 80),
  character_record_id        TEXT NOT NULL CHECK (character_record_id ~ '^[0-9a-f]{64}$'),
  character_version          INTEGER NOT NULL CHECK (character_version >= 1),
  reference_type             TEXT NOT NULL CHECK (
    reference_type IN ('turnaround_sheet', 'key_pose', 'expression_sheet', 'outfit_reference')
  ),
  reference_artifact_sha256  TEXT NOT NULL CHECK (reference_artifact_sha256 ~ '^[0-9a-f]{64}$'),
  reference_verification     TEXT NOT NULL CHECK (reference_verification IN ('VERIFIED', 'UNVERIFIED')),
  appearance_anchor          TEXT NOT NULL CHECK (length(appearance_anchor) BETWEEN 4 AND 600),
  wardrobe_anchor            TEXT NULL CHECK (wardrobe_anchor IS NULL OR length(wardrobe_anchor) <= 300),
  palette_tokens             JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(palette_tokens) = 'array'),
  continuity_sha256          TEXT NOT NULL CHECK (continuity_sha256 ~ '^[0-9a-f]{64}$'),
  created_at                 TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (owner_id, director_id, character_key, character_version, reference_type)
);

CREATE INDEX IF NOT EXISTS idx_director_character_refs_lookup
  ON director_character_references (owner_id, director_id, character_key, character_version DESC);

CREATE TABLE IF NOT EXISTS scene_continuity_bindings (
  id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id                TEXT NOT NULL CHECK (length(owner_id) BETWEEN 1 AND 80),
  director_id             TEXT NOT NULL CHECK (length(director_id) BETWEEN 1 AND 80),
  production_run_id       TEXT NOT NULL CHECK (length(production_run_id) BETWEEN 2 AND 120),
  scene_id                TEXT NOT NULL CHECK (length(scene_id) BETWEEN 2 AND 80),
  scene_plan_ref          TEXT NOT NULL CHECK (length(scene_plan_ref) BETWEEN 3 AND 80),
  visual_request_id       TEXT NULL CHECK (visual_request_id IS NULL OR visual_request_id ~ '^[0-9a-f]{64}$'),
  world_continuity_id     UUID NOT NULL REFERENCES director_world_continuity(id) ON DELETE RESTRICT,
  character_ref_ids       JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(character_ref_ids) = 'array'),
  anchor_manifest         JSONB NOT NULL CHECK (jsonb_typeof(anchor_manifest) = 'object'),
  binding_sha256          TEXT NOT NULL CHECK (binding_sha256 ~ '^[0-9a-f]{64}$'),
  consistency_verdict     TEXT NOT NULL CHECK (
    consistency_verdict IN ('VERIFIED', 'DRIFT_DETECTED', 'UNVERIFIED')
  ),
  drift_notes             TEXT NULL CHECK (drift_notes IS NULL OR length(drift_notes) <= 500),
  created_at              TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (owner_id, director_id, production_run_id, scene_id)
);

CREATE INDEX IF NOT EXISTS idx_scene_continuity_bindings_run
  ON scene_continuity_bindings (owner_id, director_id, production_run_id);

ALTER TABLE director_world_continuity ENABLE ROW LEVEL SECURITY;
ALTER TABLE director_world_continuity FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS director_world_continuity_self_policy ON director_world_continuity;
CREATE POLICY director_world_continuity_self_policy
  ON director_world_continuity
  USING (current_user NOT LIKE 'st_dir_%' OR forge_director_role_for_agent(director_id) = current_user)
  WITH CHECK (current_user NOT LIKE 'st_dir_%' OR forge_director_role_for_agent(director_id) = current_user);

ALTER TABLE director_character_references ENABLE ROW LEVEL SECURITY;
ALTER TABLE director_character_references FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS director_character_references_self_policy ON director_character_references;
CREATE POLICY director_character_references_self_policy
  ON director_character_references
  USING (current_user NOT LIKE 'st_dir_%' OR forge_director_role_for_agent(director_id) = current_user)
  WITH CHECK (current_user NOT LIKE 'st_dir_%' OR forge_director_role_for_agent(director_id) = current_user);

ALTER TABLE scene_continuity_bindings ENABLE ROW LEVEL SECURITY;
ALTER TABLE scene_continuity_bindings FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS scene_continuity_bindings_self_policy ON scene_continuity_bindings;
CREATE POLICY scene_continuity_bindings_self_policy
  ON scene_continuity_bindings
  USING (current_user NOT LIKE 'st_dir_%' OR forge_director_role_for_agent(director_id) = current_user)
  WITH CHECK (current_user NOT LIKE 'st_dir_%' OR forge_director_role_for_agent(director_id) = current_user);

COMMIT;
