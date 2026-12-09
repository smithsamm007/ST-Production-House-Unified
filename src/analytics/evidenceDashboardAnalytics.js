/**
 * ST Production House — Evidence-Ledger Owner Dashboard Analytics
 *
 * Derives all four Owner Command Center charts + Director × Platform status
 * matrix strictly from durable evidence-ledger events and database records:
 *   1. Pipeline status per Director (7 stages, stuck detection)
 *   2. Publishing receipts over time (strictly verified platform receipts only)
 *   3. Approval queue (request age + 5-hour Owner silence window state)
 *   4. Quota & cost (shared YouTube API pool + free-tier providers + telemetry)
 *   5. Director × Platform publishing status matrix
 *
 * Engineering Contract compliance:
 *   - Rule 1 & 2: Never fabricates receipts, stage progress, latencies, or costs.
 *   - Rule 7: Live publishing counts only verified receipts.
 *   - Rule 15: Internal agent codenames (e.g. agents.name) NEVER serialize;
 *              Directors are identified by safe channel displayName + agentId.
 *   - Rule 17: Safe allowlisted DTOs only; zero secret material or locators.
 */

import {
  PUBLISHING_DESTINATIONS,
  normalizePublishingDestination,
  summarizeFleetDestinationCapacity,
} from "../publishing/destinationCatalog.js";

export const FIVE_HOURS_MS = 5 * 60 * 60 * 1000;

export const PIPELINE_STAGES_ORDER = Object.freeze([
  "script",
  "voice",
  "visuals",
  "render",
  "qc",
  "awaiting_approval",
  "published",
]);

export const MATRIX_PLATFORMS = PUBLISHING_DESTINATIONS;

const TERMINAL_APPROVAL_STATUSES = new Set([
  "OWNER_APPROVED",
  "OWNER_REJECTED",
  "CHANGES_REQUESTED",
  "HERMES_APPROVED",
  "HERMES_REJECTED",
  "SUPERSEDED",
  "WITHDRAWN",
]);

const WAITING_APPROVAL_STATUSES = new Set([
  "PENDING_NOTIFICATION",
  "AWAITING_OWNER",
  "ESCALATED_PAUSED",
]);

function toIso(value) {
  if (value === null || value === undefined || value === "") return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  }
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

function toMs(value) {
  const iso = toIso(value);
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

function safeJson(value, fallback = {}) {
  if (value === null || value === undefined) return fallback;
  if (typeof value === "object") return value;
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === "object" ? parsed : fallback;
    } catch {
      return fallback;
    }
  }
  return fallback;
}

function nonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

function nonNegativeNumber(value) {
  if (value === null || value === undefined || value === "") return null;
  const num = Number(value);
  return Number.isFinite(num) && num >= 0 ? num : null;
}

function isYoutubeProvider(provider) {
  return typeof provider === "string" && /youtube/i.test(provider);
}

/** Map raw pipeline/evidence stage names into the 7 canonical dashboard buckets. */
export function mapStageToPipelineBucket(rawStage) {
  const normalized = typeof rawStage === "string" ? rawStage.trim().toLowerCase() : "";
  switch (normalized) {
    case "story":
    case "script":
    case "research":
    case "planned":
    case "in_production":
      return "script";
    case "audio":
    case "voice":
    case "tts":
    case "narration":
      return "voice";
    case "visual":
    case "visuals":
    case "motion":
    case "characters":
    case "storyboard":
      return "visuals";
    case "assembly":
    case "render":
    case "rendering":
    case "thumbnail":
    case "packaging":
    case "reels":
      return "render";
    case "qc":
    case "media_verification":
    case "media_qc":
    case "loudness_qc":
    case "complete":
      return "qc";
    case "review":
    case "awaiting_approval":
    case "owner_approval":
    case "approval":
      return "awaiting_approval";
    case "published":
    case "platform_publish":
      return "published";
    default:
      return null;
  }
}

function emptyStageCounts() {
  return {
    script: 0,
    voice: 0,
    visuals: 0,
    render: 0,
    qc: 0,
    awaiting_approval: 0,
    published: 0,
  };
}

function isVerifiedPlatformReceipt(candidate) {
  if (!candidate || typeof candidate !== "object") return false;
  return Boolean(
    nonEmptyString(candidate.platformPostId ?? candidate.platform_post_id) &&
    nonEmptyString(candidate.platformUrl ?? candidate.platform_url) &&
    nonEmptyString(candidate.providerResponseSha256 ?? candidate.provider_response_sha256)
  );
}

/**
 * Pure deterministic analytics builder over real DB + evidence-ledger rows.
 * All returned labels respect Rule 15 (no internal agent codenames) and Rule 17.
 */
