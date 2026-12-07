/**
 * ST Production House — Canonical 6 Publishing Destinations Catalog.
 *
 * Every registered Director has 6 independently configurable publishing
 * destination slots (50 Directors x 6 = 300 configured-capable slots):
 *   1. instagram       — Reels
 *   2. facebook        — Reels & Video
 *   3. bilibili        — Videos & Shorts
 *   4. youtube         — Main Videos
 *   5. youtube_shorts  — Short-form Videos (may share the Director's own
 *                        `youtube` OAuth account without duplicating secrets)
 *   6. snapchat        — Spotlight & Shorts
 *
 * Engineering Contract (Rules 1-3, 16, 17):
 *   - 300 is configured capacity (50 Directors x 6 destinations), NEVER a claim
 *     of 300 connected accounts or operational integrations without evidence.
 *   - Unconfigured slots remain `unconfigured` / `not_configured` with null
 *     credentials until Owner OAuth configuration and verification occur.
 */

export const PUBLISHING_DESTINATIONS = Object.freeze([
  "instagram",
  "facebook",
  "bilibili",
  "youtube",
  "youtube_shorts",
  "snapchat",
]);

/** Underlying OAuth provider account domains (youtube_shorts can share youtube OAuth). */
export const ACCOUNT_PLATFORMS = Object.freeze([
  "instagram",
  "facebook",
  "youtube",
  "snapchat",
  "bilibili",
]);

export const DESTINATION_DEFINITIONS = Object.freeze({
  instagram: Object.freeze({
    id: "instagram",
    label: "Instagram Reels",
    shortLabel: "Instagram",
    formats: Object.freeze(["reels", "vertical"]),
    underlyingAccountPlatform: "instagram",
    sharesOAuthWith: null,
    complianceAuditKinds: Object.freeze(["meta_app_review_instagram"]),
  }),
  facebook: Object.freeze({
    id: "facebook",
    label: "Facebook Reels & Video",
    shortLabel: "Facebook",
    formats: Object.freeze(["reels", "longform", "vertical", "square"]),
    underlyingAccountPlatform: "facebook",
    sharesOAuthWith: null,
    complianceAuditKinds: Object.freeze(["meta_app_review_pages"]),
  }),
  bilibili: Object.freeze({
    id: "bilibili",
    label: "Bilibili Videos & Shorts",
    shortLabel: "Bilibili",
    formats: Object.freeze(["longform", "shorts", "vertical"]),
    underlyingAccountPlatform: "bilibili",
    sharesOAuthWith: null,
    complianceAuditKinds: Object.freeze(["bilibili_open_platform_review"]),
  }),
  youtube: Object.freeze({
    id: "youtube",
    label: "YouTube Main Videos",
    shortLabel: "YouTube",
    formats: Object.freeze(["longform", "square"]),
    underlyingAccountPlatform: "youtube",
    sharesOAuthWith: null,
    complianceAuditKinds: Object.freeze(["youtube_api_quota_audit"]),
  }),
  youtube_shorts: Object.freeze({
    id: "youtube_shorts",
    label: "YouTube Shorts",
    shortLabel: "YT Shorts",
    formats: Object.freeze(["shorts", "vertical", "reels"]),
    underlyingAccountPlatform: "youtube",
    sharesOAuthWith: "youtube",
    complianceAuditKinds: Object.freeze(["youtube_api_quota_audit"]),
  }),
  snapchat: Object.freeze({
    id: "snapchat",
    label: "Snapchat Spotlight & Shorts",
    shortLabel: "Snapchat",
    formats: Object.freeze(["spotlight", "shorts", "vertical"]),
    underlyingAccountPlatform: "snapchat",
    sharesOAuthWith: null,
    complianceAuditKinds: Object.freeze(["snapchat_public_profile_approval"]),
  }),
});

const DESTINATION_SET = new Set(PUBLISHING_DESTINATIONS);

/**
 * Normalize a destination string to its canonical 6-destination identifier.
 * Accepts legacy `"shorts"` as an alias for `"youtube_shorts"` during ledger/profile
 * migration without exposing `"shorts"` as a drifting canonical id.
 */
export function normalizePublishingDestination(raw) {
  if (typeof raw !== "string") return null;
  const cleaned = raw.trim().toLowerCase();
  if (cleaned === "shorts") return "youtube_shorts";
  return DESTINATION_SET.has(cleaned) ? cleaned : null;
}

export function isValidPublishingDestination(raw) {
  return normalizePublishingDestination(raw) !== null;
}

