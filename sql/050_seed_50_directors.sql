-- 050_seed_50_directors.sql
--
-- Additive, idempotent seed completing the 50-Director catalog (`MAX_AGENTS = 50`).
-- Existing migrations seed 27 unique Directors:
--   - sql/002: agent-01 .. agent-20 (20)
--   - sql/018: agent-21 NEWTON (1)
--   - sql/034: agent-director-cosmos, aadi, chronos, ai-news, tech-master, butterfly (6)
--
-- This migration adds the remaining 23 unique Directors (agent-22 .. agent-44)
-- with 23 completely distinct names and namespaces (50 total across the catalog)
-- and no assigned niches (left open for Owner assignment).
--
-- Seeding uses literal VALUES with ON CONFLICT DO NOTHING so both PostgreSQL 15
-- and DemoStorageAdapter execute the exact same registry rows idempotently.

BEGIN;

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

-- Provision unconfigured primary email & social connection slots in PostgreSQL
-- (mirrors sql/003 & sql/018; Rule 16/17: no external identities or secrets).
DO $$
DECLARE
  v_agent_id text;
BEGIN
  FOR v_agent_id IN
    SELECT id FROM agents WHERE id ~ '^agent-(2[2-9]|3[0-9]|4[0-4])$' ORDER BY id
  LOOP
    INSERT INTO agent_email_connections (agent_id, connection_status, is_primary)
    SELECT v_agent_id, 'unconfigured', true
    WHERE NOT EXISTS (
      SELECT 1 FROM agent_email_connections WHERE agent_id = v_agent_id
    );

    INSERT INTO agent_social_accounts (agent_id, platform, connection_status, is_primary)
    SELECT v_agent_id, p.platform, 'unconfigured', true
    FROM (VALUES ('youtube'), ('instagram'), ('facebook'), ('snapchat')) AS p(platform)
    WHERE NOT EXISTS (
      SELECT 1 FROM agent_social_accounts
      WHERE agent_id = v_agent_id AND platform = p.platform
    );
  END LOOP;
END $$;

COMMIT;