export function buildEvidenceDashboardAnalytics({
  ownerId = null,
  now = new Date(),
  agents = [],
  channels = [],
  releases = [],
  pipelineEvents = [],
  evidenceEvents = [],
  approvals = [],
  publishingRequests = [],
  publishingReceipts = [],
  artifacts = [],
  quotaLimits = [],
  telemetryRows = [],
  youtubeAccounts = [],
  socialAccounts = [],
  socialAccountSlots = [],
  distributionProfiles = [],
  publishDestinations = [],
  directorCapabilities = [],
  availability = {},
} = {}) {
  const nowIso = toIso(now) ?? new Date().toISOString();
  const nowMs = Date.parse(nowIso);

  // Build safe Director directory (Rule 15: public displayName / channelSlug / agentId only).
  const channelsById = new Map();
  const channelsByAgentId = new Map();
  for (const ch of channels) {
    if (!ch || typeof ch.id !== "string") continue;
    channelsById.set(ch.id, ch);
    if (typeof ch.agentId === "string" && !channelsByAgentId.has(ch.agentId)) {
      channelsByAgentId.set(ch.agentId, ch);
    }
    if (typeof ch.agent_id === "string" && !channelsByAgentId.has(ch.agent_id)) {
      channelsByAgentId.set(ch.agent_id, {
        ...ch,
        agentId: ch.agent_id,
        displayName: ch.displayName ?? ch.display_name,
      });
    }
  }

  const agentsById = new Map();
  for (const agent of agents) {
    if (!agent || typeof agent.id !== "string") continue;
    agentsById.set(agent.id, {
      id: agent.id,
      enabled: agent.enabled !== false,
    });
  }

  const capabilityByDirector = new Map();
  for (const row of directorCapabilities) {
    const id = row?.directorId ?? row?.director_id ?? row?.agentId ?? row?.agent_id;
    if (typeof id === "string") {
      capabilityByDirector.set(id, String(row.operationalStatus ?? row.operational_status ?? "ACTIVE").toUpperCase());
    }
  }

  const getDirectorLabel = (directorId) => {
    const ch = channelsByAgentId.get(directorId);
    if (ch && nonEmptyString(ch.displayName ?? ch.display_name)) {
      return String(ch.displayName ?? ch.display_name).trim();
    }
    return directorId ? `Director ${directorId}` : "Unassigned";
  };

  // Owner-scope evidence events carefully when ownerId is known.
  const ownedReleaseIds = new Set(releases.map((r) => r.id).filter(Boolean));
  const ownedAgentIds = new Set([
    ...agentsById.keys(),
    ...channelsByAgentId.keys(),
  ]);

  const ownerScopedEvidence = evidenceEvents.filter((ev) => {
    if (!ev || typeof ev !== "object") return false;
    const payload = safeJson(ev.payload, {});
    if (!ownerId) return true;
    if (typeof payload.ownerId === "string") return payload.ownerId === ownerId;
    if (typeof ev.subjectId === "string" && ownedReleaseIds.has(ev.subjectId)) return true;
    if (typeof payload.agentId === "string" && ownedAgentIds.has(payload.agentId)) return true;
    if (typeof payload.directorId === "string" && ownedAgentIds.has(payload.directorId)) return true;
    return ownedReleaseIds.size === 0 && approvals.length === 0;
  });

  // Artifacts & release mapping for linking publishing_requests -> releases -> directors.
  const releaseById = new Map();
  for (const rel of releases) {
    if (!rel?.id) continue;
    const channelId = rel.channelId ?? rel.channel_id ?? null;
    const ch = channelId ? channelsById.get(channelId) : null;
    const agentId = rel.agentId ?? rel.agent_id ?? ch?.agentId ?? ch?.agent_id ?? null;
    releaseById.set(rel.id, {
      id: rel.id,
      channelId,
      agentId,
      title: rel.title ?? "Untitled release",
      status: rel.status ?? "planned",
      createdAt: toIso(rel.createdAt ?? rel.created_at),
    });
  }

  const releaseIdByArtifactId = new Map();
  for (const art of artifacts) {
    const relId = art?.releaseId ?? art?.release_id ?? null;
    if (art?.id && relId) releaseIdByArtifactId.set(art.id, relId);
  }

  const requestById = new Map();
  for (const reqRow of publishingRequests) {
    if (reqRow?.id) requestById.set(reqRow.id, reqRow);
  }

  // -------------------------------------------------------------------------
  // 1. Collect VERIFIED platform receipts (Rule 2: never count without receipt)
  // -------------------------------------------------------------------------
  const verifiedReceipts = [];
  const seenReceiptKeys = new Set();
  const publishedReleaseIds = new Set();
  let unreceiptedAttemptCount = 0;

  for (const ev of ownerScopedEvidence) {
    const payload = safeJson(ev.payload, {});
    if (ev.kind === "platform_publish") {
      if (isVerifiedPlatformReceipt(payload)) {
        const postId = String(payload.platformPostId).trim();
        const sha = String(payload.providerResponseSha256).trim();
        const dedupeKey = `${postId}::${sha}`;
        const occurredAt = toIso(ev.occurredAt ?? ev.occurred_at) ?? nowIso;
        const releaseId = typeof ev.subjectId === "string" ? ev.subjectId : null;
        const rel = releaseId ? releaseById.get(releaseId) : null;
        const directorId =
          nonEmptyString(payload.agentId ?? payload.directorId) ??
          rel?.agentId ??
          null;
        if (releaseId) publishedReleaseIds.add(releaseId);
        if (!seenReceiptKeys.has(dedupeKey) && directorId) {
          seenReceiptKeys.add(dedupeKey);
          verifiedReceipts.push({
            id: ev.id ?? dedupeKey,
            directorId,
            releaseId,
            platform:
              normalizePublishingDestination(payload.destination ?? payload.platform) ??
              nonEmptyString(payload.destination ?? payload.platform) ??
              "youtube",
            platformPostId: postId,
            platformUrl: String(payload.platformUrl).trim(),
            providerResponseSha256: sha,
            mode: nonEmptyString(payload.mode) ?? "private",
            occurredAt,
            day: occurredAt.slice(0, 10),
            source: "evidence_ledger",
          });
        }
      } else {
        unreceiptedAttemptCount += 1;
      }
    }
  }

  for (const rc of publishingReceipts) {
    if (!isVerifiedPlatformReceipt(rc)) {
      unreceiptedAttemptCount += 1;
      continue;
    }
    const postId = String(rc.platformPostId ?? rc.platform_post_id).trim();
    const url = String(rc.platformUrl ?? rc.platform_url).trim();
    const sha = String(rc.providerResponseSha256 ?? rc.provider_response_sha256).trim();
    const dedupeKey = `${postId}::${sha}`;
    const reqId = rc.publishingRequestId ?? rc.publishing_request_id ?? null;
    const pubReq = reqId ? requestById.get(reqId) : null;
    const artifactId = pubReq?.artifactId ?? pubReq?.artifact_id ?? null;
    const releaseId = artifactId ? releaseIdByArtifactId.get(artifactId) ?? null : null;
    const rel = releaseId ? releaseById.get(releaseId) : null;
    const directorId = rel?.agentId ?? pubReq?.directorId ?? pubReq?.agent_id ?? pubReq?.agentId ?? null;
    if (releaseId) publishedReleaseIds.add(releaseId);
    if (!seenReceiptKeys.has(dedupeKey) && directorId) {
      seenReceiptKeys.add(dedupeKey);
      const receivedAt = toIso(rc.receivedAt ?? rc.received_at ?? pubReq?.createdAt ?? pubReq?.created_at) ?? nowIso;
      verifiedReceipts.push({
        id: rc.id ?? dedupeKey,
        directorId,
        releaseId,
        platform:
          normalizePublishingDestination(pubReq?.destination) ??
          nonEmptyString(pubReq?.destination) ??
          "youtube",
        platformPostId: postId,
        platformUrl: url,
        providerResponseSha256: sha,
        mode: nonEmptyString(pubReq?.mode) ?? "private",
        occurredAt: receivedAt,
        day: receivedAt.slice(0, 10),
        source: "publishing_receipts",
      });
    }
  }

  for (const reqRow of publishingRequests) {
    const reqStatus = String(reqRow?.status ?? "").toLowerCase();
    const hasReceipt = publishingReceipts.some(
      (r) => (r.publishingRequestId ?? r.publishing_request_id) === reqRow.id && isVerifiedPlatformReceipt(r)
    );
    if (!hasReceipt && (reqStatus === "failed" || reqStatus === "rejected")) {
      unreceiptedAttemptCount += 1;
    }
  }

  // Group receipts into Chart 2: daily series per Director.
  const daySet = new Set();
  const receiptsByDirectorDay = new Map();
  const receiptCountByDirectorPlatform = new Map();

  for (const r of verifiedReceipts) {
    daySet.add(r.day);
    if (!receiptsByDirectorDay.has(r.directorId)) {
      receiptsByDirectorDay.set(r.directorId, new Map());
    }
    const dayMap = receiptsByDirectorDay.get(r.directorId);
    dayMap.set(r.day, (dayMap.get(r.day) ?? 0) + 1);

    const pKey = `${r.directorId}::${r.platform.toLowerCase()}`;
    receiptCountByDirectorPlatform.set(pKey, (receiptCountByDirectorPlatform.get(pKey) ?? 0) + 1);
  }

  const sortedDays = [...daySet].sort();
  // Build continuous calendar day axis between first & last receipt day (bounded to 60 days).
  let receiptDays = sortedDays;
  if (sortedDays.length >= 2) {
    const startMs = Date.parse(`${sortedDays[0]}T00:00:00.000Z`);
    const endMs = Date.parse(`${sortedDays[sortedDays.length - 1]}T00:00:00.000Z`);
    const spanDays = Math.round((endMs - startMs) / 86_400_000) + 1;
    if (spanDays > 1 && spanDays <= 60) {
      const continuous = [];
      for (let i = 0; i < spanDays; i += 1) {
        continuous.push(new Date(startMs + i * 86_400_000).toISOString().slice(0, 10));
      }
      receiptDays = continuous;
    }
  }

  const receiptSeries = [...receiptsByDirectorDay.entries()]
    .map(([directorId, dayMap]) => {
      let cumulative = 0;
      const points = receiptDays.map((date) => {
        const count = dayMap.get(date) ?? 0;
        cumulative += count;
        return { date, count, cumulative };
      });
      return {
        directorId,
        displayLabel: getDirectorLabel(directorId),
        totalReceipts: cumulative,
        points,
      };
    })
    .sort((a, b) => b.totalReceipts - a.totalReceipts || a.directorId.localeCompare(b.directorId));

  // -------------------------------------------------------------------------
  // 2. Approval Queue (Chart 3: Age + 5-hour window status)
  // -------------------------------------------------------------------------
  const awaitingApprovalDirectors = new Set();
  const waitingApprovals = [];
  const decidedApprovals = [];

  for (const row of approvals) {
    if (!row || typeof row !== "object") continue;
    const status = String(row.status ?? "PENDING_NOTIFICATION").toUpperCase();
    const directorId = nonEmptyString(row.directorId ?? row.director_id) ?? "unknown";
    const createdAt = toIso(row.createdAt ?? row.created_at);
    const notifiedAt = toIso(row.notifiedAt ?? row.notified_at);
    const createdMs = toMs(createdAt);
    const notifiedMs = toMs(notifiedAt);
    const rawDeadlineAt = toIso(row.deadlineAt ?? row.deadline_at);
    const deadlineMs =
      toMs(rawDeadlineAt) ??
      (notifiedMs !== null ? notifiedMs + FIVE_HOURS_MS : null);
    const deadlineAt = deadlineMs !== null ? new Date(deadlineMs).toISOString() : null;

    const isTerminal = TERMINAL_APPROVAL_STATUSES.has(status);
    const isWaiting = WAITING_APPROVAL_STATUSES.has(status) || (!isTerminal && !row.ownerResponseAt && !row.hermesDecidedAt);

    let windowStatus = "pending_notification";
    if (isTerminal) {
      windowStatus = "decided";
    } else if (status === "PENDING_NOTIFICATION" || notifiedMs === null || deadlineMs === null) {
      windowStatus = "pending_notification";
    } else if (nowMs < deadlineMs) {
      windowStatus = "within_5h_window";
    } else {
      windowStatus = "window_expired";
    }

    const ageMs = createdMs !== null ? Math.max(0, nowMs - createdMs) : null;
    const elapsedInWindowMs =
      notifiedMs !== null
        ? Math.max(0, Math.min(FIVE_HOURS_MS, nowMs - notifiedMs))
        : 0;
    const remainingWindowMs =
      !isTerminal && deadlineMs !== null && deadlineMs > nowMs
        ? deadlineMs - nowMs
        : 0;
    const overdueWindowMs =
      !isTerminal && deadlineMs !== null && nowMs >= deadlineMs
        ? nowMs - deadlineMs
        : 0;
    const windowProgressPct =
      notifiedMs !== null && deadlineMs !== null
        ? Math.min(100, Math.max(0, Math.round(((nowMs - notifiedMs) / FIVE_HOURS_MS) * 1000) / 10))
        : 0;

    const item = {
      approvalId: row.approvalId ?? row.id,
      directorId,
      displayLabel: getDirectorLabel(directorId),
      packageId: nonEmptyString(row.packageId ?? row.package_id),
      status,
      destinations: Array.isArray(row.destinations) ? row.destinations.filter((d) => typeof d === "string") : [],
      artifactSha256Prefix: nonEmptyString(row.artifactSha256 ?? row.artifact_sha256)?.slice(0, 12) ?? null,
      createdAt,
      notifiedAt,
      deadlineAt,
      ageMs,
      windowDurationMs: FIVE_HOURS_MS,
      elapsedInWindowMs,
      remainingWindowMs,
      overdueWindowMs,
      windowProgressPct,
      windowStatus,
      hermesDecision: nonEmptyString(row.hermesDecision ?? row.hermes_decision),
      publishingAuthorized: row.publishingAuthorized === true || row.publishing_authorized === true,
    };

    if (isWaiting) {
      waitingApprovals.push(item);
      awaitingApprovalDirectors.add(directorId);
    } else {
      decidedApprovals.push(item);
    }
  }

  waitingApprovals.sort((a, b) => (b.ageMs ?? 0) - (a.ageMs ?? 0));
  decidedApprovals.sort((a, b) => (toMs(b.createdAt) ?? 0) - (toMs(a.createdAt) ?? 0));

  const approvalSummary = {
    waitingCount: waitingApprovals.length,
    pendingNotificationCount: waitingApprovals.filter((i) => i.windowStatus === "pending_notification").length,
    withinWindowCount: waitingApprovals.filter((i) => i.windowStatus === "within_5h_window").length,
    windowExpiredCount: waitingApprovals.filter((i) => i.windowStatus === "window_expired").length,
    decidedCount: decidedApprovals.length,
    oldestWaitingAgeMs: waitingApprovals.length > 0 ? waitingApprovals[0].ageMs : null,
  };

  // -------------------------------------------------------------------------
  // 3. Pipeline Status per Director (Chart 1)
  // -------------------------------------------------------------------------
  // Index latest pipeline_events and evidence_events per release/subjectId.
  const latestEventByRelease = new Map();
  const stuckInfoByRelease = new Map();

  const recordStageObservation = (releaseId, { stage, status, tsMs, errorCode = null, source = "evidence" }) => {
    if (!releaseId) return;
    const bucket = mapStageToPipelineBucket(stage);
    if (!bucket) return;
    const prev = latestEventByRelease.get(releaseId);
    if (!prev || (tsMs ?? 0) >= (prev.tsMs ?? 0)) {
      latestEventByRelease.set(releaseId, { bucket, stage, status, tsMs: tsMs ?? 0, errorCode, source });
    }
    if (status === "failed" || status === "waiting") {
      stuckInfoByRelease.set(releaseId, { bucket, stage, status, errorCode: errorCode ?? status });
    } else if (status === "succeeded" || status === "completed") {
      const existingStuck = stuckInfoByRelease.get(releaseId);
      if (existingStuck && existingStuck.bucket === bucket) {
        stuckInfoByRelease.delete(releaseId);
      }
    }
  };

  for (const pe of pipelineEvents) {
    if (!pe || typeof pe !== "object") continue;
    const releaseId = pe.releaseId ?? pe.release_id;
    const detail = safeJson(pe.detail, {});
    const isWaiting = detail.waiting === true;
    const normalizedStatus = isWaiting ? "waiting" : String(pe.status ?? "started").toLowerCase();
    recordStageObservation(releaseId, {
      stage: pe.stage,
      status: normalizedStatus,
      tsMs: toMs(pe.createdAt ?? pe.created_at),
      errorCode: nonEmptyString(detail.errorCode),
      source: "pipeline_events",
    });
  }

  // Track releases surfaced solely through evidence_events when releases table is empty or partial.
  const evidenceOnlyReleaseMeta = new Map();
  for (const ev of ownerScopedEvidence) {
    const payload = safeJson(ev.payload, {});
    const subjectId = typeof ev.subjectId === "string" ? ev.subjectId : null;
    const tsMs = toMs(ev.occurredAt ?? ev.occurred_at);

    if (
      ev.kind === "pipeline_stage_succeeded" ||
      ev.kind === "pipeline_stage_failed" ||
      ev.kind === "pipeline_stage_waiting" ||
      ev.kind === "pipeline_completed" ||
      ev.kind === "media_verification" ||
      ev.kind === "platform_publish"
    ) {
      const dirId = nonEmptyString(payload.agentId ?? payload.directorId);
      if (subjectId && !releaseById.has(subjectId) && dirId) {
        evidenceOnlyReleaseMeta.set(subjectId, {
          id: subjectId,
          agentId: dirId,
          status: ev.kind === "platform_publish" ? "published" : ev.kind === "pipeline_completed" ? "review" : "in_production",
        });
      }
      if (ev.kind === "pipeline_stage_succeeded") {
        recordStageObservation(subjectId, { stage: payload.stage, status: "succeeded", tsMs, source: "evidence" });
      } else if (ev.kind === "pipeline_stage_failed") {
        recordStageObservation(subjectId, { stage: payload.stage, status: "failed", tsMs, errorCode: nonEmptyString(payload.errorCode), source: "evidence" });
      } else if (ev.kind === "pipeline_stage_waiting") {
        recordStageObservation(subjectId, { stage: payload.stage, status: "waiting", tsMs, errorCode: nonEmptyString(payload.errorCode), source: "evidence" });
      } else if (ev.kind === "pipeline_completed") {
        recordStageObservation(subjectId, { stage: "qc", status: "completed", tsMs, source: "evidence" });
      } else if (ev.kind === "media_verification") {
        recordStageObservation(subjectId, { stage: "qc", status: payload.ffprobeVerified === true ? "succeeded" : "failed", tsMs, source: "evidence" });
      } else if (ev.kind === "platform_publish" && isVerifiedPlatformReceipt(payload)) {
        recordStageObservation(subjectId, { stage: "published", status: "succeeded", tsMs, source: "evidence" });
      }
    }
  }

  const pipelineMap = new Map();
  const ensureDirectorPipeline = (directorId) => {
    if (!pipelineMap.has(directorId)) {
      pipelineMap.set(directorId, {
        directorId,
        displayLabel: getDirectorLabel(directorId),
        channelSlug: channelsByAgentId.get(directorId)?.slug ?? null,
        hasChannel: channelsByAgentId.has(directorId),
        enabled: agentsById.get(directorId)?.enabled ?? true,
        stages: emptyStageCounts(),
        totalEpisodes: 0,
        stuckCount: 0,
        cancelledCount: 0,
        stuckDetails: [],
      });
    }
    return pipelineMap.get(directorId);
  };

  for (const channel of channels) {
    const agentId = channel?.agentId ?? channel?.agent_id;
    if (agentId) ensureDirectorPipeline(agentId);
  }
  for (const agent of agentsById.values()) {
    ensureDirectorPipeline(agent.id);
  }

  const allTrackedReleases = [
    ...releaseById.values(),
    ...evidenceOnlyReleaseMeta.values(),
  ];

  for (const rel of allTrackedReleases) {
    const directorId = rel.agentId;
    if (!directorId) continue;
    const entry = ensureDirectorPipeline(directorId);

    if (rel.status === "cancelled") {
      entry.cancelledCount += 1;
      continue;
    }

    let finalBucket = "script";
    const isPublishedVerified = publishedReleaseIds.has(rel.id);
    const stuck = stuckInfoByRelease.get(rel.id);
    const latest = latestEventByRelease.get(rel.id);

    if (isPublishedVerified) {
      finalBucket = "published";
    } else if (stuck) {
      finalBucket = stuck.bucket;
      entry.stuckCount += 1;
      entry.stuckDetails.push({
        releaseId: rel.id,
        stage: stuck.bucket,
        reason: stuck.errorCode,
      });
    } else if (rel.status === "review") {
      finalBucket = "awaiting_approval";
    } else if (latest) {
      finalBucket = latest.bucket;
    } else if (rel.status === "rendering") {
      finalBucket = "render";
    } else if (rel.status === "in_production") {
      finalBucket = "script";
    } else if (rel.status === "published") {
      // Rule 2: release row claims published without receipt — mark stuck at awaiting_approval rather than faking verified receipt
      finalBucket = "awaiting_approval";
    }

    entry.stages[finalBucket] += 1;
    entry.totalEpisodes += 1;
  }

  // Also ensure waiting approvals for a Director with no matching release row are visible in awaiting_approval if not already counted.
  for (const approval of waitingApprovals) {
    const entry = ensureDirectorPipeline(approval.directorId);
    if (entry.stages.awaiting_approval === 0 && entry.totalEpisodes === 0) {
      entry.stages.awaiting_approval += 1;
      entry.totalEpisodes += 1;
    }
  }

  const pipelineTotals = emptyStageCounts();
  let totalPipelineEpisodes = 0;
  let totalStuckEpisodes = 0;
  for (const row of pipelineMap.values()) {
    for (const stage of PIPELINE_STAGES_ORDER) {
      pipelineTotals[stage] += row.stages[stage];
    }
    totalPipelineEpisodes += row.totalEpisodes;
    totalStuckEpisodes += row.stuckCount;
  }

  const pipelineByDirector = [...pipelineMap.values()].sort((a, b) => {
    if (b.totalEpisodes !== a.totalEpisodes) return b.totalEpisodes - a.totalEpisodes;
    if (a.hasChannel !== b.hasChannel) return a.hasChannel ? -1 : 1;
    return a.directorId.localeCompare(b.directorId);
  });

  // -------------------------------------------------------------------------
  // 4. Quota & Cost (Chart 4: Shared YouTube pool + free-tier + telemetry cost)
  // -------------------------------------------------------------------------
  const youtubeByDirector = new Map();
  const freeTierEntriesMap = new Map();
  const authoritativeQuotaKeys = new Set();

  // 4A. Authoritative provider_quota_limits rows
  for (const q of quotaLimits) {
    const directorId = nonEmptyString(q.agentId ?? q.agent_id);
    const provider = nonEmptyString(q.provider);
    if (!directorId || !provider) continue;

    const used = Number(q.usageCount ?? q.usage_count ?? 0);
    const reserved = Number(q.reservedCount ?? q.reserved_count ?? 0);
    const limit = Number(q.limit ?? q.quota_limit ?? 0);
    const tier = nonEmptyString(q.tier) ?? "free";
    const slot = nonEmptyString(q.slot) ?? "primary";
    const cooldownUntil = toIso(q.cooldownUntil ?? q.cooldown_until);
    const inCooldown = cooldownUntil !== null && Date.parse(cooldownUntil) > nowMs;
    const cooldownCode = inCooldown ? nonEmptyString(q.cooldownCode ?? q.cooldown_code) : null;
    const resetAt = toIso(q.resetAt ?? q.reset_at);
    const key = `${directorId}::${provider.toLowerCase()}::${slot}`;
    authoritativeQuotaKeys.add(`${directorId}::${provider.toLowerCase()}`);

    if (isYoutubeProvider(provider)) {
      const prev = youtubeByDirector.get(directorId) ?? {
        directorId,
        displayLabel: getDirectorLabel(directorId),
        usedUnits: 0,
        reservedUnits: 0,
        limitUnits: 0,
        hasConfiguredLimit: false,
        inCooldown: false,
        cooldownCode: null,
        resetAt: null,
        source: "provider_quota_limits",
      };
      prev.usedUnits += used;
      prev.reservedUnits += reserved;
      if (limit > 0) {
        prev.limitUnits += limit;
        prev.hasConfiguredLimit = true;
      }
      if (inCooldown) {
        prev.inCooldown = true;
        prev.cooldownCode = cooldownCode;
      }
      if (resetAt && (!prev.resetAt || resetAt > prev.resetAt)) prev.resetAt = resetAt;
      youtubeByDirector.set(directorId, prev);
    } else {
      freeTierEntriesMap.set(key, {
        directorId,
        displayLabel: getDirectorLabel(directorId),
        provider,
        slot,
        tier,
        used,
        reserved,
        limit: limit > 0 ? limit : null,
        inCooldown,
        cooldownCode,
        resetAt,
        source: "provider_quota_limits",
      });
    }
  }

  // 4B. Augment from evidence-ledger quota events ONLY where no provider_quota_limits row covers that (director, provider)
  const evidenceReservations = new Map();
  for (const ev of ownerScopedEvidence) {
    const payload = safeJson(ev.payload, {});
    const directorId = nonEmptyString(payload.agentId ?? payload.directorId);
    const provider = nonEmptyString(payload.provider);
    if (!directorId || !provider) continue;
    const slot = nonEmptyString(payload.slot) ?? "primary";
    const units = Number(payload.units ?? 0);

    if (ev.kind === "provider_quota_reserved" && payload.reservationId) {
      evidenceReservations.set(payload.reservationId, {
        directorId,
        provider,
        slot,
        units: Number.isFinite(units) && units > 0 ? units : 0,
        status: "reserved",
      });
    } else if (ev.kind === "provider_quota_committed") {
      if (payload.reservationId && evidenceReservations.has(payload.reservationId)) {
        evidenceReservations.get(payload.reservationId).status = "committed";
      } else if (Number.isFinite(units) && units > 0) {
        evidenceReservations.set(`commit:${ev.id}`, { directorId, provider, slot, units, status: "committed" });
      }
    } else if (ev.kind === "provider_quota_released" && payload.reservationId && evidenceReservations.has(payload.reservationId)) {
      evidenceReservations.get(payload.reservationId).status = "released";
    }
  }

  for (const resv of evidenceReservations.values()) {
    if (resv.status === "released") continue;
    if (authoritativeQuotaKeys.has(`${resv.directorId}::${resv.provider.toLowerCase()}`)) continue;
    if (isYoutubeProvider(resv.provider)) {
      const prev = youtubeByDirector.get(resv.directorId) ?? {
        directorId: resv.directorId,
        displayLabel: getDirectorLabel(resv.directorId),
        usedUnits: 0,
        reservedUnits: 0,
        limitUnits: null,
        hasConfiguredLimit: false,
        inCooldown: false,
        cooldownCode: null,
        resetAt: null,
        source: "evidence_ledger",
      };
      if (resv.status === "committed") prev.usedUnits += resv.units;
      else prev.reservedUnits += resv.units;
      youtubeByDirector.set(resv.directorId, prev);
    } else {
      const key = `${resv.directorId}::${resv.provider.toLowerCase()}::${resv.slot}`;
      const prev = freeTierEntriesMap.get(key) ?? {
        directorId: resv.directorId,
        displayLabel: getDirectorLabel(resv.directorId),
        provider: resv.provider,
        slot: resv.slot,
        tier: "free",
        used: 0,
        reserved: 0,
        limit: null,
        inCooldown: false,
        cooldownCode: null,
        resetAt: null,
        source: "evidence_ledger",
      };
      if (resv.status === "committed") prev.used += resv.units;
      else prev.reserved += resv.units;
      freeTierEntriesMap.set(key, prev);
    }
  }

  // 4C. Aggregate production_cost_telemetry (provider_quota_usage + recorded cost + compute)
  const costByDirectorMap = new Map();
  for (const row of telemetryRows) {
    const directorId = nonEmptyString(row.directorId ?? row.director_id);
    if (!directorId) continue;

    const currentCost = costByDirectorMap.get(directorId) ?? {
      directorId,
      displayLabel: getDirectorLabel(directorId),
      runsCount: 0,
      completedVideoSeconds: 0,
      hasCompletedSeconds: false,
      vcpuMinutes: 0,
      gpuMinutes: 0,
      storageBytesWritten: 0,
      bandwidthBytes: 0,
      recordedCostMinor: 0,
      hasRecordedCost: false,
      currency: null,
      costBasis: "unknown",
    };

    currentCost.runsCount += 1;
    const vidSec = nonNegativeNumber(row.completedVideoSeconds ?? row.completed_video_seconds);
    if (vidSec !== null) {
      currentCost.completedVideoSeconds += vidSec;
      currentCost.hasCompletedSeconds = true;
    }
    const vcpu = nonNegativeNumber(row.vcpuMinutes ?? row.vcpu_minutes);
    if (vcpu !== null) currentCost.vcpuMinutes += vcpu;
    const gpu = nonNegativeNumber(row.gpuMinutes ?? row.gpu_minutes);
    if (gpu !== null) currentCost.gpuMinutes += gpu;
    const storageWritten = nonNegativeNumber(row.storageBytesWritten ?? row.storage_bytes_written);
    if (storageWritten !== null) currentCost.storageBytesWritten += storageWritten;
    const bw = nonNegativeNumber(row.bandwidthBytes ?? row.bandwidth_bytes);
    if (bw !== null) currentCost.bandwidthBytes += bw;

    const basis = nonEmptyString(row.costBasis ?? row.cost_basis) ?? "unknown";
    const minor = nonNegativeNumber(row.recordedCostMinor ?? row.recorded_cost_minor);
    const currency = nonEmptyString(row.currency);
    if (basis === "actual_recorded_cost" && minor !== null) {
      currentCost.recordedCostMinor += minor;
      currentCost.hasRecordedCost = true;
      currentCost.costBasis = "actual_recorded_cost";
      if (currency) currentCost.currency = currency;
    } else if (basis === "free_tier_zero_direct" && currentCost.costBasis === "unknown") {
      currentCost.costBasis = "free_tier_zero_direct";
      currentCost.recordedCostMinor = 0;
      currentCost.hasRecordedCost = true;
      if (currency) currentCost.currency = currency;
    }
    costByDirectorMap.set(directorId, currentCost);

    const quotaUsageArr = Array.isArray(row.providerQuotaUsage ?? row.provider_quota_usage)
      ? (row.providerQuotaUsage ?? row.provider_quota_usage)
      : safeJson(row.providerQuotaUsage ?? row.provider_quota_usage, []);
    if (Array.isArray(quotaUsageArr)) {
      for (const usage of quotaUsageArr) {
        const provider = nonEmptyString(usage?.provider);
        const used = nonNegativeNumber(usage?.used ?? usage?.units ?? usage?.count);
        if (!provider || used === null) continue;
        if (authoritativeQuotaKeys.has(`${directorId}::${provider.toLowerCase()}`)) continue;
        if (isYoutubeProvider(provider)) {
          const prev = youtubeByDirector.get(directorId) ?? {
            directorId,
            displayLabel: getDirectorLabel(directorId),
            usedUnits: 0,
            reservedUnits: 0,
            limitUnits: nonNegativeNumber(usage?.limit),
            hasConfiguredLimit: nonNegativeNumber(usage?.limit) !== null,
            inCooldown: false,
            cooldownCode: null,
            resetAt: null,
            source: "telemetry",
          };
          prev.usedUnits += used;
          youtubeByDirector.set(directorId, prev);
        } else {
          const key = `${directorId}::${provider.toLowerCase()}::telemetry`;
          const prev = freeTierEntriesMap.get(key) ?? {
            directorId,
            displayLabel: getDirectorLabel(directorId),
            provider,
            slot: "primary",
            tier: "free",
            used: 0,
            reserved: 0,
            limit: nonNegativeNumber(usage?.limit),
            inCooldown: false,
            cooldownCode: null,
            resetAt: null,
            source: "telemetry",
          };
          prev.used += used;
          freeTierEntriesMap.set(key, prev);
        }
      }
    }
  }

  let youtubeTotalUsed = 0;
  let youtubeTotalReserved = 0;
  let youtubeConfiguredPoolLimit = 0;
  let hasYoutubeLimit = false;
  for (const row of youtubeByDirector.values()) {
    youtubeTotalUsed += row.usedUnits;
    youtubeTotalReserved += row.reservedUnits;
    if (row.hasConfiguredLimit && row.limitUnits > 0) {
      youtubeConfiguredPoolLimit += row.limitUnits;
      hasYoutubeLimit = true;
    }
  }

  const youtubePoolDenominator = youtubeTotalUsed + youtubeTotalReserved;
  const activeYoutubeCount = [...youtubeByDirector.values()].filter(
    (r) => r.usedUnits + r.reservedUnits > 0
  ).length;

  const youtubeDirectors = [...youtubeByDirector.values()]
    .map((row) => {
      const committedPlusReserved = row.usedUnits + row.reservedUnits;
      const shareOfPoolPct =
        youtubePoolDenominator > 0
          ? Math.round((committedPlusReserved / youtubePoolDenominator) * 1000) / 10
          : 0;
      const limitUtilizationPct =
        row.hasConfiguredLimit && row.limitUnits > 0
          ? Math.round((committedPlusReserved / row.limitUnits) * 1000) / 10
          : null;
      const starvationRisk =
        (activeYoutubeCount >= 2 && shareOfPoolPct >= 50) ||
        (limitUtilizationPct !== null && limitUtilizationPct >= 85);
      return {
        directorId: row.directorId,
        displayLabel: row.displayLabel,
        usedUnits: row.usedUnits,
        reservedUnits: row.reservedUnits,
        limitUnits: row.hasConfiguredLimit ? row.limitUnits : null,
        shareOfPoolPct,
        limitUtilizationPct,
        starvationRisk,
        inCooldown: row.inCooldown,
        cooldownCode: row.cooldownCode,
        resetAt: row.resetAt,
        source: row.source,
      };
    })
    .sort((a, b) => (b.usedUnits + b.reservedUnits) - (a.usedUnits + a.reservedUnits));

  const freeTierByDirector = [...freeTierEntriesMap.values()].sort(
    (a, b) => (b.used + b.reserved) - (a.used + a.reserved) || a.provider.localeCompare(b.provider)
  );

  const providerRollupMap = new Map();
  for (const entry of freeTierByDirector) {
    const key = entry.provider.toLowerCase();
    const agg = providerRollupMap.get(key) ?? {
      provider: entry.provider,
      tier: entry.tier,
      totalUsed: 0,
      totalReserved: 0,
      totalLimit: 0,
      hasLimit: false,
      directorsCount: 0,
      cooldownCount: 0,
      directorIds: new Set(),
    };
    agg.totalUsed += entry.used;
    agg.totalReserved += entry.reserved;
    if (entry.limit !== null && entry.limit > 0) {
      agg.totalLimit += entry.limit;
      agg.hasLimit = true;
    }
    if (entry.inCooldown) agg.cooldownCount += 1;
    agg.directorIds.add(entry.directorId);
    agg.directorsCount = agg.directorIds.size;
    providerRollupMap.set(key, agg);
  }

  const freeTierByProvider = [...providerRollupMap.values()]
    .map((p) => ({
      provider: p.provider,
      tier: p.tier,
      totalUsed: p.totalUsed,
      totalReserved: p.totalReserved,
      totalLimit: p.hasLimit ? p.totalLimit : null,
      directorsCount: p.directorsCount,
      cooldownCount: p.cooldownCount,
    }))
    .sort((a, b) => (b.totalUsed + b.totalReserved) - (a.totalUsed + a.totalReserved));

  const costByDirector = [...costByDirectorMap.values()]
    .map((c) => ({
      directorId: c.directorId,
      displayLabel: c.displayLabel,
      runsCount: c.runsCount,
      completedVideoSeconds: c.hasCompletedSeconds ? Math.round(c.completedVideoSeconds * 100) / 100 : null,
      vcpuMinutes: Math.round(c.vcpuMinutes * 10000) / 10000,
      gpuMinutes: Math.round(c.gpuMinutes * 10000) / 10000,
      storageBytesWritten: c.storageBytesWritten,
      bandwidthBytes: c.bandwidthBytes,
      costBasis: c.costBasis,
      currency: c.currency,
      recordedCostMinor: c.hasRecordedCost ? c.recordedCostMinor : null,
      costPerCompletedMinuteMinor:
        c.hasRecordedCost && c.hasCompletedSeconds && c.completedVideoSeconds > 0
          ? Math.round((c.recordedCostMinor / (c.completedVideoSeconds / 60)) * 100) / 100
          : null,
    }))
    .sort((a, b) => b.runsCount - a.runsCount || a.directorId.localeCompare(b.directorId));

  // -------------------------------------------------------------------------
  // 5. Companion Director × Platform Publishing Status Matrix
  // -------------------------------------------------------------------------
  const ytByAgent = new Map();
  for (const row of youtubeAccounts) {
    const agentId = row?.agentId ?? row?.agent_id;
    if (agentId) ytByAgent.set(agentId, row);
  }

  const socialByAgentPlatform = new Map();
  for (const row of socialAccounts) {
    const agentId = row?.agentId ?? row?.agent_id;
    const providerKey = nonEmptyString(row?.providerKey ?? row?.provider_key)?.toLowerCase();
    if (agentId && providerKey) socialByAgentPlatform.set(`${agentId}::${providerKey}`, row);
  }

  const destinationsByChannelPlatform = new Map();
  for (const d of publishDestinations) {
    const chId = d?.channelId ?? d?.channel_id;
    const platform = nonEmptyString(d?.platform)?.toLowerCase();
    if (chId && platform) {
      destinationsByChannelPlatform.set(`${chId}::${platform}`, d);
    }
  }

  const distByDirectorPlatform = new Map();
  for (const dp of distributionProfiles) {
    const dirId = dp?.directorId ?? dp?.director_id;
    const p = normalizePublishingDestination(dp?.platform) ?? nonEmptyString(dp?.platform)?.toLowerCase();
    if (dirId && p) distByDirectorPlatform.set(`${dirId}::${p}`, dp);
  }

  const computePlatformCell = (directorId, platform) => {
    const capStatus = capabilityByDirector.get(directorId);
    const agentEnabled = agentsById.get(directorId)?.enabled ?? true;
    if (!agentEnabled || capStatus === "SUSPENDED" || capStatus === "RETIRED") {
      return { state: "suspended", handle: null, receipts: 0 };
    }

    const ch = channelsByAgentId.get(directorId);
    const destKey = ch ? `${ch.id}::${platform}` : null;
    const dest =
      (destKey ? destinationsByChannelPlatform.get(destKey) : null) ??
      (platform === "youtube_shorts" && ch
        ? destinationsByChannelPlatform.get(`${ch.id}::youtube`)
        : null);
    const distProfile = distByDirectorPlatform.get(`${directorId}::${platform}`);
    const handle = nonEmptyString(dest?.handle) ?? nonEmptyString(distProfile?.accountRef ?? distProfile?.account_ref) ?? null;

    if (platform === "youtube" || platform === "youtube_shorts") {
      const yt = ytByAgent.get(directorId);
      const socialYt = socialByAgentPlatform.get(`${directorId}::${platform}`);
      const receipts = receiptCountByDirectorPlatform.get(`${directorId}::${platform}`) ?? 0;
      const sharesOAuthWith = platform === "youtube_shorts" ? "youtube" : null;
      if (!yt && !socialYt && !dest && !distProfile) {
        return { state: "not_configured", handle: null, receipts, sharesOAuthWith };
      }
      const status = String(socialYt?.status ?? yt?.status ?? "unconfigured").toLowerCase();
      const verified = Boolean(socialYt?.verifiedAt ?? socialYt?.verified_at ?? yt?.verifiedAt ?? yt?.verified_at);
      if (status === "connected" && verified) {
        const hasPublicLiveReceipt = verifiedReceipts.some(
          (r) =>
            r.directorId === directorId &&
            r.platform === platform &&
            r.mode === "public"
        );
        return {
          state: hasPublicLiveReceipt ? "live_enabled" : "approved_private_only",
          handle: nonEmptyString(yt?.channelHandle ?? yt?.channel_handle) ?? handle,
          receipts,
          sharesOAuthWith,
        };
      }
      return {
        state: "credentials_pending",
        handle: nonEmptyString(yt?.channelHandle ?? yt?.channel_handle) ?? handle,
        receipts,
        sharesOAuthWith,
      };
    }

    const social = socialByAgentPlatform.get(`${directorId}::${platform}`);
    const receipts = receiptCountByDirectorPlatform.get(`${directorId}::${platform}`) ?? 0;
    if (!social && !dest && !distProfile) return { state: "not_configured", handle: null, receipts };
    const status = String(social?.status ?? "unconfigured").toLowerCase();
    const verified = Boolean(social?.verifiedAt ?? social?.verified_at);
    if (status === "connected" && verified) {
      const hasPublicLiveReceipt = verifiedReceipts.some(
        (r) => r.directorId === directorId && r.platform === platform && r.mode === "public"
      );
      return {
        state: hasPublicLiveReceipt ? "live_enabled" : "approved_private_only",
        handle: nonEmptyString(social?.accountHandle ?? social?.account_handle) ?? handle,
        receipts,
      };
    }
    return {
      state: "credentials_pending",
      handle: nonEmptyString(social?.accountHandle ?? social?.account_handle) ?? handle,
      receipts,
    };
  };

  const matrixDirectorIds = new Set([
    ...channelsByAgentId.keys(),
    ...ytByAgent.keys(),
    ...verifiedReceipts.map((r) => r.directorId),
    ...agentsById.keys(),
  ]);

  const platformMatrix = [...matrixDirectorIds]
    .map((directorId) => {
      const ch = channelsByAgentId.get(directorId);
      const platforms = {};
      for (const platform of MATRIX_PLATFORMS) {
        platforms[platform] = computePlatformCell(directorId, platform);
      }
      const publishedCount = verifiedReceipts.filter((r) => r.directorId === directorId).length;
      return {
        directorId,
        displayLabel: getDirectorLabel(directorId),
        channelSlug: ch?.slug ?? null,
        hasChannel: Boolean(ch),
        platforms,
        publishedCount,
      };
    })
    .sort((a, b) => {
      if (b.publishedCount !== a.publishedCount) return b.publishedCount - a.publishedCount;
      if (a.hasChannel !== b.hasChannel) return a.hasChannel ? -1 : 1;
      return a.directorId.localeCompare(b.directorId);
    });

  const combinedSlots = [
    ...socialAccountSlots.map((row) => ({
      agentId: row.agentId ?? row.agent_id,
      platform: row.platform,
      connectionStatus: row.connectionStatus ?? row.connection_status ?? row.status ?? "unconfigured",
    })),
    ...youtubeAccounts.map((row) => ({
      agentId: row.agentId ?? row.agent_id,
      platform: "youtube",
      connectionStatus: row.status ?? "unconfigured",
      verifiedAt: row.verifiedAt ?? row.verified_at ?? null,
    })),
    ...socialAccounts.map((row) => ({
      agentId: row.agentId ?? row.agent_id,
      platform: row.providerKey ?? row.provider_key,
      connectionStatus: row.status ?? "unconfigured",
      verifiedAt: row.verifiedAt ?? row.verified_at ?? null,
    })),
  ];

  const destinationCapacity = summarizeFleetDestinationCapacity({
    directorCount: Math.max(matrixDirectorIds.size, agents.length),
    socialSlots: combinedSlots,
    distributionProfiles,
  });

  return {
    generatedAt: nowIso,
    sourceAvailability: {
      evidenceEvents: availability.evidenceEvents ?? "available",
      pipelineEvents: availability.pipelineEvents ?? "available",
      approvals: availability.approvals ?? "available",
      publishingReceipts: availability.publishingReceipts ?? "available",
      quotas: availability.quotas ?? "available",
      telemetry: availability.telemetry ?? "available",
      accounts: availability.accounts ?? "available",
    },
    pipelineByDirector: {
      stagesOrder: [...PIPELINE_STAGES_ORDER],
      totalEpisodes: totalPipelineEpisodes,
      totalStuckEpisodes,
      stageTotals: pipelineTotals,
      directors: pipelineByDirector,
    },
    receiptsOverTime: {
      totalVerifiedReceipts: verifiedReceipts.length,
      unreceiptedAttemptCount,
      days: receiptDays,
      series: receiptSeries,
      recentReceipts: verifiedReceipts.slice(-10).reverse().map((r) => ({
        id: r.id,
        directorId: r.directorId,
        displayLabel: getDirectorLabel(r.directorId),
        platform: r.platform,
        platformPostId: r.platformPostId,
        platformUrl: r.platformUrl,
        mode: r.mode,
        occurredAt: r.occurredAt,
      })),
    },
    approvalQueue: {
      fiveHourWindowMs: FIVE_HOURS_MS,
      summary: approvalSummary,
      waiting: waitingApprovals,
      recentDecisions: decidedApprovals.slice(0, 10),
    },
    quotaAndCost: {
      youtubePool: {
        totalUsedUnits: youtubeTotalUsed,
        totalReservedUnits: youtubeTotalReserved,
        configuredLimitUnits: hasYoutubeLimit ? youtubeConfiguredPoolLimit : null,
        activeDirectorsCount: activeYoutubeCount,
        starvationRiskCount: youtubeDirectors.filter((d) => d.starvationRisk).length,
        directors: youtubeDirectors,
      },
      freeTier: {
        providers: freeTierByProvider,
        byDirector: freeTierByDirector,
      },
      cost: {
        byDirector: costByDirector,
      },
    },
    platformMatrix: {
      platforms: [...MATRIX_PLATFORMS],
      destinationCapacity,
      rows: platformMatrix,
    },
  };
}

