/**
 * ST Production House — Director Brain Template & 7 Specialist Worker Modes.
 *
 * Architectural role separation:
 *   - ECC: builds this single Director Brain Template, strict per-Director
 *     isolation (memory, queue, opaque secret locators, 6 platform slots),
 *     and the unified production pipeline.
 *   - HERMES: schedules production across all 50 brains, allocates shared quota,
 *     monitors performance, and escalates to the Owner.
 *   - Director (Brand Brain): each of up to 50 Directors is an independent brain
 *     holding Charter, Memory, Voice & Style Rules, Commercial Profile, and
 *     6 Publishing Destination Slots.
 *
 * Scale model (quota-safe free-first architecture):
 *   50 brains x 7 roles = 350 logical specialist roles, executed as modes of
 *   a shared worker runtime (`executionModel: "shared_worker_modes"`), NOT 350
 *   separate live worker processes or live LLM daemons.
 *   Only `agent-01` (JARVIS reference pilot) is wired for full active production
 *   work; all remaining Directors instantiate cleanly from this template via
 *   Owner configuration, requiring zero new engineering.
 *
 * Engineering Contract:
 *   - Rule 15: Internal codenames never leak into public metadata or serialized
 *     public brain outputs.
 *   - Rule 17: Secret values / `vault://` locators / tokens are rejected in brain
 *     profile text fields and never serialized in DTOs.
 */

import {
  DESTINATION_DEFINITIONS,
  PUBLISHING_DESTINATIONS,
} from "../publishing/destinationCatalog.js";

export const CANONICAL_50_DIRECTORS = Object.freeze([
  ...([
    "JARVIS", "SHERLOCK", "LAKME", "PANCHI", "VEDA",
    "BYTE", "CHANAKYA", "KABIR", "SHAKTI", "ROHAN",
    "MAYA", "AAROHI", "VIKRAM", "TARA", "ANANYA",
    "KARAN", "DEV", "AANYA", "ARJUN", "NISHA", "NEWTON",
    "ORION", "VEGA", "LYRA", "KAVYA", "SURYA",
    "RUDRA", "INDRA", "AGNI", "VAYU", "SOMA",
    "DRISHTI", "NAINA", "MEERA", "RHEA", "ARYA",
    "KSHITIJ", "TEJAS", "CYRUS", "ZENITH", "SOLARIS",
    "AETHER", "PRISM", "ALTAIR",
  ].map((name, index) =>
    Object.freeze({
      id: `agent-${String(index + 1).padStart(2, "0")}`,
      internalName: name,
      namespace: `st.agent.${name.toLowerCase()}`,
    })
  )),
  Object.freeze({ id: "agent-director-cosmos", internalName: "COSMOS", namespace: "st.agent.cosmos" }),
  Object.freeze({ id: "agent-director-aadi", internalName: "AADI", namespace: "st.agent.aadi" }),
  Object.freeze({ id: "agent-director-chronos", internalName: "CHRONOS", namespace: "st.agent.chronos" }),
  Object.freeze({ id: "agent-director-ai-news", internalName: "AI NEWS", namespace: "st.agent.ai-news" }),
  Object.freeze({ id: "agent-director-tech-master", internalName: "TECH MASTER", namespace: "st.agent.tech-master" }),
  Object.freeze({ id: "agent-director-butterfly", internalName: "BUTTERFLY", namespace: "st.agent.butterfly" }),
]);

export const CANONICAL_50_DIRECTOR_IDS = Object.freeze(
  CANONICAL_50_DIRECTORS.map((d) => d.id)
);

const CANONICAL_50_ID_SET = new Set(CANONICAL_50_DIRECTOR_IDS);

export const ALL_50_INTERNAL_NAMES = Object.freeze(
  CANONICAL_50_DIRECTORS.map((d) => d.internalName)
);

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export const INTERNAL_DIRECTOR_NAME_REGEX = new RegExp(
  `\\b(?:${ALL_50_INTERNAL_NAMES.map(escapeRegex).join("|")})\\b`,
  "i"
);

