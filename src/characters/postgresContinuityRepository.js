/**
 * ST Production House — PostgreSQL 15 Repository for Character References,
 * World Continuity Bibles, and Scene M3 Continuity Bindings (sql/052).
 */

import {
  bindCharactersAndWorldToScene,
  createCharacterReferenceBinding,
  createWorldBibleVersion,
  evaluateEpisodeCharacterContinuity,
  isValidContinuityDirectorId,
  toSafeCharacterReferenceDto,
  toSafeSceneContinuityBindingDto,
  toSafeWorldBibleDto,
} from "./worldAndCharacterReferenceStore.js";

function repoError(code, httpStatus = 400) {
  const err = new Error(code);
  err.code = code;
  err.httpStatus = httpStatus;
  return err;
}

export class PostgresContinuityRepository {
  constructor(pool) {
    if (!pool || typeof pool.connect !== "function" || typeof pool.query !== "function") {
      throw new Error("POSTGRES_POOL_REQUIRED");
    }
    this.pool = pool;
  }

  isDurable() {
    return true;
  }

  async saveWorldBible(ownerId, input) {
    if (!isValidContinuityDirectorId(input?.agentId ?? input?.directorId)) {
      throw repoError("CONTINUITY_DIRECTOR_INVALID", 400);
    }
    const agentId = input.agentId ?? input.directorId;
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const latestRes = await client.query(
        `SELECT * FROM director_world_continuity
          WHERE owner_id = $1 AND director_id = $2 AND world_key = $3
          ORDER BY version DESC LIMIT 1 FOR UPDATE`,
        [ownerId, agentId, input.worldKey]
      );
      const previousVersion = latestRes.rows[0] ? toSafeWorldBibleDto(latestRes.rows[0]) : null;
      const next = createWorldBibleVersion({
        agentId,
        worldKey: input.worldKey,
        universeName: input.universeName,
        settingSummary: input.settingSummary,
        canonicalRules: input.canonicalRules ?? [],
        timelineEpoch: input.timelineEpoch ?? null,
        previousVersion,
      });

      const inserted = await client.query(
        `INSERT INTO director_world_continuity (
          owner_id, director_id, world_key, universe_name, setting_summary,
          canonical_rules, timeline_epoch, version, previous_version_id, content_sha256
        ) VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9,$10)
        RETURNING *`,
        [
          ownerId,
          next.directorId,
          next.worldKey,
          next.universeName,
          next.settingSummary,
          JSON.stringify(next.canonicalRules),
          next.timelineEpoch,
          next.version,
          next.previousVersionId,
          next.contentSha256,
        ]
      );
      await client.query("COMMIT");
      return toSafeWorldBibleDto(inserted.rows[0]);
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }

  async listWorldBibles(ownerId, { directorId = null, worldKey = null } = {}) {
    if (directorId !== null && !isValidContinuityDirectorId(directorId)) {
      throw repoError("CONTINUITY_DIRECTOR_INVALID", 400);
    }
    const clauses = ["owner_id = $1"];
    const params = [ownerId];
    if (directorId !== null) {
      params.push(directorId);
      clauses.push(`director_id = $${params.length}`);
    }
    if (worldKey !== null) {
      params.push(worldKey);
      clauses.push(`world_key = $${params.length}`);
    }
    const res = await this.pool.query(
      `SELECT * FROM director_world_continuity
        WHERE ${clauses.join(" AND ")}
        ORDER BY version DESC, created_at DESC LIMIT 100`,
      params
    );
    return res.rows.map(toSafeWorldBibleDto);
  }

  async saveCharacterReference(ownerId, input) {
    const binding = createCharacterReferenceBinding(input);
    const inserted = await this.pool.query(
      `INSERT INTO director_character_references (
        owner_id, director_id, character_key, display_name, character_record_id,
        character_version, reference_type, reference_artifact_sha256, reference_verification,
        appearance_anchor, wardrobe_anchor, palette_tokens, continuity_sha256
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13)
      ON CONFLICT (owner_id, director_id, character_key, character_version, reference_type) DO NOTHING
      RETURNING *`,
      [
        ownerId,
        binding.directorId,
        binding.characterKey,
        binding.displayName,
        binding.characterRecordId,
        binding.characterVersion,
        binding.referenceType,
        binding.referenceArtifactSha256,
        binding.referenceVerification,
        binding.appearanceAnchor,
        binding.wardrobeAnchor,
        JSON.stringify(binding.paletteTokens),
        binding.continuitySha256,
      ]
    );
    if (!inserted.rows[0]) {
      const existing = await this.pool.query(
        `SELECT * FROM director_character_references
          WHERE owner_id = $1 AND director_id = $2 AND character_key = $3
            AND character_version = $4 AND reference_type = $5`,
        [
          ownerId,
          binding.directorId,
          binding.characterKey,
          binding.characterVersion,
          binding.referenceType,
        ]
      );
      return { deduplicated: true, reference: toSafeCharacterReferenceDto(existing.rows[0]) };
    }
    return { deduplicated: false, reference: toSafeCharacterReferenceDto(inserted.rows[0]) };
  }

