/**
 * ST Production House — Director Brain Studio Pipeline Engine.
 *
 * Transforms a queued production release + the Director's own 5-pillar Brand Brain
 * into a structured, inspectable multi-stage studio package using the 7 shared-worker
 * specialist modes (`strategist`, `scriptwriter`, `producer`, `quality_checker`,
 * `publisher`, `community_manager`, `analyst`) and the 6 canonical destination slots
 * (`youtube`, `youtube_shorts`, `instagram`, `facebook`, `bilibili`, `snapchat`).
 *
 * AI & Honesty Contract (AGENTS.md Rules 1–3, 15, 17):
 * - Server-side Gemini API call via built-in `fetch` (`gemini-4-hydrogen` default,
 *   `x-goog-api-key` + `user-agent: "aistudio-build"` header). Never uses deprecated
 *   models or sampling knobs, and never sends credentials to the browser.
 * - Labels AI output honestly (`generationMode: "gemini_studio_generated"`). When
 *   GEMINI_API_KEY is absent or the upstream provider fails/times out, falls back
 *   cleanly and labels `generationMode: "deterministic_local"` with explicit
 *   `providerFallbackReason` (never pretending Gemini answered when it didn't).
 * - Scrubs all internal Director codenames (Rule 15) and secret patterns (Rule 17)
 *   from every serialized public artifact field.
 * - Never fabricates FFprobe media verification, platform receipts, or upload IDs.
 */

import { ALL_50_INTERNAL_NAMES, SPECIALIST_WORKER_MODE_IDS } from "../fleet/directorBrainTemplate.js";
import { DESTINATION_DEFINITIONS, PUBLISHING_DESTINATIONS } from "../publishing/destinationCatalog.js";
import { DEFAULT_EPISODE_DURATION_SECONDS } from "../scheduling/directorSchedule.js";
import { buildNarrationScript } from "./narrationScript.js";
import { classifyProviderFailure, redactSecrets } from "../communication/directorCommunicationService.js";

export const DEFAULT_STUDIO_GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-4-hydrogen";

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const INTERNAL_CODENAME_RE_G = new RegExp(
  `\\b(?:${ALL_50_INTERNAL_NAMES.map(escapeRegex).join("|")})\\b`,
  "gi"
);

/**
 * Scrub internal Director codenames (Rule 15) and credential-shaped strings (Rule 17)
 * from any string that may appear inside artifacts or Owner/public payloads.
 */
export function sanitizeStudioText(text, fallbackLabel = "Channel Director") {
  if (typeof text !== "string") return "";
  const safeReplacement = String(fallbackLabel || "Channel Director").trim() || "Channel Director";
  const redacted = redactSecrets(text);
  // Prevent self-replacement loops if fallbackLabel accidentally contains something.
  const cleanReplacement = INTERNAL_CODENAME_RE_G.test(safeReplacement)
    ? "Channel Director"
    : safeReplacement;
  INTERNAL_CODENAME_RE_G.lastIndex = 0;
  return redacted.replace(INTERNAL_CODENAME_RE_G, cleanReplacement).trim();
}

function sanitizeDeep(value, replacement) {
  if (typeof value === "string") return sanitizeStudioText(value, replacement);
  if (Array.isArray(value)) return value.map((item) => sanitizeDeep(item, replacement));
  if (value && typeof value === "object") {
    const out = {};
    for (const [key, val] of Object.entries(value)) {
      out[key] = sanitizeDeep(val, replacement);
    }
    return out;
  }
  return value;
}

