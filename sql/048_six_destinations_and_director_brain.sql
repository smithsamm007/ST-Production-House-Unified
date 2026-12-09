BEGIN;
-- 048 — Consolidated 50 Directors, 6 Canonical Destinations, Director Brain Profiles,
-- and Non-Terminal ESCALATED_PAUSED Approval State
-- (Rules 15, 16, 17, R1; Blueprint §6.1, §10.4, §19.6–19.9).
--
-- Canonical 6 publishing destination slots per Director (50 × 6 = 300 capacity):
--   1. instagram       (Reels)
--   2. facebook        (Reels & Video)
--   3. bilibili        (Videos & Shorts)
--   4. youtube         (Main Videos)
--   5. youtube_shorts  (Short-form Videos — may share Director's youtube OAuth)
--   6. snapchat        (Spotlight & Shorts)
--
-- Consolidated from former 050 + 055: seeds all 50 Directors and 6 destination
-- slots once without intermediate overwritten seeds or redundant constraint churn.
-- Additive only over sql/001..047. PostgreSQL 15+ compatible.

-- 1. Seed remaining 23 canonical Directors (agent-22 .. agent-44) once so all 50 exist.
INSERT INTO agents (id, name, namespace) VALUES
  ('agent-22', 'ORION',   'st.agent.orion'),
  ('agent-23', 'VEGA',    'st.agent.vega'),
  ('agent-24', 'LYRA',    'st.agent.lyra'),
  ('agent-25', 'KAVYA',   'st.agent.kavya'),
  ('agent-26', 'SURYA',   'st.agent.surya'),
  ('agent-27', 'RUDRA',   'st.agent.rudra'),
  ('agent-28', 'INDRA',   'st.agent.indra'),
  ('agent-29', 'AGNI',    'st.agent.agni'),
  ('agent-30', 'VAYU',    'st.agent.vayu'),
  ('agent-31', 'SOMA',    'st.agent.soma'),
  ('agent-32', 'DRISHTI', 'st.agent.drishti'),
  ('agent-33', 'NAINA',   'st.agent.naina'),
  ('agent-34', 'MEERA',   'st.agent.meera'),
  ('agent-35', 'RHEA',    'st.agent.rhea'),
  ('agent-36', 'ARYA',    'st.agent.arya'),
  ('agent-37', 'KSHITIJ', 'st.agent.kshitij'),
  ('agent-38', 'TEJAS',   'st.agent.tejas'),
  ('agent-39', 'CYRUS',   'st.agent.cyrus'),
  ('agent-40', 'ZENITH',  'st.agent.zenith'),
  ('agent-41', 'SOLARIS', 'st.agent.solaris'),
  ('agent-42', 'AETHER',  'st.agent.aether'),
  ('agent-43', 'PRISM',   'st.agent.prism'),
  ('agent-44', 'ALTAIR',  'st.agent.altair')
ON CONFLICT DO NOTHING;

-- 2. Director Brain Profiles (5 Pillars + 7 Shared Worker Modes)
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

ALTER TABLE director_brain_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE director_brain_profiles FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS director_brain_profiles_self_policy ON director_brain_profiles;
CREATE POLICY director_brain_profiles_self_policy
  ON director_brain_profiles
  USING (current_user NOT LIKE 'st_dir_%' OR forge_director_role_for_agent(director_id) = current_user)
  WITH CHECK (current_user NOT LIKE 'st_dir_%' OR forge_director_role_for_agent(director_id) = current_user);

-- 3. Widen pre-048 tables to the 6 canonical destinations + non-terminal ESCALATED_PAUSED approval state
DO $$
DECLARE
  r RECORD;
BEGIN
  -- 3a. agent_social_accounts (canonical 6 destinations, no legacy 'shorts')
  IF EXISTS (
    SELECT 1 FROM information_schema.tables WHERE table_name = 'agent_social_accounts'
  ) THEN
    ALTER TABLE agent_social_accounts DROP CONSTRAINT IF EXISTS valid_social_platform;
    ALTER TABLE agent_social_accounts
      ADD CONSTRAINT valid_social_platform
      CHECK (platform IN ('instagram', 'facebook', 'bilibili', 'youtube', 'youtube_shorts', 'snapchat'));
  END IF;

  -- 3b. publish_destinations
  IF EXISTS (
    SELECT 1 FROM information_schema.tables WHERE table_name = 'publish_destinations'
  ) THEN
    ALTER TABLE publish_destinations DROP CONSTRAINT IF EXISTS publish_destinations_platform_check;
    ALTER TABLE publish_destinations
      ADD CONSTRAINT publish_destinations_platform_check
      CHECK (platform IN ('instagram', 'facebook', 'bilibili', 'youtube', 'youtube_shorts', 'snapchat'));
  END IF;

  -- 3c. owner_analytics_records
  IF EXISTS (
    SELECT 1 FROM information_schema.tables WHERE table_name = 'owner_analytics_records'
  ) THEN
    ALTER TABLE owner_analytics_records DROP CONSTRAINT IF EXISTS owner_analytics_records_platform_check;
    ALTER TABLE owner_analytics_records
      ADD CONSTRAINT owner_analytics_records_platform_check
      CHECK (platform IN ('instagram', 'facebook', 'bilibili', 'youtube', 'youtube_shorts', 'snapchat'));
  END IF;

  -- 3d. forge_publishing_approvals (up to 6 destinations + ESCALATED_PAUSED / ESCALATE_PAUSE)
  IF EXISTS (
    SELECT 1 FROM information_schema.tables WHERE table_name = 'forge_publishing_approvals'
  ) THEN
    ALTER TABLE forge_publishing_approvals DROP CONSTRAINT IF EXISTS forge_publishing_approvals_destinations_check;
    ALTER TABLE forge_publishing_approvals
      ADD CONSTRAINT forge_publishing_approvals_destinations_check
      CHECK (array_length(destinations, 1) BETWEEN 1 AND 6);

    FOR r IN
      SELECT c.conname
      FROM pg_constraint c
      JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
      WHERE c.conrelid = 'forge_publishing_approvals'::regclass
        AND c.contype = 'c'
        AND array_length(c.conkey, 1) = 1
        AND a.attname = 'status'
    LOOP
      EXECUTE format('ALTER TABLE forge_publishing_approvals DROP CONSTRAINT IF EXISTS %I', r.conname);
    END LOOP;

    ALTER TABLE forge_publishing_approvals
      ADD CONSTRAINT forge_publishing_approvals_status_check
      CHECK (status IN (
        'PENDING_NOTIFICATION',
        'AWAITING_OWNER',
        'ESCALATED_PAUSED',
        'OWNER_APPROVED',
        'OWNER_REJECTED',
        'CHANGES_REQUESTED',
        'HERMES_APPROVED',
        'HERMES_REJECTED',
        'SUPERSEDED',
        'WITHDRAWN'
      ));

    FOR r IN
      SELECT c.conname
      FROM pg_constraint c
      JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
      WHERE c.conrelid = 'forge_publishing_approvals'::regclass
        AND c.contype = 'c'
        AND array_length(c.conkey, 1) = 1
        AND a.attname = 'hermes_decision'
    LOOP
      EXECUTE format('ALTER TABLE forge_publishing_approvals DROP CONSTRAINT IF EXISTS %I', r.conname);
    END LOOP;

    ALTER TABLE forge_publishing_approvals
      ADD CONSTRAINT forge_publishing_approvals_hermes_decision_check
      CHECK (hermes_decision IN ('APPROVE', 'REJECT', 'ESCALATE_PAUSE'));
  END IF;

  -- 3e. forge_publishing_decisions (allow ESCALATE_PAUSE audit entries)
  IF EXISTS (
    SELECT 1 FROM information_schema.tables WHERE table_name = 'forge_publishing_decisions'
  ) THEN
    FOR r IN
      SELECT c.conname
      FROM pg_constraint c
      JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
      WHERE c.conrelid = 'forge_publishing_decisions'::regclass
        AND c.contype = 'c'
        AND array_length(c.conkey, 1) = 1
        AND a.attname = 'decision'
    LOOP
      EXECUTE format('ALTER TABLE forge_publishing_decisions DROP CONSTRAINT IF EXISTS %I', r.conname);
    END LOOP;

    ALTER TABLE forge_publishing_decisions
      ADD CONSTRAINT forge_publishing_decisions_decision_check
      CHECK (decision IN ('APPROVE', 'REJECT', 'CHANGES_REQUESTED', 'ESCALATE_PAUSE'));
  END IF;
END $$;

-- 4. Seed unconfigured email & 6 canonical social destination slots across all 50 Directors once
--    (Rule 16/17: strictly 'unconfigured', zero secrets or external identities).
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