/**
 * Resolve the underlying OAuth/credential account platform for a destination.
 * `youtube_shorts` shares the Director's own `youtube` OAuth connection without
 * duplicating secrets or credentials across slots.
 */
export function resolveUnderlyingAccountPlatform(rawDestination) {
  const dest = normalizePublishingDestination(rawDestination);
  if (!dest) return null;
  return DESTINATION_DEFINITIONS[dest].underlyingAccountPlatform;
}

/**
 * Honest fleet destination capacity vs observed live/connected state (Rules 1-3, 16).
 */
export function summarizeFleetDestinationCapacity({
  registeredDirectors,
  directorCount,
  socialSlots = null,
  distributionProfiles = null,
  configuredSlots = 0,
  connectedSlots = 0,
  approvedPrivateSlots = 0,
  liveEnabledSlots = 0,
} = {}) {
  const directors = Math.max(
    0,
    Number(registeredDirectors ?? directorCount ?? 0) || 0
  );
  const perDirector = PUBLISHING_DESTINATIONS.length;
  const capacitySlots = directors * perDirector;

  let calcConfigured = Number(configuredSlots) || 0;
  let calcConnected = Number(connectedSlots) || 0;
  let calcApprovedPrivate = Number(approvedPrivateSlots) || 0;
  let calcLiveEnabled = Number(liveEnabledSlots) || 0;

  if (Array.isArray(socialSlots) || Array.isArray(distributionProfiles)) {
    const slotState = new Map();
    const ensureCell = (dirId, dest) => {
      const key = `${dirId}::${dest}`;
      let cell = slotState.get(key);
      if (!cell) {
        cell = { configured: false, connected: false, approvedPrivate: false, liveEnabled: false };
        slotState.set(key, cell);
      }
      return cell;
    };

    for (const row of socialSlots ?? []) {
      const dirId = row?.agentId ?? row?.agent_id ?? row?.directorId ?? row?.director_id;
      const dest = normalizePublishingDestination(row?.platform ?? row?.destination ?? "");
      if (!dirId || !dest) continue;
      const status = String(
        row?.connectionStatus ?? row?.connection_status ?? row?.status ?? "unconfigured"
      ).toLowerCase();
      const verified = Boolean(row?.verifiedAt ?? row?.verified_at ?? row?.lastVerifiedAt);
      const cell = ensureCell(dirId, dest);
      if (status !== "unconfigured" && status !== "not_configured") {
        cell.configured = true;
      }
      if (status === "connected" && verified) {
        cell.connected = true;
      }
    }

    for (const prof of distributionProfiles ?? []) {
      const dirId = prof?.directorId ?? prof?.director_id;
      const dest = normalizePublishingDestination(prof?.platform ?? prof?.destination ?? "");
      if (!dirId || !dest) continue;
      const status = String(prof?.status ?? "not_configured").toLowerCase();
      const cell = ensureCell(dirId, dest);
      if (status !== "not_configured" && status !== "unconfigured") {
        cell.configured = true;
      }
      if (status === "approved_private_only") {
        cell.approvedPrivate = true;
      } else if (status === "live_enabled") {
        cell.liveEnabled = true;
        cell.connected = true;
      }
    }

    calcConfigured = 0;
    calcConnected = 0;
    calcApprovedPrivate = 0;
    calcLiveEnabled = 0;
    for (const cell of slotState.values()) {
      if (cell.configured) calcConfigured += 1;
      if (cell.connected) calcConnected += 1;
      if (cell.approvedPrivate) calcApprovedPrivate += 1;
      if (cell.liveEnabled) calcLiveEnabled += 1;
    }
  }

  const configured = Math.max(0, Math.min(capacitySlots, calcConfigured));
  const connected = Math.max(0, Math.min(capacitySlots, calcConnected));
  const approvedPrivate = Math.max(0, Math.min(capacitySlots, calcApprovedPrivate));
  const liveEnabled = Math.max(0, Math.min(capacitySlots, calcLiveEnabled));
  return Object.freeze({
    destinationsPerDirector: perDirector,
    destinations: PUBLISHING_DESTINATIONS,
    registeredDirectors: directors,
    theoreticalMaxDirectors: 50,
    theoreticalMaxSlots: 50 * perDirector,
    configuredCapacitySlots: capacitySlots,
    configuredSlots: configured,
    unconfiguredSlots: Math.max(0, capacitySlots - configured),
    connectedSlots: connected,
    approvedPrivateSlots: approvedPrivate,
    liveEnabledSlots: liveEnabled,
    operationalClaimPolicy: "CAPACITY_ONLY_UNLESS_VERIFIED_EVIDENCE_PRESENT",
  });
}