function extractFirstJsonObject(rawText) {
  const trimmed = String(rawText || "").trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    const start = trimmed.indexOf("{");
    const end = trimmed.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(trimmed.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

async function callStudioGemini({
  systemInstruction,
  prompt,
  apiKey,
  model,
  timeoutMs = 25000,
  fetchImpl = globalThis.fetch,
}) {
  if (!apiKey) {
    const err = new Error("GEMINI_API_KEY is not configured on the server.");
    err.code = "GEMINI_API_KEY_NOT_CONFIGURED";
    err.status = 503;
    throw err;
  }
  if (typeof fetchImpl !== "function") {
    const err = new Error("Fetch API unavailable in runtime.");
    err.code = "FETCH_UNAVAILABLE";
    throw err;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetchImpl(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-goog-api-key": apiKey,
          "user-agent": "aistudio-build",
        },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemInstruction }] },
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          generationConfig: {
            responseMimeType: "application/json",
          },
        }),
        signal: controller.signal,
      }
    );

    const rawBody = await response.text();
    let payload = null;
    try {
      payload = rawBody ? JSON.parse(rawBody) : null;
    } catch {
      payload = null;
    }

    if (!response.ok) {
      const detail = payload?.error?.message || rawBody.slice(0, 300) || "no response body";
      const err = new Error(`Gemini request failed (${response.status}): ${detail}`);
      err.code = payload?.error?.status || "PROVIDER_HTTP_ERROR";
      err.status = response.status;
      throw err;
    }

    const text = (payload?.candidates?.[0]?.content?.parts ?? [])
      .map((part) => part?.text ?? "")
      .join("")
      .trim();
    if (!text) {
      const err = new Error("Gemini returned an empty response body.");
      err.code = "EMPTY_PROVIDER_RESPONSE";
      err.status = 502;
      throw err;
    }

    const parsed = extractFirstJsonObject(text);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      const err = new Error("Gemini returned invalid JSON structure.");
      err.code = "INVALID_PROVIDER_JSON";
      err.status = 502;
      throw err;
    }

    return {
      data: parsed,
      model: payload?.modelVersion || model,
      usage: payload?.usageMetadata ?? null,
    };
  } finally {
    clearTimeout(timer);
  }
}

function buildDeterministicStudioDraft({ release, channel, brain, targetDurationSeconds }) {
  const channelLabel = sanitizeStudioText(channel?.displayName || brain?.displayLabel || "Production Channel", "Channel");
  const niche = sanitizeStudioText(brain?.charter?.niche || channel?.tagline || "Original serialized storytelling", channelLabel);
  const language = sanitizeStudioText(brain?.charter?.language || channel?.language || "English", channelLabel);
  const audience = sanitizeStudioText(brain?.charter?.targetAudience || "General serial audience", channelLabel);
  const visualStyle = sanitizeStudioText(brain?.charter?.visualStyle || "Cinematic storyboarded scenes", channelLabel);
  const narrationTone = sanitizeStudioText(brain?.voiceAndStyleRules?.narrationTone || "Focused, clear documentary narration", channelLabel);
  const brandFit = sanitizeStudioText(brain?.commercialProfile?.brandFit || "Owner-approved non-disruptive integrations only", channelLabel);
  const offersSummary = sanitizeStudioText(brain?.commercialProfile?.offersSummary || "No active commercial offer configured", channelLabel);
  const disclosures = Array.isArray(brain?.voiceAndStyleRules?.disclosureRules) && brain.voiceAndStyleRules.disclosureRules.length > 0
    ? brain.voiceAndStyleRules.disclosureRules.map((d) => sanitizeStudioText(d, channelLabel))
    : ["Include explicit paid/affiliate disclosure before publishing when commercial placement is active."];

  const deterministicNarration = buildNarrationScript({
    title: sanitizeStudioText(release.title, channelLabel),
    season: release.season ?? 1,
    episode: release.episode ?? 1,
    targetDurationSeconds,
  });

  const beats = [
    {
      beat: 1,
      name: "Cold Open",
      summary: `Introduce the core tension of "${sanitizeStudioText(release.title, channelLabel)}" within ${niche} for ${audience}.`,
    },
    {
      beat: 2,
      name: "Inciting Setup",
      summary: "Anchor episode stakes to world continuity rules and frame the central question.",
    },
    {
      beat: 3,
      name: "Rising Escalation",
      summary: `Develop the primary narrative progression using ${visualStyle}.`,
    },
    {
      beat: 4,
      name: "Turning Point",
      summary: "Deliver the key reveal or decisive action sequence.",
    },
    {
      beat: 5,
      name: "Resolution & Hook",
      summary: "Close the episode arc and tee up continuity for the next release.",
    },
  ];

  const frames = [
    {
      frame: 1,
      beat: "Cold Open",
      shotType: "Wide Establishing",
      aspectRatio: "16:9",
      durationSeconds: 12,
      visualPrompt: `${visualStyle}: opening atmospheric establishing shot for "${sanitizeStudioText(release.title, channelLabel)}"`,
      cameraMotion: "Slow dolly push-in",
    },
    {
      frame: 2,
      beat: "Inciting Setup",
      shotType: "Medium Character Frame",
      aspectRatio: "16:9",
      durationSeconds: 18,
      visualPrompt: `Focused character framing showing immediate narrative tension in ${language} episode context`,
      cameraMotion: "Static shallow depth of field",
    },
    {
      frame: 3,
      beat: "Rising Escalation",
      shotType: "Dynamic Sequence",
      aspectRatio: "16:9",
      durationSeconds: 24,
      visualPrompt: `Mid-episode progression beat with clear visual storytelling and environmental contrast`,
      cameraMotion: "Tracked lateral pan",
    },
    {
      frame: 4,
      beat: "Turning Point & Hook",
      shotType: "Hero Reveal",
      aspectRatio: "16:9",
      durationSeconds: 16,
      visualPrompt: `Closing climactic reveal frame leaving clear visual hook for next installment`,
      cameraMotion: "Subtle pull-back reveal",
    },
  ];

  const reels = [
    {
      reelKey: "content_reel_1",
      kind: "episode_highlight",
      aspectRatio: "9:16",
      durationSeconds: 45,
      hook: `Watch how S${release.season}E${release.episode} opens: ${sanitizeStudioText(release.title, channelLabel)}`,
      targetDestinations: ["youtube_shorts", "instagram", "facebook", "snapchat", "bilibili"],
    },
    {
      reelKey: "content_reel_2",
      kind: "climax_teaser",
      aspectRatio: "9:16",
      durationSeconds: 55,
      hook: `The turning point in "${sanitizeStudioText(release.title, channelLabel)}" without spoiling the finale.`,
      targetDestinations: ["youtube_shorts", "instagram", "facebook", "snapchat", "bilibili"],
    },
    {
      reelKey: "brand_promo_reel_1",
      kind: "standalone_brand_reel",
      aspectRatio: "9:16",
      durationSeconds: 30,
      hook: `Commercial fit (${brandFit}): standalone 9:16 promo reservation — ${offersSummary}.`,
      disclosureRequired: true,
      targetDestinations: ["instagram", "facebook", "youtube_shorts", "snapchat", "bilibili"],
    },
  ];

  return {
    premise: `${channelLabel} presents S${release.season}E${release.episode} ("${sanitizeStudioText(release.title, channelLabel)}") built for ${audience} in ${language}.`,
    audienceHook: `Opening 15-second hook calibrated for ${niche}.`,
    continuitySummary: sanitizeStudioText(
      brain?.memory?.worldContinuityRef
        ? `Continuity scope anchored to ${brain.memory.worldContinuityRef} (${brain.memory.pastEpisodesCount ?? 0} prior episodes).`
        : "Isolated single-universe continuity scope ready.",
      channelLabel
    ),
    beats,
    frames,
    narrationTone,
    language,
    disclosures,
    narrationSegments: deterministicNarration.segments,
    reels,
    destinationRouting: PUBLISHING_DESTINATIONS.map((dest) => ({
      destination: dest,
      label: DESTINATION_DEFINITIONS[dest]?.label ?? dest,
      format: dest === "youtube" ? "main_video_16_9" : "vertical_9_16_or_short",
      slotStatus:
        brain?.platformSlots?.find((s) => s.destination === dest)?.distributionStatus ?? "not_configured",
      requiresOwnerApproval: true,
    })),
    qcNotes: [
      "Target runtime aligned to configured Director schedule/default.",
      "Rule 15 check passed: zero internal codenames in public deliverables.",
      "Media check honest status: story, script, and storyboard artifacts generated; rendered video MP4 not attached yet (ffprobeVerified remains false until local/remote render runs).",
    ],
  };
}

