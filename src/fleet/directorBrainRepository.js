/**
 * ST Production House — Durable Director Brain Repository (sql/055).
 *
 * Manages per-Director Brand Brain profiles (5 pillars) over the ECC reusable
 * template without fabricating live execution or duplicating 350 worker runtimes.
 * Uses single-table parameterized SQL queries compatible with BOTH PostgreSQL 15+
 * and DemoStorageAdapter.
 */

import {
  CANONICAL_50_DIRECTOR_IDS,
  CANONICAL_50_DIRECTORS,
  GOVERNANCE_ROLES,
  REFERENCE_PILOT_DIRECTOR_ID,
  SPECIALIST_WORKER_MODES,
  buildSixPlatformSlots,
  isCanonicalDirectorId,
  toSafeDirectorBrainDto,
  validateDirectorBrainInput,
} from "./directorBrainTemplate.js";
import {
  PUBLISHING_DESTINATIONS,
  summarizeFleetDestinationCapacity,
} from "../publishing/destinationCatalog.js";

function brainError(code, status = 400, detail = null) {
  const err = new Error(code);
  err.code = code;
  err.status = status;
  if (detail !== null) err.detail = detail;
  return err;
}

async function safeRows(db, sql, params = []) {
  try {
    const res = await db.query(sql, params);
    return Array.isArray(res?.rows) ? res.rows : [];
  } catch {
    return [];
  }
}

function normalizeSocialRows(rows) {
  return rows.map((row) => ({
    agentId: row.agent_id ?? row.agentId,
    platform: String(row.platform ?? row.provider_key ?? "").toLowerCase(),
    connectionStatus: String(
      row.connection_status ?? row.connectionStatus ?? row.status ?? "unconfigured"
    ).toLowerCase(),
    accountRef:
      row.public_account_name ??
      row.publicAccountName ??
      row.account_handle ??
      row.accountHandle ??
      row.account_ref ??
      row.accountRef ??
      null,
    verifiedAt: row.last_verified_at ?? row.lastVerifiedAt ?? row.verified_at ?? row.verifiedAt ?? null,
    isPrimary: row.is_primary !== undefined ? Boolean(row.is_primary) : true,
  }));
}

export class PostgresDirectorBrainRepository {
  constructor(db) {
    if (!db || typeof db.query !== "function") {
      throw new Error("DIRECTOR_BRAIN_DB_REQUIRED");
    }
    this.db = db;
    this.isDemo = Boolean(db.isDemoStorage);
  }

  getBrainTemplateSpec() {
    return Object.freeze({
      templateVersion: "ecc-brain-v1",
      ownership: GOVERNANCE_ROLES,
      scaleArchitecture: Object.freeze({
        maxDirectors: CANONICAL_50_DIRECTOR_IDS.length,
        destinationsPerDirector: PUBLISHING_DESTINATIONS.length,
        totalConfiguredDestinationCapacity:
          CANONICAL_50_DIRECTOR_IDS.length * PUBLISHING_DESTINATIONS.length,
        specialistModesPerDirector: SPECIALIST_WORKER_MODES.length,
        theoreticalRoleCombinations:
          CANONICAL_50_DIRECTOR_IDS.length * SPECIALIST_WORKER_MODES.length,
        liveRuntimeProcesses: 1,
        executionModel: "shared_worker_modes",
        referencePilotDirectorId: REFERENCE_PILOT_DIRECTOR_ID,
      }),
      canonicalDestinations: [...PUBLISHING_DESTINATIONS],
      specialistWorkerModes: SPECIALIST_WORKER_MODES,
      pillars: Object.freeze([
        "charter",
        "memory",
        "voiceAndStyleRules",
        "commercialProfile",
        "platformSlots",
      ]),
    });
  }

