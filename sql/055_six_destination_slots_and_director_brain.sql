BEGIN;
-- 055 — Six Publishing Destination Slots (300 Fleet Capacity), Director Brain
-- Template Profiles & 7 Shared Worker Modes
-- (Blueprint §6.1, §10.4, §19.6–19.9; Rules 15, 16, 17, R1).
--
-- Canonical 6 publishing destination slots per Director (50 × 6 = 300):
--   1. instagram       (Reels)
--   2. facebook        (Reels & Video)
--   3. bilibili        (Videos & Shorts)
--   4. youtube         (Main Videos)
--   5. youtube_shorts  (Short-form Videos — may share Director's youtube OAuth)
--   6. snapchat        (Spotlight & Shorts)
--
-- Additive only: sql/001..054 remain untouched. PostgreSQL 15+ compatible.

CREATE TABLE IF NOT EXISTS director_brain_profiles (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id              TEXT NOT NULL CHECK (length(owner_id) BETWEEN 1 AND 80),
  director_id           TEXT NOT NULL CHECK (length(director_id) BETWEEN 1 AND 80),
  template_version      TEXT NOT NULL DEFAULT 'ecc-brain-v1' CHECK (length(template_version) BETWEEN 2 AND 64),
  pilot_tier            TEXT NOT NULL DEFAULT 'template_provisioned' CHECK (
    pilot_tier IN ('reference_pilot', 'template_provisioned')
  ),
  execution_model       TEXT NOT NULL DEFAULT 'shared_worker_modes' CHECK (
    execution_model = 'shared_worker_modes'
  ),
  charter               JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(charter) = 'object'),
  memory_profile        JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(memory_profile) = 'object'),
  voice_and_style_rules JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(voice_and_style_rules) = 'object'),
  commercial_profile    JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(commercial_profile) = 'object'),
  specialist_modes      JSONB NOT NULL DEFAULT '["strategist","scriptwriter","producer","quality_checker","publisher","community_manager","analyst"]'::jsonb CHECK (
    jsonb_typeof(specialist_modes) = 'array'
  ),
  created_at            TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (owner_id, director_id)
);

CREATE INDEX IF NOT EXISTS idx_director_brain_profiles_owner
  ON director_brain_profiles (owner_id, director_id);

-- Director RLS policy (mirrors sql/052 and sql/054).
ALTER TABLE director_brain_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE director_brain_profiles FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS director_brain_profiles_self_policy ON director_brain_profiles;
CREATE POLICY director_brain_profiles_self_policy
  ON director_brain_profiles
  USING (current_user NOT LIKE 'st_dir_%' OR forge_director_role_for_agent(director_id) = current_user)
  WITH CHECK (current_user NOT LIKE 'st_dir_%' OR forge_director_role_for_agent(director_id) = current_user);

-- Expand platform CHECK constraints across existing tables to all 6 canonical destinations
-- while keeping legacy sql/001..054 untouched.
DO $$
DECLARE
  r RECORD;
  v_table TEXT;
  v_tables TEXT[] := ARRAY[
    'director_distribution_profiles',
    'director_distribution_audit',
    'platform_capability_matrix',
    'platform_compliance_audits',
    'shared_platform_quota_pools',
    'shared_platform_quota_reservations'
  ];