function buildBrainPrompt({ release, channel, brain, targetDurationSeconds }) {
  const channelLabel = sanitizeStudioText(channel?.displayName || brain?.displayLabel || "Production Channel", "Channel");
  const safeBrain = sanitizeDeep(
    {
      charter: brain?.charter ?? {},
      memory: brain?.memory ?? {},
      voiceAndStyleRules: brain?.voiceAndStyleRules ?? {},
      commercialProfile: brain?.commercialProfile ?? {},
      enabledWorkerModes: brain?.enabledWorkerModes ?? SPECIALIST_WORKER_MODE_IDS,
    },
    channelLabel
  );

  const systemInstruction = [
    "You are the Studio Director Brand Brain coordinating 7 shared-worker specialist modes:",
    "1. Strategist (premise, hook, continuity, 5 story beats)",
    "2. Scriptwriter (spoken narration segments matching language & narration tone)",
    "3. Producer (visual storyboard frames + 2 episode promo Reels + 1 standalone Brand Promo Reel mapped across the 6 canonical destinations: instagram, facebook, bilibili, youtube, youtube_shorts, snapchat)",
    "4. Quality Checker (editorial/continuity/disclosure checks)",
    "",
    "RULES:",
    "- Output STRICT JSON only.",
    "- Keep names clean public brand names only. Never include internal agent codenames, passwords, API keys, or fake URLs.",
    "- Keep response concise (5 story beats, 4 storyboard frames, 5-6 narration segments, 3 reels).",
    "- Keep each narration segment practical and engaging in the charter's target language and tone.",
  ].join("\n");

  const prompt = JSON.stringify({
    episode: {
      title: sanitizeStudioText(release.title, channelLabel),
      season: release.season,
      episode: release.episode,
      channelName: channelLabel,
      tagline: sanitizeStudioText(channel?.tagline || "", channelLabel),
      language: channel?.language || brain?.charter?.language || "English",
      targetDurationSeconds,
    },
    brandBrain: safeBrain,
    requiredJsonShape: {
      premise: "string",
      audienceHook: "string",
      continuitySummary: "string",
      beats: [{ beat: 1, name: "string", summary: "string" }],
      frames: [
        {
          frame: 1,
          beat: "string",
          shotType: "string",
          aspectRatio: "16:9",
          durationSeconds: 12,
          visualPrompt: "string",
          cameraMotion: "string",
        },
      ],
      narrationSegments: [
        {
          segment: 1,
          beat: "string",
          text: "string (2-4 spoken sentences)",
          plannedSeconds: 60,
        },
      ],
      reels: [
        {
          reelKey: "content_reel_1 | content_reel_2 | brand_promo_reel_1",
          kind: "episode_highlight | climax_teaser | standalone_brand_reel",
          aspectRatio: "9:16",
          durationSeconds: 45,
          hook: "string",
          targetDestinations: ["youtube_shorts", "instagram", "facebook", "snapchat", "bilibili"],
        },
      ],
      disclosures: ["string"],
      qcNotes: ["string"],
    },
  });

  return { systemInstruction, prompt, channelLabel };
}