  async getDirectorBrain(ownerId, directorId) {
    if (!ownerId || typeof ownerId !== "string") {
      throw brainError("UNAUTHORIZED", 401);
    }
    if (!isCanonicalDirectorId(directorId)) {
      throw brainError("BRAIN_DIRECTOR_NOT_FOUND", 404);
    }
    const directorMeta = CANONICAL_50_DIRECTORS.find((d) => d.id === directorId);

    const [
      persistedRows,
      channelRows,
      socialRows,
      ytAccountRows,
      distProfileRows,
      worldRows,
      characterRows,
      commercialRows,
    ] = await Promise.all([
      safeRows(
        this.db,
        `SELECT * FROM director_brain_profiles WHERE owner_id = $1 AND director_id = $2 LIMIT 1`,
        [ownerId, directorId]
      ),
      safeRows(
        this.db,
        `SELECT id, slug, display_name, tagline, language, agent_id FROM channels WHERE owner_id = $1 AND agent_id = $2 LIMIT 1`,
        [ownerId, directorId]
      ),
      safeRows(
        this.db,
        `SELECT agent_id, platform, connection_status, public_account_name, last_verified_at, is_primary FROM agent_social_accounts WHERE agent_id = $1`,
        [directorId]
      ),
      safeRows(
        this.db,
        `SELECT agent_id, status, channel_handle, verified_at FROM youtube_director_accounts WHERE owner_id = $1 AND agent_id = $2 LIMIT 1`,
        [ownerId, directorId]
      ),
      safeRows(
        this.db,
        `SELECT * FROM director_distribution_profiles WHERE owner_id = $1 AND director_id = $2`,
        [ownerId, directorId]
      ),
      safeRows(
        this.db,
        `SELECT id, world_key, version FROM director_world_continuity WHERE owner_id = $1 AND director_id = $2 LIMIT 5`,
        [ownerId, directorId]
      ),
      safeRows(
        this.db,
        `SELECT id, character_key FROM director_character_references WHERE owner_id = $1 AND director_id = $2 LIMIT 50`,
        [ownerId, directorId]
      ),
      safeRows(
        this.db,
        `SELECT id, brand_name, status FROM commercial_programs WHERE owner_id = $1 AND director_id = $2 LIMIT 20`,
        [ownerId, directorId]
      ),
    ]);

    const channel = channelRows[0] ?? null;
    const yt = ytAccountRows[0] ?? null;
    const mergedSocial = [
      ...normalizeSocialRows(socialRows),
      ...(yt
        ? [
            {
              agentId: directorId,
              platform: "youtube",
              connectionStatus: String(yt.status ?? "unconfigured").toLowerCase(),
              accountRef: yt.channel_handle ?? null,
              verifiedAt: yt.verified_at ?? null,
              isPrimary: true,
            },
          ]
        : []),
    ];

    const platformSlots = buildSixPlatformSlots({
      directorId,
      socialAccounts: mergedSocial,
      distributionProfiles: distProfileRows,
    });

    const persisted = persistedRows[0] ?? null;
    const baseBrain = toSafeDirectorBrainDto({
      directorId,
      persistedRow: persisted,
      channel,
      socialAccounts: mergedSocial,
      distributionProfiles: distProfileRows,
    });

    const enrichedBrain = {
      ...baseBrain,
      displayLabel:
        channel?.display_name ??
        channel?.displayName ??
        (directorMeta ? `Director ${directorId}` : directorId),
      persisted: Boolean(persisted),
      observedCounts: {
        worldBibles: worldRows.length,
        characterReferences: characterRows.length,
        commercialPrograms: commercialRows.length,
        configuredDestinationSlots: baseBrain.platformSlots.filter(
          (slot) => slot.accountStatus !== "unconfigured" || slot.distributionStatus !== "not_configured"
        ).length,
        totalDestinationCapacity: PUBLISHING_DESTINATIONS.length,
      },
    };

    return {
      brain: enrichedBrain,
    };
  }

  async upsertDirectorBrain(ownerId, directorId, input) {
    if (!ownerId || typeof ownerId !== "string") {
      throw brainError("UNAUTHORIZED", 401);
    }
    if (!isCanonicalDirectorId(directorId)) {
      throw brainError("BRAIN_DIRECTOR_NOT_FOUND", 404);
    }

    const validated = validateDirectorBrainInput(input ?? {});
    const nowIso = new Date().toISOString();

    const existingRows = await this.db.query(
      `SELECT * FROM director_brain_profiles WHERE owner_id = $1 AND director_id = $2 LIMIT 1`,
      [ownerId, directorId]
    );
    const existing = existingRows.rows[0] ?? null;
    const currentSafe = toSafeDirectorBrainDto({
      directorId,
      persistedRow: existing,
    });

    const nextCharter = validated.charter ?? currentSafe.charter;
    const nextMemory = validated.memory
      ? { ...currentSafe.memory, ...validated.memory, isolationScope: `director:${directorId}` }
      : currentSafe.memory;
    const nextVoice = validated.voiceAndStyleRules ?? currentSafe.voiceAndStyleRules;
    const nextCommercial = validated.commercialProfile ?? currentSafe.commercialProfile;
    const nextModes = validated.enabledWorkerModes ?? [...currentSafe.enabledWorkerModes];

    if (!existing) {
      await this.db.query(
        `INSERT INTO director_brain_profiles (
          owner_id, director_id, template_version, pilot_tier, execution_model,
          charter, memory_profile, voice_and_style_rules, commercial_profile,
          specialist_modes, created_at, updated_at
        ) VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb,$8::jsonb,$9::jsonb,$10::jsonb,$11,$12)`,
        [
          ownerId,
          directorId,
          "ecc-brain-v1",
          directorId === REFERENCE_PILOT_DIRECTOR_ID ? "reference_pilot" : "template_provisioned",
          "shared_worker_modes",
          JSON.stringify(nextCharter),
          JSON.stringify(nextMemory),
          JSON.stringify(nextVoice),
          JSON.stringify(nextCommercial),
          JSON.stringify(nextModes),
          nowIso,
          nowIso,
        ]
      );
    } else {
      await this.db.query(
        `UPDATE director_brain_profiles
            SET charter = $1::jsonb,
                memory_profile = $2::jsonb,
                voice_and_style_rules = $3::jsonb,
                commercial_profile = $4::jsonb,
                specialist_modes = $5::jsonb,
                updated_at = $6
          WHERE owner_id = $7 AND director_id = $8`,
        [
          JSON.stringify(nextCharter),
          JSON.stringify(nextMemory),
          JSON.stringify(nextVoice),
          JSON.stringify(nextCommercial),
          JSON.stringify(nextModes),
          nowIso,
          ownerId,
          directorId,
        ]
      );
    }

    return this.getDirectorBrain(ownerId, directorId);
  }