const SECRET_LIKE_RE =
  /(?:password|api[_ -]?key|bearer\s|vault:\/\/|opaque:\/\/|private[_ -]?key|access[_ -]?token|secret[_ -]?locator|refresh[_ -]?token|ghp_[a-zA-Z0-9]+|sk-[a-zA-Z0-9]+)/i;

export const GOVERNANCE_ROLES = Object.freeze({
  ECC: Object.freeze({
    responsibility: "establishes",
    scope: [
      "director_brain_template",
      "per_director_isolation",
      "unified_production_pipeline",
    ],
    runsDailyProduction: false,
  }),
  HERMES: Object.freeze({
    responsibility: "manages",
    scope: [
      "fleet_production_scheduling",
      "shared_quota_allocation",
      "performance_monitoring",
      "owner_escalations",
    ],
    canOverrideOwnerAuthority: false,
  }),
  DIRECTOR: Object.freeze({
    responsibility: "owns_brand_brain",
    scope: [
      "charter",
      "memory",
      "voice_and_style_rules",
      "commercial_profile",
      "six_platform_slots",
    ],
    isolatedFromOtherDirectors: true,
  }),
});

export const SPECIALIST_WORKER_MODES = Object.freeze([
  Object.freeze({
    id: "strategist",
    label: "Strategist",
    stages: Object.freeze(["RESEARCH"]),
    capabilities: Object.freeze(["topic.research", "continuity.planning"]),
    executionModel: "shared_worker_modes",
    requiresOwnerApproval: false,
  }),
  Object.freeze({
    id: "scriptwriter",
    label: "Scriptwriter",
    stages: Object.freeze(["SCRIPT"]),
    capabilities: Object.freeze(["document.structure", "narrative.writing"]),
    executionModel: "shared_worker_modes",
    requiresOwnerApproval: false,
  }),
  Object.freeze({
    id: "producer",
    label: "Producer",
    stages: Object.freeze(["CHARACTERS", "VISUALS", "ANIMATION", "VOICE", "MUSIC", "ASSEMBLY", "PACKAGE"]),
    capabilities: Object.freeze(["media.assembly", "character.continuity"]),
    executionModel: "shared_worker_modes",
    requiresOwnerApproval: false,
  }),
  Object.freeze({
    id: "quality_checker",
    label: "Quality Checker",
    stages: Object.freeze(["FFPROBE", "QC"]),
    capabilities: Object.freeze(["media.ffprobe", "metadata.validation", "loudness.qc"]),
    executionModel: "shared_worker_modes",
    requiresOwnerApproval: false,
  }),
  Object.freeze({
    id: "publisher",
    label: "Publisher",
    stages: Object.freeze(["OWNER_APPROVAL", "PUBLISHING"]),
    capabilities: Object.freeze(["publishing.dispatch", "receipt.verification"]),
    executionModel: "shared_worker_modes",
    requiresOwnerApproval: true,
  }),
  Object.freeze({
    id: "community_manager",
    label: "Community Manager",
    stages: Object.freeze([]),
    capabilities: Object.freeze(["audience.feedback.triage", "comment.policy.check"]),
    executionModel: "shared_worker_modes",
    requiresOwnerApproval: false,
  }),
  Object.freeze({
    id: "analyst",
    label: "Analyst",
    stages: Object.freeze(["ANALYTICS"]),
    capabilities: Object.freeze(["analytics.ingest", "performance.rollup"]),
    executionModel: "shared_worker_modes",
    requiresOwnerApproval: false,
  }),
]);

export const SPECIALIST_WORKER_MODE_IDS = Object.freeze(
  SPECIALIST_WORKER_MODES.map((m) => m.id)
);

export const REFERENCE_PILOT_DIRECTOR_ID = "agent-01";

export function isCanonicalDirectorId(directorId) {
  return typeof directorId === "string" && CANONICAL_50_ID_SET.has(directorId.trim());
}

export function brainError(code, httpStatus = 400) {
  const err = new Error(code);
  err.code = code;
  err.status = httpStatus;
  err.httpStatus = httpStatus;
  return err;
}