BEGIN
  -- 1. agent_social_accounts
  IF EXISTS (
    SELECT 1 FROM information_schema.tables WHERE table_name = 'agent_social_accounts'
  ) THEN
    ALTER TABLE agent_social_accounts DROP CONSTRAINT IF EXISTS valid_social_platform;
    ALTER TABLE agent_social_accounts
      ADD CONSTRAINT valid_social_platform
      CHECK (platform IN ('youtube', 'youtube_shorts', 'instagram', 'facebook', 'snapchat', 'bilibili'));
  END IF;

  -- 2. publish_destinations
  IF EXISTS (
    SELECT 1 FROM information_schema.tables WHERE table_name = 'publish_destinations'
  ) THEN
    ALTER TABLE publish_destinations DROP CONSTRAINT IF EXISTS publish_destinations_platform_check;
    ALTER TABLE publish_destinations
      ADD CONSTRAINT publish_destinations_platform_check
      CHECK (platform IN ('youtube', 'youtube_shorts', 'instagram', 'facebook', 'snapchat', 'bilibili'));
  END IF;

  -- 3. owner_analytics_records
  IF EXISTS (
    SELECT 1 FROM information_schema.tables WHERE table_name = 'owner_analytics_records'
  ) THEN
    ALTER TABLE owner_analytics_records DROP CONSTRAINT IF EXISTS owner_analytics_records_platform_check;
    ALTER TABLE owner_analytics_records
      ADD CONSTRAINT owner_analytics_records_platform_check
      CHECK (platform IN ('youtube', 'youtube_shorts', 'instagram', 'facebook', 'snapchat', 'bilibili'));
  END IF;

  -- 4. forge_publishing_approvals (up to all 6 destinations)
  IF EXISTS (
    SELECT 1 FROM information_schema.tables WHERE table_name = 'forge_publishing_approvals'
  ) THEN
    ALTER TABLE forge_publishing_approvals DROP CONSTRAINT IF EXISTS forge_publishing_approvals_destinations_check;
    ALTER TABLE forge_publishing_approvals
      ADD CONSTRAINT forge_publishing_approvals_destinations_check
      CHECK (array_length(destinations, 1) BETWEEN 1 AND 6);
  END IF;

  -- 5. sql/054 distribution & quota tables: drop inline/named platform CHECKs cleanly
  FOREACH v_table IN ARRAY v_tables LOOP
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = v_table) THEN
      FOR r IN
        SELECT c.conname
        FROM pg_constraint c
        JOIN pg_class t ON t.oid = c.conrelid
        WHERE t.relname = v_table
          AND c.contype = 'c'
          AND pg_get_constraintdef(c.oid) ~* '\yplatform\y'
      LOOP
        EXECUTE format('ALTER TABLE %I DROP CONSTRAINT IF EXISTS %I', v_table, r.conname);
      END LOOP;

      EXECUTE format(
        'ALTER TABLE %I ADD CONSTRAINT %I CHECK (platform IN (''youtube'', ''youtube_shorts'', ''instagram'', ''facebook'', ''snapchat'', ''bilibili''))',
        v_table,
        v_table || '_platform_check'
      );
    END IF;
  END LOOP;

  -- Also expand director_distribution_profiles.destination to include youtube_shorts
  IF EXISTS (
    SELECT 1 FROM information_schema.tables WHERE table_name = 'director_distribution_profiles'
  ) THEN
    FOR r IN
      SELECT c.conname
      FROM pg_constraint c
      JOIN pg_class t ON t.oid = c.conrelid
      WHERE t.relname = 'director_distribution_profiles'
        AND c.contype = 'c'
        AND pg_get_constraintdef(c.oid) ~* '\ydestination\y'
    LOOP
      EXECUTE format('ALTER TABLE director_distribution_profiles DROP CONSTRAINT IF EXISTS %I', r.conname);
    END LOOP;

    ALTER TABLE director_distribution_profiles
      ADD CONSTRAINT director_distribution_profiles_destination_check
      CHECK (destination IN ('youtube', 'youtube_shorts', 'shorts', 'instagram', 'facebook', 'snapchat', 'bilibili'));
  END IF;
END $$;

-- Backfill unconfigured primary social destination slots (including bilibili & youtube_shorts)
-- across ALL registered Directors (Rule 16/17: strictly unconfigured, NULL credentials/identities).
DO $$
DECLARE
  v_agent_id TEXT;
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'agent_email_connections') THEN
    FOR v_agent_id IN SELECT id FROM agents ORDER BY id LOOP
      INSERT INTO agent_email_connections (agent_id, connection_status, is_primary)
      SELECT v_agent_id, 'unconfigured', true
      WHERE NOT EXISTS (
        SELECT 1 FROM agent_email_connections WHERE agent_id = v_agent_id AND is_primary = true
      );
    END LOOP;
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'agent_social_accounts') THEN
    FOR v_agent_id IN SELECT id FROM agents ORDER BY id LOOP
      INSERT INTO agent_social_accounts (agent_id, platform, connection_status, is_primary)
      SELECT v_agent_id, p.platform, 'unconfigured', true
      FROM (
        VALUES
          ('instagram'),
          ('facebook'),
          ('bilibili'),
          ('youtube'),
          ('youtube_shorts'),
          ('snapchat')
      ) AS p(platform)
      WHERE NOT EXISTS (
        SELECT 1 FROM agent_social_accounts
        WHERE agent_id = v_agent_id AND platform = p.platform AND is_primary = true
      );
    END LOOP;
  END IF;
END $$;

COMMIT;