/**
 * Safely runs a single-table parameterized read (compatible with both PostgreSQL 15+
 * and DemoStorageAdapter). If an optional table isn't created/available, returns
 * { ok: false, rows: [] } instead of crashing the whole dashboard analytics endpoint.
 */
async function safeQueryRows(db, sql, params = []) {
  try {
    const result = await db.query(sql, params);
    return { ok: true, rows: Array.isArray(result?.rows) ? result.rows : [] };
  } catch {
    return { ok: false, rows: [] };
  }
}

/**
 * Loads owner-scoped facts from PostgreSQL / DemoStorageAdapter and evidence ledger,
 * returning the strictly allowlisted dashboard analytics DTO.
 */
export async function loadEvidenceDashboardAnalytics({
  db,
  ownerId,
  evidenceRepo = null,
  agentsRepo = null,
  productionRepo = null,
  now = new Date(),
} = {}) {
  if (!db || typeof db.query !== "function") {
    const err = new Error("STORAGE_NOT_CONFIGURED");
    err.code = "STORAGE_NOT_CONFIGURED";
    throw err;
  }

  const [
    agentsList,
    channelsList,
    releasesList,
    evidenceList,
    pipelineRes,
    approvalsRes,
    pubReqRes,
    pubReceiptsRes,
    artifactsRes,
    quotasRes,
    telemetryRes,
    ytRes,
    socialRes,
    socialSlotsRes,
    distProfilesRes,
    destRes,
    capRes,
  ] = await Promise.all([
    agentsRepo ? agentsRepo.list().catch(() => []) : safeQueryRows(db, "SELECT id, namespace, enabled FROM agents ORDER BY id ASC;").then((r) => r.rows),
    productionRepo ? productionRepo.listChannels(ownerId).catch(() => []) : safeQueryRows(db, "SELECT id, slug, display_name, tagline, language, agent_id FROM channels WHERE owner_id = $1 ORDER BY display_name ASC;", [ownerId]).then((r) => r.rows),
    productionRepo ? productionRepo.listReleases(ownerId, { limit: 200 }).catch(() => []) : safeQueryRows(db, "SELECT id, channel_id, title, season, episode, status, created_at FROM production_releases WHERE owner_id = $1 ORDER BY created_at DESC LIMIT 200;", [ownerId]).then((r) => r.rows),
    evidenceRepo ? evidenceRepo.list().then((rows) => ({ ok: true, rows })).catch(() => ({ ok: false, rows: [] })) : safeQueryRows(db, "SELECT id, subject_id, kind, classification, payload, previous_hash, event_hash, occurred_at FROM evidence_events ORDER BY occurred_at ASC, id ASC;"),
    safeQueryRows(db, "SELECT id, release_id, stage, status, job_id, detail, created_at FROM pipeline_events WHERE owner_id = $1 ORDER BY id ASC LIMIT 2000;", [ownerId]),
    safeQueryRows(db, "SELECT id, owner_id, director_id, universe_id, package_id, requested_action, artifact_sha256, destinations, policy_version, status, created_at, notified_at, deadline_at, owner_response_at, hermes_decision, hermes_decided_at, publishing_authorized FROM forge_publishing_approvals WHERE owner_id = $1 ORDER BY created_at DESC LIMIT 200;", [ownerId]),
    safeQueryRows(db, "SELECT id, artifact_id, destination, mode, status, approved_by, approval_expires_at, created_at FROM publishing_requests ORDER BY created_at DESC LIMIT 500;"),
    safeQueryRows(db, "SELECT id, publishing_request_id, platform_post_id, platform_url, provider_response_sha256, received_at FROM publishing_receipts ORDER BY received_at DESC LIMIT 500;"),
    safeQueryRows(db, "SELECT id, release_id, job_id, kind, sha256, created_at FROM artifacts ORDER BY created_at DESC LIMIT 1000;"),
    safeQueryRows(db, "SELECT id, agent_id, slot, provider, credential_key, quota_limit, usage_count, reserved_count, tier, trial_expires_at, reset_at, cooldown_until, cooldown_code, enabled FROM provider_quota_limits WHERE owner_id = $1;", [ownerId]),
    safeQueryRows(db, "SELECT id, director_id, release_id, production_run_id, completed_video_seconds, render_wall_clock_ms, vcpu_minutes, gpu_minutes, storage_bytes_written, bandwidth_bytes, provider_quota_usage, cost_basis, currency, recorded_cost_minor, cost_per_completed_minute_minor, recorded_at FROM production_cost_telemetry WHERE owner_id = $1 ORDER BY recorded_at DESC LIMIT 200;", [ownerId]),
    safeQueryRows(db, "SELECT agent_id, status, channel_id, channel_title, channel_handle, verified_at, updated_at FROM youtube_director_accounts WHERE owner_id = $1;", [ownerId]),
    safeQueryRows(db, "SELECT agent_id, provider_key, status, account_id, account_name, account_handle, verified_at, updated_at FROM social_director_accounts WHERE owner_id = $1;", [ownerId]),
    safeQueryRows(db, "SELECT agent_id, platform, connection_status, is_primary FROM agent_social_accounts WHERE is_primary = true;"),
    safeQueryRows(db, "SELECT director_id, platform, destination, account_ref, status FROM director_distribution_profiles WHERE owner_id = $1;", [ownerId]),
    safeQueryRows(db, "SELECT id, channel_id, platform, handle, is_primary FROM publish_destinations WHERE owner_id = $1;", [ownerId]),
    safeQueryRows(db, "SELECT director_id, operational_status FROM director_capabilities;"),
  ]);

  return buildEvidenceDashboardAnalytics({
    ownerId,
    now,
    agents: agentsList,
    channels: channelsList,
    releases: releasesList,
    pipelineEvents: pipelineRes.rows,
    evidenceEvents: evidenceList.rows,
    approvals: approvalsRes.rows,
    publishingRequests: pubReqRes.rows,
    publishingReceipts: pubReceiptsRes.rows,
    artifacts: artifactsRes.rows,
    quotaLimits: quotasRes.rows,
    telemetryRows: telemetryRes.rows,
    youtubeAccounts: ytRes.rows,
    socialAccounts: socialRes.rows,
    socialAccountSlots: socialSlotsRes.rows,
    distributionProfiles: distProfilesRes.rows,
    publishDestinations: destRes.rows,
    directorCapabilities: capRes.rows,
    availability: {
      evidenceEvents: evidenceList.ok ? "available" : "unavailable",
      pipelineEvents: pipelineRes.ok ? "available" : "unavailable",
      approvals: approvalsRes.ok ? "available" : "unavailable",
      publishingReceipts: pubReceiptsRes.ok ? "available" : "unavailable",
      quotas: quotasRes.ok ? "available" : "unavailable",
      telemetry: telemetryRes.ok ? "available" : "unavailable",
      accounts: ytRes.ok || socialRes.ok ? "available" : "unavailable",
    },
  });
}