function isPlainObject(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function assertSafeValue(value, field) {
  if (value === null || value === undefined) return;
  if (typeof value === "string") {
    if (SECRET_LIKE_RE.test(value)) {
      throw brainError(`BRAIN_SECRET_REJECTED:${field}`, 422);
    }
    if (INTERNAL_DIRECTOR_NAME_REGEX.test(value)) {
      throw brainError(`BRAIN_INTERNAL_NAME_REJECTED:${field}`, 422);
    }
    return;
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      assertSafeValue(value[i], `${field}[${i}]`);
    }
    return;
  }
  if (typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      if (SECRET_LIKE_RE.test(k)) {
        throw brainError(`BRAIN_SECRET_REJECTED:${field}`, 422);
      }
      assertSafeValue(v, `${field}.${k}`);
    }
  }
}

function cleanText(value, field, { max = 500, fallback = null } = {}) {
  if (value === undefined || value === null || value === "") return fallback;
  if (typeof value !== "string") throw brainError(`BRAIN_FIELD_INVALID:${field}`, 400);
  const cleaned = value.trim().replace(/\s+/g, " ");
  if (cleaned.length > max) throw brainError(`BRAIN_FIELD_TOO_LONG:${field}`, 400);
  assertSafeValue(cleaned, field);
  return cleaned.length === 0 ? fallback : cleaned;
}

function cleanStringList(value, field, { maxItems = 25, maxLen = 120, fallback = [] } = {}) {
  if (value === undefined || value === null) return fallback;
  if (!Array.isArray(value) || value.length > maxItems) {
    throw brainError(`BRAIN_FIELD_INVALID:${field}`, 400);
  }
  const out = [];
  for (const item of value) {
    if (typeof item !== "string") throw brainError(`BRAIN_FIELD_INVALID:${field}`, 400);
    const cleaned = item.trim().replace(/\s+/g, " ");
    if (!cleaned || cleaned.length > maxLen) throw brainError(`BRAIN_FIELD_INVALID:${field}`, 400);
    assertSafeValue(cleaned, field);
    if (!out.includes(cleaned)) out.push(cleaned);
  }
  return out;
}

export function buildDefaultBrainPillars(directorId) {
  const isPilot = directorId === REFERENCE_PILOT_DIRECTOR_ID;
  return Object.freeze({
    charter: Object.freeze({
      niche: null,
      language: "en",
      targetAudience: null,
      visualStyle: null,
      narrativeStyle: null,
      ownerDecisionNote: isPilot
        ? "Reference pilot brain — niche & creative settings remain Owner-configured."
        : "Template-provisioned brain — niche & creative settings await Owner assignment.",
    }),
    memory: Object.freeze({
      worldContinuityRef: null,
      characterIds: Object.freeze([]),
      pastEpisodesCount: 0,
      performanceSignalsSummary: null,
      isolationScope: `director:${directorId}`,
    }),
    voiceAndStyleRules: Object.freeze({
      narrationTone: null,
      captionRules: Object.freeze([]),
      disclosureRules: Object.freeze([
        "Explicitly disclose sponsored, affiliate, or synthetic media where applicable.",
        "Never include internal production codenames in public scripts or captions.",
      ]),
    }),
    commercialProfile: Object.freeze({
      brandFit: null,
      exclusions: Object.freeze([]),
      offersSummary: null,
    }),
  });
}