  async summarizeDestinationSlots(ownerId) {
    if (!ownerId || typeof ownerId !== "string") {
      throw brainError("UNAUTHORIZED", 401);
    }
    const [agentRows, socialRows, ytRows, oauthSocialRows, distRows, publishDestRows] =
      await Promise.all([
        safeRows(this.db, `SELECT id, enabled FROM agents ORDER BY id ASC`),
        safeRows(
          this.db,
          `SELECT agent_id, platform, connection_status, is_primary FROM agent_social_accounts`
        ),
        safeRows(
          this.db,
          `SELECT agent_id, status, verified_at FROM youtube_director_accounts WHERE owner_id = $1`,
          [ownerId]
        ),
        safeRows(
          this.db,
          `SELECT agent_id, provider_key, status, verified_at FROM social_director_accounts WHERE owner_id = $1`,
          [ownerId]
        ),
        safeRows(
          this.db,
          `SELECT director_id, platform, destination, status FROM director_distribution_profiles WHERE owner_id = $1`,
          [ownerId]
        ),
        safeRows(
          this.db,
          `SELECT id, channel_id, platform, is_primary FROM publish_destinations WHERE owner_id = $1`,
          [ownerId]
        ),
      ]);

    const socialSlots = [];
    const seen = new Set();
    for (const row of distRows) {
      const directorId = row.director_id;
      const platform = String(row.platform ?? "").toLowerCase();
      if (!directorId || !platform) continue;
      seen.add(`${directorId}::${platform}`);
      socialSlots.push({
        agentId: directorId,
        platform,
        status: row.status,
      });
    }
    for (const row of ytRows) {
      if (!row.agent_id) continue;
      if (!seen.has(`${row.agent_id}::youtube`)) {
        seen.add(`${row.agent_id}::youtube`);
        socialSlots.push({
          agentId: row.agent_id,
          platform: "youtube",
          connectionStatus: row.status,
          verifiedAt: row.verified_at,
        });
      }
    }
    for (const row of oauthSocialRows) {
      const p = String(row.provider_key ?? "").toLowerCase();
      if (!row.agent_id || !p) continue;
      if (!seen.has(`${row.agent_id}::${p}`)) {
        seen.add(`${row.agent_id}::${p}`);
        socialSlots.push({
          agentId: row.agent_id,
          platform: p,
          connectionStatus: row.status,
          verifiedAt: row.verified_at,
        });
      }
    }
    for (const row of socialRows) {
      const p = String(row.platform ?? "").toLowerCase();
      if (!row.agent_id || !p) continue;
      if (!seen.has(`${row.agent_id}::${p}`)) {
        seen.add(`${row.agent_id}::${p}`);
        socialSlots.push({
          agentId: row.agent_id,
          platform: p,
          connectionStatus: row.connection_status,
        });
      }
    }

    const activeDirectorCount =
      agentRows.length > 0 ? agentRows.length : CANONICAL_50_DIRECTOR_IDS.length;

    return {
      summary: summarizeFleetDestinationCapacity({
        directorCount: activeDirectorCount,
        socialSlots,
        distributionProfiles: distRows,
      }),
      seededSocialAccountRows: socialRows.length,
      registeredDestinationsCount: publishDestRows.length,
    };
  }
}
