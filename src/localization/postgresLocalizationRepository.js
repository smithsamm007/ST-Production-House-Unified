/**
 * ST Production House — Durable Localization & Sibling Package Repository (G9, sql/054).
 */

import {
  isValidLocalizationDirectorId,
  localizationError,
  planSiblingLocalizationPackage,
  toSafeLocalizationPackageDto,
} from "./localizationPlanner.js";

async function runTx(db, fn) {
  if (typeof db.withTransaction === "function") {
    return db.withTransaction(fn);
  }
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const out = await fn(client);
    await client.query("COMMIT");
    return out;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export class PostgresLocalizationRepository {
  constructor(db) {
    if (!db || typeof db.query !== "function") {
      throw new Error("LOCALIZATION_DB_REQUIRED");
    }
    this.db = db;
  }

  async listPackages(ownerId, { directorId = null, sourceReleaseId = null } = {}) {
    if (directorId !== null && !isValidLocalizationDirectorId(directorId)) {
      throw localizationError("LOCALIZATION_DIRECTOR_ID_INVALID", 400);
    }
    const clauses = ["owner_id = $1"];
    const params = [ownerId];
    if (directorId !== null) {
      params.push(directorId);
      clauses.push(`director_id = $${params.length}`);
    }
    if (sourceReleaseId !== null) {
      params.push(sourceReleaseId);
      clauses.push(`source_release_id = $${params.length}`);
    }
    const res = await this.db.query(
      `SELECT * FROM localization_packages WHERE ${clauses.join(" AND ")} ORDER BY updated_at DESC LIMIT 200`,
      params
    );
    return res.rows.map(toSafeLocalizationPackageDto);
  }

  async upsertPackage(ownerId, input) {
    const plan = planSiblingLocalizationPackage(input);
    const nowIso = new Date().toISOString();

    return runTx(this.db, async (client) => {
      const existingRes = await client.query(
        `SELECT * FROM localization_packages
          WHERE owner_id = $1 AND director_id = $2 AND source_release_id = $3 AND target_language = $4 LIMIT 1`,
        [ownerId, plan.directorId, plan.sourceReleaseId, plan.targetLanguage]
      );

      if (!existingRes.rows[0]) {
        const inserted = await client.query(
          `INSERT INTO localization_packages (
            owner_id, director_id, source_release_id, source_language, target_language,
            localized_title, localized_disclosure, voice_profile_ref, subtitle_format,
            script_adaptation_status, dubbing_status, packaging_status,
            source_artifact_sha256, package_sha256, overwrites_source_artifact, updated_at
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
          RETURNING *`,
          [
            ownerId,
            plan.directorId,
            plan.sourceReleaseId,
            plan.sourceLanguage,
            plan.targetLanguage,
            plan.localizedTitle,
            plan.localizedDisclosure,
            plan.voiceProfileRef,
            plan.subtitleFormat,
            plan.scriptAdaptationStatus,
            plan.dubbingStatus,
            plan.packagingStatus,
            plan.sourceArtifactSha256,
            plan.packageSha256,
            false,
            nowIso,
          ]
        );
        return { created: true, package: toSafeLocalizationPackageDto(inserted.rows[0]) };
      }

      const updated = await client.query(
        `UPDATE localization_packages
            SET source_language = $1,
                localized_title = $2,
                localized_disclosure = $3,
                voice_profile_ref = $4,
                subtitle_format = $5,
                script_adaptation_status = $6,
                dubbing_status = $7,
                packaging_status = $8,
                source_artifact_sha256 = $9,
                package_sha256 = $10,
                overwrites_source_artifact = $11,
                updated_at = $12
          WHERE id = $13 AND owner_id = $14
          RETURNING *`,
        [
          plan.sourceLanguage,
          plan.localizedTitle,
          plan.localizedDisclosure,
          plan.voiceProfileRef,
          plan.subtitleFormat,
          plan.scriptAdaptationStatus,
          plan.dubbingStatus,
          plan.packagingStatus,
          plan.sourceArtifactSha256,
          plan.packageSha256,
          false,
          nowIso,
          existingRes.rows[0].id,
          ownerId,
        ]
      );
      return { created: false, package: toSafeLocalizationPackageDto(updated.rows[0]) };
    });
  }
}