export function buildSixPlatformSlots({
  socialAccounts = [],
  distributionProfiles = [],
  channel = null,
} = {}) {
  const socialByPlatform = new Map();
  for (const row of socialAccounts) {
    const plat = String(row?.platform ?? "").toLowerCase();
    if (plat) socialByPlatform.set(plat, row);
  }
  const profileByPlatform = new Map();
  for (const prof of distributionProfiles) {
    const plat = String(prof?.platform ?? "").toLowerCase();
    if (plat) profileByPlatform.set(plat, prof);
  }
  const ytAccount = socialByPlatform.get("youtube") ?? null;

  return Object.freeze(
    PUBLISHING_DESTINATIONS.map((destination) => {
      const def = DESTINATION_DEFINITIONS[destination];
      const ownAccount = socialByPlatform.get(destination) ?? null;
      const sharedOAuthAccount =
        destination === "youtube_shorts" && (!ownAccount || ownAccount.connectionStatus === "unconfigured")
          ? ytAccount
          : null;
      const effectiveAccount = ownAccount?.connectionStatus && ownAccount.connectionStatus !== "unconfigured"
        ? ownAccount
        : sharedOAuthAccount ?? ownAccount;
      const profile = profileByPlatform.get(destination) ?? null;

      return Object.freeze({
        destination,
        label: def.label,
        formats: def.formats,
        underlyingAccountPlatform: def.underlyingAccountPlatform,
        sharesOAuthWith: def.sharesOAuthWith,
        sharingYoutubeOAuth:
          destination === "youtube_shorts" &&
          Boolean(effectiveAccount) &&
          effectiveAccount === ytAccount,
        accountStatus: effectiveAccount?.connectionStatus ?? effectiveAccount?.connection_status ?? "unconfigured",
        distributionStatus: profile?.status ?? "not_configured",
        publicAccountName:
          profile?.accountRef ??
          effectiveAccount?.publicAccountName ??
          effectiveAccount?.public_account_name ??
          channel?.displayName ??
          null,
        lastVerifiedAt:
          effectiveAccount?.lastVerifiedAt ?? effectiveAccount?.last_verified_at ?? null,
      });
    })
  );
}

/**
 * Validate an Owner brain update payload (strict allowlist + Rule 15 & Rule 17).
 */
