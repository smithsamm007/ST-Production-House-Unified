BEGIN;
-- Rollback for 048_six_destinations_and_director_brain.sql

DROP POLICY IF EXISTS director_brain_profiles_self_policy ON director_brain_profiles;
DROP INDEX IF EXISTS idx_director_brain_profiles_owner;
DROP TABLE IF EXISTS director_brain_profiles;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'forge_publishing_decisions') THEN
    ALTER TABLE forge_publishing_decisions DROP CONSTRAINT IF EXISTS forge_publishing_decisions_decision_check;
    ALTER TABLE forge_publishing_decisions
      ADD CONSTRAINT forge_publishing_decisions_decision_check
      CHECK (decision IN ('APPROVE', 'REJECT', 'CHANGES_REQUESTED'));
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'forge_publishing_approvals') THEN
    ALTER TABLE forge_publishing_approvals DROP CONSTRAINT IF EXISTS forge_publishing_approvals_hermes_decision_check;
    ALTER TABLE forge_publishing_approvals
      ADD CONSTRAINT forge_publishing_approvals_hermes_decision_check
      CHECK (hermes_decision IN ('APPROVE', 'REJECT'));

    ALTER TABLE forge_publishing_approvals DROP CONSTRAINT IF EXISTS forge_publishing_approvals_status_check;
    ALTER TABLE forge_publishing_approvals
      ADD CONSTRAINT forge_publishing_approvals_status_check
      CHECK (status IN (
        'PENDING_NOTIFICATION',
        'AWAITING_OWNER',
        'OWNER_APPROVED',
        'OWNER_REJECTED',
        'CHANGES_REQUESTED',
        'HERMES_APPROVED',
        'HERMES_REJECTED',
        'SUPERSEDED',
        'WITHDRAWN'
      ));

    ALTER TABLE forge_publishing_approvals DROP CONSTRAINT IF EXISTS forge_publishing_approvals_destinations_check;
    ALTER TABLE forge_publishing_approvals
      ADD CONSTRAINT forge_publishing_approvals_destinations_check
      CHECK (array_length(destinations, 1) BETWEEN 1 AND 5);
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'owner_analytics_records') THEN
    ALTER TABLE owner_analytics_records DROP CONSTRAINT IF EXISTS owner_analytics_records_platform_check;
    ALTER TABLE owner_analytics_records
      ADD CONSTRAINT owner_analytics_records_platform_check
      CHECK (platform IN ('youtube', 'instagram', 'facebook', 'snapchat', 'bilibili'));
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'publish_destinations') THEN
    ALTER TABLE publish_destinations DROP CONSTRAINT IF EXISTS publish_destinations_platform_check;
    ALTER TABLE publish_destinations
      ADD CONSTRAINT publish_destinations_platform_check
      CHECK (platform IN ('youtube', 'instagram', 'facebook', 'snapchat', 'bilibili'));
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'agent_social_accounts') THEN
    DELETE FROM agent_social_accounts WHERE platform IN ('bilibili', 'youtube_shorts');
    ALTER TABLE agent_social_accounts DROP CONSTRAINT IF EXISTS valid_social_platform;
    ALTER TABLE agent_social_accounts
      ADD CONSTRAINT valid_social_platform
      CHECK (platform IN ('youtube', 'instagram', 'facebook', 'snapchat'));
  END IF;
END $$;

-- Removes only Directors seeded by 048 (agent-22 .. agent-44); cascades unconfigured slots.
DELETE FROM agents
WHERE id ~ '^agent-(2[2-9]|3[0-9]|4[0-4])$';

COMMIT;