  async listCharacterReferences(ownerId, { directorId = null, characterKey = null } = {}) {
    if (directorId !== null && !isValidContinuityDirectorId(directorId)) {
      throw repoError("CONTINUITY_DIRECTOR_INVALID", 400);
    }
    const clauses = ["owner_id = $1"];
    const params = [ownerId];
    if (directorId !== null) {
      params.push(directorId);
      clauses.push(`director_id = $${params.length}`);
    }
    if (characterKey !== null) {
      params.push(characterKey);
      clauses.push(`character_key = $${params.length}`);
    }
    const res = await this.pool.query(
      `SELECT * FROM director_character_references
        WHERE ${clauses.join(" AND ")}
        ORDER BY character_version DESC, created_at DESC LIMIT 100`,
      params
    );
    return res.rows.map(toSafeCharacterReferenceDto);
  }

  async bindSceneContinuity(ownerId, {
    agentId,
    productionRunId,
    sceneId,
    scenePlanRef,
    visualRequest = null,
    worldContinuityId,
    characterRefIds = [],
  }) {
    const worldRes = await this.pool.query(
      `SELECT * FROM director_world_continuity WHERE id = $1 AND owner_id = $2`,
      [worldContinuityId, ownerId]
    );
    if (!worldRes.rows[0]) throw repoError("CONTINUITY_WORLD_NOT_FOUND", 404);
    const worldBible = toSafeWorldBibleDto(worldRes.rows[0]);

    if (!Array.isArray(characterRefIds) || characterRefIds.length === 0) {
      throw repoError("CONTINUITY_CHARACTER_REFS_REQUIRED", 400);
    }
    const refsRes = await this.pool.query(
      `SELECT * FROM director_character_references WHERE owner_id = $1 AND id = ANY($2::uuid[])`,
      [ownerId, characterRefIds]
    );
    if (refsRes.rows.length !== characterRefIds.length) {
      throw repoError("CONTINUITY_CHARACTER_REF_NOT_FOUND", 404);
    }
    const refs = refsRes.rows.map(toSafeCharacterReferenceDto);

    const bound = bindCharactersAndWorldToScene({
      agentId,
      productionRunId,
      sceneId,
      scenePlanRef,
      visualRequest,
      worldBible,
      characterReferences: refs,
    });

    const inserted = await this.pool.query(
      `INSERT INTO scene_continuity_bindings (
        owner_id, director_id, production_run_id, scene_id, scene_plan_ref,
        visual_request_id, world_continuity_id, character_ref_ids, anchor_manifest,
        binding_sha256, consistency_verdict, drift_notes
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb,$10,$11,$12)
      ON CONFLICT (owner_id, director_id, production_run_id, scene_id) DO NOTHING
      RETURNING *`,
      [
        ownerId,
        bound.directorId,
        bound.productionRunId,
        bound.sceneId,
        bound.scenePlanRef,
        bound.visualRequestId,
        bound.worldContinuityId,
        JSON.stringify(bound.characterRefIds),
        JSON.stringify(bound.anchorManifest),
        bound.bindingSha256,
        bound.consistencyVerdict,
        bound.driftNotes,
      ]
    );
    if (!inserted.rows[0]) {
      const existing = await this.pool.query(
        `SELECT * FROM scene_continuity_bindings
          WHERE owner_id = $1 AND director_id = $2 AND production_run_id = $3 AND scene_id = $4`,
        [ownerId, bound.directorId, bound.productionRunId, bound.sceneId]
      );
      return { deduplicated: true, binding: toSafeSceneContinuityBindingDto(existing.rows[0]) };
    }
    return { deduplicated: false, binding: toSafeSceneContinuityBindingDto(inserted.rows[0]) };
  }

  async evaluateRunContinuity(ownerId, { directorId, productionRunId, frameChecks = [] }) {
    if (!isValidContinuityDirectorId(directorId)) {
      throw repoError("CONTINUITY_DIRECTOR_INVALID", 400);
    }
    const res = await this.pool.query(
      `SELECT * FROM scene_continuity_bindings
        WHERE owner_id = $1 AND director_id = $2 AND production_run_id = $3
        ORDER BY created_at ASC`,
      [ownerId, directorId, productionRunId]
    );
    const bindings = res.rows.map(toSafeSceneContinuityBindingDto);
    return evaluateEpisodeCharacterContinuity({
      agentId: directorId,
      productionRunId,
      sceneBindings: bindings,
      frameChecks,
    });
  }
}