export function validateDirectorBrainInput(input) {
  if (!isPlainObject(input)) throw brainError("BRAIN_PAYLOAD_INVALID", 400);
  const allowedTop = new Set([
    "charter",
    "memory",
    "voiceAndStyleRules",
    "commercialProfile",
    "enabledWorkerModes",
    "status",
  ]);
  for (const key of Object.keys(input)) {
    if (!allowedTop.has(key)) throw brainError(`BRAIN_UNKNOWN_FIELD:${key}`, 400);
  }

  const out = {};
  if (input.charter !== undefined) {
    if (!isPlainObject(input.charter)) throw brainError("BRAIN_CHARTER_INVALID", 400);
    const allowedCharter = new Set(["niche", "language", "targetAudience", "visualStyle", "narrativeStyle", "ownerDecisionNote"]);
    for (const k of Object.keys(input.charter)) {
      if (!allowedCharter.has(k)) throw brainError(`BRAIN_UNKNOWN_FIELD:charter.${k}`, 400);
    }
    out.charter = {
      niche: cleanText(input.charter.niche, "charter.niche", { max: 200 }),
      language: cleanText(input.charter.language, "charter.language", { max: 40, fallback: "en" }),
      targetAudience: cleanText(input.charter.targetAudience, "charter.targetAudience", { max: 240 }),
      visualStyle: cleanText(input.charter.visualStyle, "charter.visualStyle", { max: 240 }),
      narrativeStyle: cleanText(input.charter.narrativeStyle, "charter.narrativeStyle", { max: 240 }),
      ownerDecisionNote: cleanText(input.charter.ownerDecisionNote, "charter.ownerDecisionNote", { max: 300 }),
    };
  }

  if (input.memory !== undefined) {
    if (!isPlainObject(input.memory)) throw brainError("BRAIN_MEMORY_INVALID", 400);
    const allowedMem = new Set(["worldContinuityRef", "characterIds", "pastEpisodesCount", "performanceSignalsSummary"]);
    for (const k of Object.keys(input.memory)) {
      if (!allowedMem.has(k)) throw brainError(`BRAIN_UNKNOWN_FIELD:memory.${k}`, 400);
    }
    const pastCount = input.memory.pastEpisodesCount === undefined
      ? 0
      : Number(input.memory.pastEpisodesCount);
    if (!Number.isInteger(pastCount) || pastCount < 0 || pastCount > 1_000_000) {
      throw brainError("BRAIN_FIELD_INVALID:memory.pastEpisodesCount", 400);
    }
    out.memory = {
      worldContinuityRef: cleanText(input.memory.worldContinuityRef, "memory.worldContinuityRef", { max: 160 }),
      characterIds: cleanStringList(input.memory.characterIds, "memory.characterIds", { maxItems: 50, maxLen: 80 }),
      pastEpisodesCount: pastCount,
      performanceSignalsSummary: cleanText(input.memory.performanceSignalsSummary, "memory.performanceSignalsSummary", { max: 400 }),
    };
  }

  if (input.voiceAndStyleRules !== undefined) {
    if (!isPlainObject(input.voiceAndStyleRules)) throw brainError("BRAIN_VOICE_RULES_INVALID", 400);
    const allowedVoice = new Set(["narrationTone", "captionRules", "disclosureRules"]);
    for (const k of Object.keys(input.voiceAndStyleRules)) {
      if (!allowedVoice.has(k)) throw brainError(`BRAIN_UNKNOWN_FIELD:voiceAndStyleRules.${k}`, 400);
    }
    out.voiceAndStyleRules = {
      narrationTone: cleanText(input.voiceAndStyleRules.narrationTone, "voiceAndStyleRules.narrationTone", { max: 240 }),
      captionRules: cleanStringList(input.voiceAndStyleRules.captionRules, "voiceAndStyleRules.captionRules", { maxItems: 20, maxLen: 200 }),
      disclosureRules: cleanStringList(input.voiceAndStyleRules.disclosureRules, "voiceAndStyleRules.disclosureRules", { maxItems: 20, maxLen: 240 }),
    };
  }

  if (input.commercialProfile !== undefined) {
    if (!isPlainObject(input.commercialProfile)) throw brainError("BRAIN_COMMERCIAL_INVALID", 400);
    const allowedComm = new Set(["brandFit", "exclusions", "offersSummary"]);
    for (const k of Object.keys(input.commercialProfile)) {
      if (!allowedComm.has(k)) throw brainError(`BRAIN_UNKNOWN_FIELD:commercialProfile.${k}`, 400);
    }
    out.commercialProfile = {
      brandFit: cleanText(input.commercialProfile.brandFit, "commercialProfile.brandFit", { max: 240 }),
      exclusions: cleanStringList(input.commercialProfile.exclusions, "commercialProfile.exclusions", { maxItems: 30, maxLen: 160 }),
      offersSummary: cleanText(input.commercialProfile.offersSummary, "commercialProfile.offersSummary", { max: 300 }),
    };
  }

  if (input.enabledWorkerModes !== undefined) {
    const modes = cleanStringList(input.enabledWorkerModes, "enabledWorkerModes", {
      maxItems: SPECIALIST_WORKER_MODE_IDS.length,
      maxLen: 40,
    });
    for (const mode of modes) {
      if (!SPECIALIST_WORKER_MODE_IDS.includes(mode)) {
        throw brainError(`BRAIN_WORKER_MODE_INVALID:${mode}`, 400);
      }
    }
    out.enabledWorkerModes = modes;
  }

  if (input.status !== undefined) {
    if (typeof input.status !== "string" || !["template_ready", "pilot_active", "configured", "paused"].includes(input.status)) {
      throw brainError("BRAIN_STATUS_INVALID", 400);
    }
    out.status = input.status;
  }

  return Object.freeze(out);
}

/**
 * Return the canonical ECC Director Brain Template + shared worker mode spec.
 */