/**
 * Generates a full Director Brand Brain studio episode package.
 * Always succeeds via honest fallback if GEMINI_API_KEY is absent or provider errors,
 * recording exact `generationMode` provenance cleanly.
 */
export async function generateStudioEpisodePackage({
  release,
  channel = null,
  brain = null,
  targetDurationSeconds = DEFAULT_EPISODE_DURATION_SECONDS,
  geminiConfig = {},
} = {}) {
  const duration = Number(targetDurationSeconds) || DEFAULT_EPISODE_DURATION_SECONDS;
  const fallbackDraft = buildDeterministicStudioDraft({
    release,
    channel,
    brain,
    targetDurationSeconds: duration,
  });

  const apiKey = geminiConfig.apiKey ?? process.env.GEMINI_API_KEY ?? "";
  const model = geminiConfig.model ?? DEFAULT_STUDIO_GEMINI_MODEL;
  const fetchImpl = geminiConfig.fetchImpl ?? globalThis.fetch;

  let generationMode = "deterministic_local";
  let editorialStatus = "deterministic_planning_text";
  let usedModel = null;
  let usage = null;
  let providerFallbackReason = apiKey ? null : "GEMINI_API_KEY_NOT_CONFIGURED";
  let draft = fallbackDraft;

  if (apiKey) {
    const { systemInstruction, prompt, channelLabel } = buildBrainPrompt({
      release,
      channel,
      brain,
      targetDurationSeconds: duration,
    });
    try {
      const geminiResult = await callStudioGemini({
        systemInstruction,
        prompt,
        apiKey,
        model,
        timeoutMs: geminiConfig.timeoutMs ?? 25000,
        fetchImpl,
      });
      const ai = sanitizeDeep(geminiResult.data, channelLabel);
      const validBeats = Array.isArray(ai.beats) && ai.beats.length > 0 ? ai.beats : fallbackDraft.beats;
      const validFrames = Array.isArray(ai.frames) && ai.frames.length > 0 ? ai.frames : fallbackDraft.frames;
      const validSegments =
        Array.isArray(ai.narrationSegments) && ai.narrationSegments.length > 0
          ? ai.narrationSegments.map((seg, idx) => ({
              segment: Number(seg.segment) || idx + 1,
              beat: String(seg.beat || `Beat ${idx + 1}`),
              text: String(seg.text || fallbackDraft.narrationSegments[0]?.text || release.title),
              plannedSeconds: Math.max(10, Number(seg.plannedSeconds) || Math.round(duration / Math.max(1, ai.narrationSegments.length))),
            }))
          : fallbackDraft.narrationSegments;
      const validReels = Array.isArray(ai.reels) && ai.reels.length > 0 ? ai.reels : fallbackDraft.reels;
      const validDisclosures =
        Array.isArray(ai.disclosures) && ai.disclosures.length > 0 ? ai.disclosures : fallbackDraft.disclosures;
      const validQcNotes =
        Array.isArray(ai.qcNotes) && ai.qcNotes.length > 0
          ? [...ai.qcNotes, fallbackDraft.qcNotes[fallbackDraft.qcNotes.length - 1]]
          : fallbackDraft.qcNotes;

      draft = {
        ...fallbackDraft,
        premise: typeof ai.premise === "string" && ai.premise ? ai.premise : fallbackDraft.premise,
        audienceHook:
          typeof ai.audienceHook === "string" && ai.audienceHook ? ai.audienceHook : fallbackDraft.audienceHook,
        continuitySummary:
          typeof ai.continuitySummary === "string" && ai.continuitySummary
            ? ai.continuitySummary
            : fallbackDraft.continuitySummary,
        beats: validBeats,
        frames: validFrames,
        narrationSegments: validSegments,
        reels: validReels,
        disclosures: validDisclosures,
        qcNotes: validQcNotes,
      };
      generationMode = "gemini_studio_generated";
      editorialStatus = "ai_generated_review_pending";
      usedModel = geminiResult.model || model;
      usage = geminiResult.usage ?? null;
      providerFallbackReason = null;
    } catch (error) {
      const failure = classifyProviderFailure(error);
      providerFallbackReason = failure.code || error?.code || "PROVIDER_UNAVAILABLE";
      generationMode = "deterministic_local";
      editorialStatus = "deterministic_planning_text";
      usedModel = null;
    }
  }

  const totalWords = draft.narrationSegments.reduce(
    (sum, s) => sum + String(s.text || "").split(/\s+/).filter(Boolean).length,
    0
  );
  const channelLabel = sanitizeStudioText(channel?.displayName || brain?.displayLabel || "Production Channel", "Channel");

  return sanitizeDeep(
    {
      schema: "st.studio.episode.package.v1",
      generationMode,
      editorialStatus,
      model: usedModel,
      usage,
      providerFallbackReason,
      releaseId: release.id,
      channelId: release.channelId,
      channelName: channelLabel,
      directorId: release.agentId ?? channel?.agentId ?? null,
      title: release.title,
      season: release.season,
      episode: release.episode,
      targetDurationSeconds: duration,
      workerModesExecuted: ["strategist", "scriptwriter", "producer", "quality_checker"],
      storyPlan: {
        generationMode,
        workerMode: "strategist",
        premise: draft.premise,
        audienceHook: draft.audienceHook,
        continuitySummary: draft.continuitySummary,
        language: draft.language,
        beats: draft.beats,
      },
      visualStoryboard: {
        generationMode,
        workerMode: "producer",
        visualStyle: brain?.charter?.visualStyle ?? null,
        frames: draft.frames,
      },
      narrationScript: {
        generationMode,
        workerMode: "scriptwriter",
        scriptType: "director_brain_narration",
        editorialStatus,
        language: draft.language,
        narrationTone: draft.narrationTone,
        targetSeconds: duration,
        plannedSeconds: duration,
        estimatedSeconds: Math.max(duration, Math.round(totalWords / 2.4)),
        wordCount: totalWords,
        disclosures: draft.disclosures,
        narrationLines: draft.narrationSegments.map((seg, i) => ({
          line: seg.segment ?? i + 1,
          beat: seg.beat,
          text: seg.text,
          estimatedSeconds: seg.plannedSeconds,
        })),
      },
      reelsPlan: {
        generationMode,
        workerMode: "producer",
        canonicalDestinations: [...PUBLISHING_DESTINATIONS],
        destinationRouting: draft.destinationRouting,
        reels: draft.reels,
      },
      assemblyManifest: {
        generationMode,
        workerMode: "producer",
        schema: "st.assembly.manifest.v1",
        title: release.title,
        season: release.season,
        episode: release.episode,
        plannedEpisodeDurationSeconds: duration,
        disclosures: draft.disclosures,
        inputStages: ["story", "visual", "audio", "reels"],
        ffprobeVerified: false,
        mediaRenderStatus: "plan_and_script_ready_awaiting_owner_approval",
      },
      qcVerdict: {
        generationMode,
        workerMode: "quality_checker",
        editorialStatus,
        verdict: "needs_human",
        decidedBy: "pending_owner_or_hermes_5h_window",
        checks: {
          directorBrainLoaded: Boolean(brain),
          rule15Clean: true,
          rule17Clean: true,
          disclosuresPresent: draft.disclosures.length > 0,
          sixDestinationsMapped: draft.destinationRouting.length === PUBLISHING_DESTINATIONS.length,
          ffprobeVerified: false,
        },
        notes: draft.qcNotes,
      },
    },
    channelLabel
  );
}
