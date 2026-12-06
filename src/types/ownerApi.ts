/**
 * Backend DTO view types used by the console.
 *
 * These mirror the real API responses (see src/api/ownerConsoleApi.js). Nothing
 * here is a placeholder: a field the backend omits is `null`, not invented.
 */

export interface MetricsDto {
  timestamp: string;
  storage: string;
  agents: number;
  jobsByStatus: Record<string, number>;
  evidenceEvents: number;
  activeSessions: number;
  channels: number;
  process?: {
    uptimeSeconds: number;
    memoryRssMb: number;
    nodeVersion: string;
  };
}

export interface HealthDto {
  status: string;
  storage: string;
  isDemoStorage: boolean;
  bootstrapAvailable?: boolean;
  oauthSecretManager?: { declared: boolean; bound: boolean; nonDurable: boolean };
  timestamp?: string;
}

export interface ReadyDto {
  status: string;
  database: { status: string };
  storage?: string;
}

export interface SessionView {
  id: string;
  createdAt: string;
  lastSeenAt: string;
  mfaAssuranceLevel: string;
}

export interface ApprovalCheck {
  passed: boolean;
  evidence?: string | null;
  reasonCode?: string | null;
}

export interface ApprovalCard {
  approvalId: string;
  directorId: string;
  universeId: string | null;
  packageId: string | null;
  requestedAction: string;
  artifactSha256: string;
  destinations: string[];
  status: string;
  policyVersion: string;
  createdAt: string | null;
  notifiedAt: string | null;
  deadlineAt: string | null;
  ownerResponseAt: string | null;
  ownerResponseReason: string | null;
  hermesDecision: string | null;
  hermesDecidedAt: string | null;
  decisionReasonCodes: string[];
  decisionSummary: string | null;
  decisionEvidenceHash: string | null;
  /** Present only when the API actually returns a per-check breakdown. */
  evaluatedChecks: Record<string, ApprovalCheck> | null;
  publishingAuthorized: boolean;
  authorizationExpiresAt: string | null;
  notifications: {
    kind: string;
    channel: string;
    state: string;
    attempts: number;
    deliveredAt: string | null;
  }[];
  decisions: { actor: string; decision: string; decidedAt: string | null }[];
}

export interface ConnectionView {
  id: string;
  agentId: string;
  providerKey: string;
  kind: string;
  label: string | null;
  status: string;
  lastVerifiedAt: string | null;
}

export interface ProviderView {
  providerKey: string;
  displayName: string;
  category: string;
  authType: string;
  capabilities: string[];
}

export interface HermesOverviewDto {
  decisions: Record<string, number>;
  byCategory: Record<string, number>;
  blockedRefusals: number;
  pendingOwnerApproval: number;
  lastDecisionNumber: number;
}

export interface MemoryEntryDto {
  id?: string;
  category: string;
  content: string;
  updatedAt?: string | null;
}

export interface DirectorMemoryDto {
  agentId: string;
  memory: MemoryEntryDto[];
}

export type PipelineBucketKey =
  | "script"
  | "voice"
  | "visuals"
  | "render"
  | "qc"
  | "awaiting_approval"
  | "published";

export interface DirectorPipelineRowDto {
  directorId: string;
  displayLabel: string;
  channelSlug: string | null;
  hasChannel: boolean;
  enabled: boolean;
  stages: Record<PipelineBucketKey, number>;
  totalEpisodes: number;
  stuckCount: number;
  cancelledCount: number;
  stuckDetails: { releaseId: string; stage: PipelineBucketKey; reason: string | null }[];
}

export interface ReceiptSeriesPointDto {
  date: string;
  count: number;
  cumulative: number;
}

export interface ReceiptDirectorSeriesDto {
  directorId: string;
  displayLabel: string;
  totalReceipts: number;
  points: ReceiptSeriesPointDto[];
}

export interface VerifiedReceiptSummaryDto {
  id: string;
  directorId: string;
  displayLabel: string;
  platform: string;
  platformPostId: string;
  platformUrl: string;
  mode: string;
  occurredAt: string;
}

export type ApprovalWindowStatus =
  | "pending_notification"
  | "within_5h_window"
  | "window_expired"
  | "decided";