export function buildDirectorBrainTemplate() {
  return Object.freeze({
    templateVersion: "1.0.0",
    governanceRoles: GOVERNANCE_ROLES,
    scaleModel: Object.freeze({
      maxDirectors: 50,
      destinationsPerDirector: PUBLISHING_DESTINATIONS.length,
      totalDestinationSlotsCapacity: 50 * PUBLISHING_DESTINATIONS.length,
      specialistRolesPerDirector: SPECIALIST_WORKER_MODES.length,
      maxLogicalRolesFleetWide: 50 * SPECIALIST_WORKER_MODES.length,
      executionModel: "shared_worker_modes",
      separateWorkerProcessesRequired: false,
      activePilotDirectorId: REFERENCE_PILOT_DIRECTOR_ID,
      templateInstantiationPolicy: "Adding or configuring any Director requires configuration only — no new code.",
    }),
    pillars: Object.freeze([
      "charter",
      "memory",
      "voiceAndStyleRules",
      "commercialProfile",
      "platformSlots",
    ]),
    specialistWorkerModes: SPECIALIST_WORKER_MODES,
    destinationsCatalog: PUBLISHING_DESTINATIONS.map((id) => DESTINATION_DEFINITIONS[id]),
  });
}

/**
 * Instantiate one Director Brand Brain (Rule 15/17 safe DTO — zero internal
 * codenames, zero secret locators, zero fabricated live connections).
 */
export function toSafeDirectorBrainDto({
  directorId,
  persistedRow = null,
  socialAccounts = [],
  distributionProfiles = [],
  channel = null,
} = {}) {
  if (!isCanonicalDirectorId(directorId)) {
    throw brainError("BRAIN_DIRECTOR_ID_INVALID", 400);
  }
  const defaults = buildDefaultBrainPillars(directorId);
  const parseJson = (val, fb) => {
    if (!val) return fb;
    if (typeof val === "object") return val;
    try {
      return JSON.parse(val);
    } catch {
      return fb;
    }
  };

  const storedCharter = parseJson(persistedRow?.charter, {});
  const storedMemory = parseJson(
    persistedRow?.memory_profile ?? persistedRow?.memoryProfile ?? persistedRow?.memory,
    {}
  );
  const storedVoice = parseJson(persistedRow?.voice_and_style_rules ?? persistedRow?.voiceAndStyleRules, {});
  const storedCommercial = parseJson(persistedRow?.commercial_profile ?? persistedRow?.commercialProfile, {});
  const storedModes = parseJson(
    persistedRow?.specialist_modes ??
      persistedRow?.specialistModes ??
      persistedRow?.enabled_worker_modes ??
      persistedRow?.enabledWorkerModes,
    null
  );

  const isPilot = directorId === REFERENCE_PILOT_DIRECTOR_ID;
  const slots = buildSixPlatformSlots({ socialAccounts, distributionProfiles, channel });

  return Object.freeze({
    directorId,
    templateVersion: persistedRow?.template_version ?? persistedRow?.templateVersion ?? "1.0.0",
    instantiationMode: isPilot ? "reference_pilot" : "template_config_only",
    referencePilot: isPilot,
    status: persistedRow?.status ?? (isPilot ? "pilot_active" : "template_ready"),
    executionModel: "shared_worker_modes",
    enabledWorkerModes: Array.isArray(storedModes) && storedModes.length > 0
      ? Object.freeze([...storedModes])
      : SPECIALIST_WORKER_MODE_IDS,
    charter: Object.freeze({
      ...defaults.charter,
      ...storedCharter,
      language: storedCharter.language ?? channel?.language ?? defaults.charter.language,
    }),
    memory: Object.freeze({
      ...defaults.memory,
      ...storedMemory,
      isolationScope: `director:${directorId}`,
    }),
    voiceAndStyleRules: Object.freeze({
      ...defaults.voiceAndStyleRules,
      ...storedVoice,
    }),
    commercialProfile: Object.freeze({
      ...defaults.commercialProfile,
      ...storedCommercial,
    }),
    platformSlots: slots,
    slotSummary: Object.freeze({
      totalSlots: slots.length,
      configuredSlots: slots.filter((s) => s.accountStatus !== "unconfigured" || s.distributionStatus !== "not_configured").length,
      connectedSlots: slots.filter((s) => s.accountStatus === "connected").length,
      liveEnabledSlots: slots.filter((s) => s.distributionStatus === "live_enabled").length,
    }),
    updatedAt: persistedRow?.updated_at ? new Date(persistedRow.updated_at).toISOString() : null,
  });
}
