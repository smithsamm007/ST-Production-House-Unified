/**
 * ST Production House — Pipeline Continuity & Licensed Audio Assembly Bridge
 * (G6, G7, G8; M3 Continuity & Rule 12 Audio Provenance).
 *
 * Bridges:
 *   - `worldAndCharacterReferenceStore` (world bibles + character reference bindings + M3 check)
 *     into deterministic scene-generation dispatch specifications (`buildContinuityAnchoredSceneSpec`).
 *   - `audioAssetRegistry` (fail-closed rights-documented selection)
 *     into `assemblyPlan.js` `audioMix[]` tracks (`buildLicensedAudioMixTracks`) with automatic
 *     BGM ducking over voice narration.
 */

import {
  bindCharactersAndWorldToScene,
  evaluateEpisodeCharacterContinuity,
} from "../characters/worldAndCharacterReferenceStore.js";
import { selectAudioAsset, verifyAudioSelection } from "./audioAssetRegistry.js";

function bridgeError(code, httpStatus = 400) {
  const err = new Error(code);
  err.code = code;
  err.httpStatus = httpStatus;
  return err;
}

/**
 * Bind a Director's world bible + verified character references into a scene
 * specification, and run M3 consistency verification across the episode's scenes.
 */
export function buildContinuityAnchoredSceneSpec({
  agentId,
  productionRunId,
  sceneId,
  scenePlanRef,
  visualRequest = null,
  worldBible,
  characterReferences = [],
  priorSceneBindings = [],
  frameChecks = [],
}) {
  const binding = bindCharactersAndWorldToScene({
    agentId,
    productionRunId,
    sceneId,
    scenePlanRef,
    visualRequest,
    worldBible,
    characterReferences,
  });

  const m3Evaluation = evaluateEpisodeCharacterContinuity({
    agentId,
    productionRunId,
    sceneBindings: [...priorSceneBindings, binding],
    frameChecks,
  });

  const promptAnchorSummary = Object.freeze({
    worldKey: binding.anchorManifest.worldKey,
    worldVersion: binding.anchorManifest.worldVersion,
    worldContentSha256: binding.anchorManifest.worldContentSha256,
    characterKeys: Object.freeze(binding.anchorManifest.characters.map((c) => c.characterKey)),
    referenceArtifactDigests: Object.freeze(
      binding.anchorManifest.characters.map((c) => `${c.characterKey}:${c.referenceArtifactSha256}`)
    ),
    bindingSha256: binding.bindingSha256,
  });

  return Object.freeze({
    binding,
    promptAnchorSummary,
    m3Evaluation,
  });
}

/**
 * Select rights-documented audio assets (`license_documented_*` only) for one
 * Director production run and emit `assemblyPlan.js`-compatible `audioMix[]` entries.
 */
export function buildLicensedAudioMixTracks({
  agentId,
  productionRunId,
  tracks = [],
}) {
  if (!Array.isArray(tracks) || tracks.length === 0) {
    throw bridgeError("AUDIO_MIX_TRACKS_REQUIRED", 400);
  }

  const hasVoice = tracks.some((t) => t?.role === "voice");
  const selections = [];
  const audioMix = [];

  for (const item of tracks) {
    if (!item || typeof item !== "object") {
      throw bridgeError("AUDIO_MIX_ITEM_INVALID", 400);
    }

    const selection = selectAudioAsset({
      agentId,
      asset: item.asset,
      role: item.role,
      productionRunId,
      renderedArtifactRef: item.renderedArtifactRef,
    });

    const verified = verifyAudioSelection(selection);
    if (!verified.ok) {
      throw bridgeError(verified.reasonCode || "AUDIO_SELECTION_INVALID", 409);
    }
    if (!selection.renderedArtifactRef) {
      throw bridgeError("AUDIO_RENDERED_ARTIFACT_REF_REQUIRED", 400);
    }

    const defaultGainDb = item.role === "voice" ? 0 : item.role === "bgm" ? -16 : -6;
    const gainDb =
      typeof item.gainDb === "number" && Number.isFinite(item.gainDb)
        ? Math.min(6, Math.max(-60, item.gainDb))
        : defaultGainDb;

    const ducking =
      typeof item.ducking === "boolean"
        ? item.ducking
        : item.role === "bgm" && hasVoice;

    selections.push(selection);
    audioMix.push(
      Object.freeze({
        artifactRef: selection.renderedArtifactRef,
        role: selection.role,
        gainDb,
        ducking,
      })
    );
  }

  return Object.freeze({
    agentId,
    productionRunId,
    selections: Object.freeze(selections),
    audioMix: Object.freeze(audioMix),
  });
}