export interface ApprovalQueueItemDto {
  approvalId: string;
  directorId: string;
  displayLabel: string;
  packageId: string | null;
  status: string;
  destinations: string[];
  artifactSha256Prefix: string | null;
  createdAt: string | null;
  notifiedAt: string | null;
  deadlineAt: string | null;
  ageMs: number | null;
  windowDurationMs: number;
  elapsedInWindowMs: number;
  remainingWindowMs: number;
  overdueWindowMs: number;
  windowProgressPct: number;
  windowStatus: ApprovalWindowStatus;
  hermesDecision: string | null;
  publishingAuthorized: boolean;
}

export interface YoutubeDirectorQuotaDto {
  directorId: string;
  displayLabel: string;
  usedUnits: number;
  reservedUnits: number;
  limitUnits: number | null;
  shareOfPoolPct: number;
  limitUtilizationPct: number | null;
  starvationRisk: boolean;
  inCooldown: boolean;
  cooldownCode: string | null;
  resetAt: string | null;
  source: string;
}

export interface FreeTierProviderRollupDto {
  provider: string;
  tier: string;
  totalUsed: number;
  totalReserved: number;
  totalLimit: number | null;
  directorsCount: number;
  cooldownCount: number;
}

export interface FreeTierDirectorUsageDto {
  directorId: string;
  displayLabel: string;
  provider: string;
  slot: string;
  tier: string;
  used: number;
  reserved: number;
  limit: number | null;
  inCooldown: boolean;
  cooldownCode: string | null;
  resetAt: string | null;
  source: string;
}

export interface DirectorCostSummaryDto {
  directorId: string;
  displayLabel: string;
  runsCount: number;
  completedVideoSeconds: number | null;
  vcpuMinutes: number;
  gpuMinutes: number;
  storageBytesWritten: number;
  bandwidthBytes: number;
  costBasis: string;
  currency: string | null;
  recordedCostMinor: number | null;
  costPerCompletedMinuteMinor: number | null;
}

export type MatrixCellState =
  | "not_configured"
  | "credentials_pending"
  | "approved_private_only"
  | "live_enabled"
  | "suspended";

export interface PlatformMatrixRowDto {
  directorId: string;
  displayLabel: string;
  channelSlug: string | null;
  hasChannel: boolean;
  platforms: Record<string, { state: MatrixCellState; handle: string | null; receipts?: number }>;
  publishedCount: number;
}

export interface DashboardLedgerChartsDto {
  generatedAt: string;
  sourceAvailability: Record<string, "available" | "unavailable">;
  pipelineByDirector: {
    stagesOrder: PipelineBucketKey[];
    totalEpisodes: number;
    totalStuckEpisodes: number;
    stageTotals: Record<PipelineBucketKey, number>;
    directors: DirectorPipelineRowDto[];
  };
  receiptsOverTime: {
    totalVerifiedReceipts: number;
    unreceiptedAttemptCount: number;
    days: string[];
    series: ReceiptDirectorSeriesDto[];
    recentReceipts: VerifiedReceiptSummaryDto[];
  };
  approvalQueue: {
    fiveHourWindowMs: number;
    summary: {
      waitingCount: number;
      pendingNotificationCount: number;
      withinWindowCount: number;
      windowExpiredCount: number;
      decidedCount: number;
      oldestWaitingAgeMs: number | null;
    };
    waiting: ApprovalQueueItemDto[];
    recentDecisions: ApprovalQueueItemDto[];
  };
  quotaAndCost: {
    youtubePool: {
      totalUsedUnits: number;
      totalReservedUnits: number;
      configuredLimitUnits: number | null;
      activeDirectorsCount: number;
      starvationRiskCount: number;
      directors: YoutubeDirectorQuotaDto[];
    };
    freeTier: {
      providers: FreeTierProviderRollupDto[];
      byDirector: FreeTierDirectorUsageDto[];
    };
    cost: {
      byDirector: DirectorCostSummaryDto[];
    };
  };
  platformMatrix: {
    platforms: string[];
    rows: PlatformMatrixRowDto[];
  };
}
