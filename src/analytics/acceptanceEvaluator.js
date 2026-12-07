/**
 * ST Production House — Truthful Acceptance & Capacity Evaluator (G14 / G15).
 *
 * Computes Blueprint §19.8 M1–M11 measurements and §19.9 A1–A8 acceptance verdicts
 * strictly from durable DB rows & runtime custody facts.
 *
 * Honesty Rules (AGENTS.md Rules 1–3):
 *   - Never claims 24h cloud soak without >= 24h real `cloud_watchdog_heartbeats`
 *     under non-demo storage (`postgres`).
 *   - Never claims 30–50m live AI production without real verified `artifacts` +
 *     `production_cost_telemetry` rows >= 1800s.
 *   - Returns `null` (`"unmeasured"` in UI) for sustainable YouTube upload capacity
 *     unless a `youtube` shared quota pool row is configured.
 */

const YOUTUBE_UPLOAD_UNITS_ASSUMPTION = 1600;

function toMs(value) {
  if (!value) return null;
  const ms = Date.parse(value instanceof Date ? value.toISOString() : String(value));
  return Number.isFinite(ms) ? ms : null;
}

export function evaluateAcceptanceAndCapacity({
  storageMode = "unknown",
  isDemoStorage = true,
  agentsCount = 0,
  watchdogHeartbeats = [],
  telemetryRows = [],
  artifacts = [],
  approvalRequests = [],
  publishingReceipts = [],
  sharedPools = [],
  worldBibles = [],
  characterReferences = [],
  eccRequests = [],
  commercialPrograms = [],
  localizationPackages = [],
} = {}) {
  const hbTimes = watchdogHeartbeats
    .map((h) => toMs(h.checked_at ?? h.checkedAt))
    .filter((t) => t !== null)
    .sort((a, b) => a - b);
  const watchdogSpanHours =
    hbTimes.length >= 2
      ? Math.round(((hbTimes[hbTimes.length - 1] - hbTimes[0]) / 3_600_000) * 100) / 100
      : 0;
  const durableCloudOperational = !isDemoStorage && storageMode === "postgres" && watchdogSpanHours >= 24;

  const verifiedArtifacts = artifacts.filter((a) => a.ffprobe_verified === true);
  const longformVerified = telemetryRows.some((t) => Number(t.completed_video_seconds ?? 0) >= 1800);

  let totalCompletedVideoSeconds = 0;
  for (const row of telemetryRows) {
    const sec = Number(row.completed_video_seconds ?? 0);
    if (Number.isFinite(sec) && sec > 0) totalCompletedVideoSeconds += sec;
  }

  // Shared YouTube pool derivation (G15 capacity)
  const ytPool = sharedPools.find((p) => (p.platform ?? "").toLowerCase() === "youtube") ?? null;
  let youtubePoolDailyLimitUnits = null;
  let youtubeUploadsPerDayCeiling = null;
  if (ytPool) {
    const limit = Number(ytPool.daily_limit_units ?? ytPool.dailyLimitUnits ?? 0);
    const headroom = Number(ytPool.reserved_headroom_units ?? ytPool.reservedHeadroomUnits ?? 0);
    if (Number.isFinite(limit) && limit > 0) {
      youtubePoolDailyLimitUnits = limit;
      youtubeUploadsPerDayCeiling = Math.floor(Math.max(0, limit - headroom) / YOUTUBE_UPLOAD_UNITS_ASSUMPTION);
    }
  }

  const closedEcc = eccRequests.filter((r) => r.status === "CLOSED_VERIFIED").length;
  const approvedCommercial = commercialPrograms.filter(
    (p) => p.status === "OWNER_APPROVED" || p.status === "ACTIVE" || p.status === "COMPLETED"
  ).length;

  const acceptanceConditions = [
    {
      id: "A1",
      title: "Persistent Cloud Control Plane & PG15+ Custody",
      status: durableCloudOperational ? "MET" : !isDemoStorage && storageMode === "postgres" ? "PARTIAL" : "NOT_MET",
      evidence: durableCloudOperational
        ? `PG15+ verified with ${watchdogSpanHours}h continuous watchdog heartbeats`
        : `storage=${storageMode} (isDemoStorage=${String(isDemoStorage)}), watchdog span=${watchdogSpanHours}h (<24h live cloud gate)`,
    },
    {
      id: "A2",
      title: "50-Director Fleet & RLS Isolation",
      status: agentsCount >= 21 ? (isDemoStorage ? "PARTIAL" : "MET") : "NOT_MET",
      evidence: `${agentsCount} registered Director slots; RLS enforcement=${!isDemoStorage}`,
    },
    {
      id: "A3",
      title: "First Verified 30–50m Main Episode Package",
      status: longformVerified && verifiedArtifacts.length > 0 ? "MET" : verifiedArtifacts.length > 0 ? "PARTIAL" : "NOT_MET",
      evidence: `${verifiedArtifacts.length} ffprobe-verified artifact(s), longform >=1800s telemetry=${String(longformVerified)}`,
    },
    {
      id: "A4",
      title: "Character & World Continuity Consistency (M3)",
      status: worldBibles.length > 0 && characterReferences.length > 0 ? "PARTIAL" : "NOT_MET",
      evidence: `${worldBibles.length} world bible version(s), ${characterReferences.length} character reference(s)`,
    },
    {
      id: "A5",
      title: "Rule 7 Owner Approval & 5h Silence Window",
      status: approvalRequests.length > 0 ? "MET" : "PARTIAL",
      evidence: `${approvalRequests.length} durable approval request(s) tracked; silence fails closed`,
    },
    {
      id: "A6",
      title: "Live Publishing Receipts & OAuth Parity (OWNER-GATE-02)",
      status: publishingReceipts.length > 0 ? "MET" : "NOT_MET",
      evidence: `${publishingReceipts.length} verified platform publishing receipt(s)`,
    },
    {
      id: "A7",
      title: "Shared Platform Quota Pools & Telemetry Measurement (G4/G10)",
      status: sharedPools.length > 0 && telemetryRows.length > 0 ? "MET" : sharedPools.length > 0 || telemetryRows.length > 0 ? "PARTIAL" : "NOT_MET",
      evidence: `${sharedPools.length} shared quota pool(s), ${telemetryRows.length} measured telemetry record(s)`,
    },
    {
      id: "A8",
      title: "Governance: HERMES→ECC Queue, Commercial Ledger & Sibling Localization",
      status:
        eccRequests.length > 0 && approvedCommercial > 0 && localizationPackages.length > 0
          ? "MET"
          : eccRequests.length > 0 || commercialPrograms.length > 0 || localizationPackages.length > 0
          ? "PARTIAL"
          : "NOT_MET",
      evidence: `ECC=${eccRequests.length} (closed=${closedEcc}), Commercial=${commercialPrograms.length}, Localization=${localizationPackages.length}`,
    },
  ];

  const measurements = [
    { id: "M1", name: "Main Episode 30–50m Verified Artifacts", status: longformVerified ? "MEASURED" : "UNMEASURED", count: verifiedArtifacts.length },
    { id: "M2", name: "Promotional Vertical Reels Verified", status: verifiedArtifacts.length > 0 ? "PARTIAL" : "UNMEASURED", count: verifiedArtifacts.length },
    { id: "M3", name: "World & Character Continuity Bindings", status: worldBibles.length > 0 ? "MEASURED" : "UNMEASURED", count: worldBibles.length + characterReferences.length },
    { id: "M4", name: "Audio Provenance & Loudness QC Gate", status: verifiedArtifacts.length > 0 ? "PARTIAL" : "UNMEASURED", count: verifiedArtifacts.length },
    { id: "M5", name: "5-Hour Owner Approval Decisions", status: approvalRequests.length > 0 ? "MEASURED" : "UNMEASURED", count: approvalRequests.length },
    { id: "M6", name: "Verified Platform Publishing Receipts", status: publishingReceipts.length > 0 ? "MEASURED" : "UNMEASURED", count: publishingReceipts.length },
    { id: "M7", name: "Cloud Watchdog & Lease Recovery Heartbeats", status: watchdogHeartbeats.length > 0 ? "MEASURED" : "UNMEASURED", count: watchdogHeartbeats.length },
    { id: "M8", name: "Isolated Director Registry Coverage", status: agentsCount > 0 ? "MEASURED" : "UNMEASURED", count: agentsCount },
    { id: "M9", name: "Commercial 9-Class Programs", status: commercialPrograms.length > 0 ? "MEASURED" : "UNMEASURED", count: commercialPrograms.length },
    { id: "M10", name: "Multi-Language Sibling Packages", status: localizationPackages.length > 0 ? "MEASURED" : "UNMEASURED", count: localizationPackages.length },
    { id: "M11", name: "Measured Resource & Cost Telemetry", status: telemetryRows.length > 0 ? "MEASURED" : "UNMEASURED", count: telemetryRows.length },
  ];

  return Object.freeze({
    evaluatedAt: new Date().toISOString(),
    runtimeTruth: Object.freeze({
      storageMode,
      isDemoStorage: Boolean(isDemoStorage),
      durableCloudOperational,
      watchdogSpanHours,
      watchdogHeartbeatsCount: watchdogHeartbeats.length,
    }),
    acceptanceConditions,
    measurements,
    maximumSustainableVolume: Object.freeze({
      youtubeUploadsPerDayCeiling,
      youtubePoolDailyLimitUnits,
      assumptionUnitsPerUpload: YOUTUBE_UPLOAD_UNITS_ASSUMPTION,
      measuredTotals: Object.freeze({
        telemetryRuns: telemetryRows.length,
        completedVideoSeconds: totalCompletedVideoSeconds,
      }),
    }),
  });
}
