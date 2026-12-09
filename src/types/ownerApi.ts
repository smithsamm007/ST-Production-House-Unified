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

export interface ApprovalCaptionSnapshotDto {
  title: string | null;
  channelName: string | null;
  season: number | null;
  episode: number | null;
  generationMode: string | null;
}

export interface ApprovalCard {
  approvalId: string;
  directorId: string;
  universeId: string | null;
  packageId: string | null;
  requestedAction: string;
  artifactSha256: string;
  destinations: string[];
  captionSnapshot?: ApprovalCaptionSnapshotDto | null;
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

export interface ProductionArtifactDto {
  id: string;
  releaseId: string;
  stage: string;
  providerKey: string | null;
  generationMode: string;
  model: string | null;
  durationSeconds: number | null;
  sizeBytes: number | null;
  sha256: string | null;
  ffprobeVerified: boolean;
  storageKey: string | null;
  createdAt: string | null;
}

export interface ProductionArtifactDetailDto extends ProductionArtifactDto {
  content: Record<string, unknown> | null;
}

export interface ProductionEventDto {
  id: string;
  releaseId: string;
  stage: string;
  eventType: string;
  detail: Record<string, unknown> | null;
  createdAt: string | null;
}

export interface ProductionDetailDto {
  release: {
    id: string;
    channelId: string;
    agentId?: string;
    channelSlug?: string | null;
    channelName?: string | null;
    title: string;
    season: number;
    episode: number;
    status: string;
    createdAt: string | null;
  };
  events: ProductionEventDto[];
  artifacts: ProductionArtifactDto[];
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

export interface FleetDestinationCapacityDto {
  destinationsPerDirector: number;
  destinations: string[];
  registeredDirectors: number;
  theoreticalMaxDirectors: number;
  theoreticalMaxSlots: number;
  configuredCapacitySlots: number;
  configuredSlots: number;
  unconfiguredSlots: number;
  connectedSlots: number;
  approvedPrivateSlots: number;
  liveEnabledSlots: number;
  operationalClaimPolicy: string;
}

export interface PlatformMatrixRowDto {
  directorId: string;
  displayLabel: string;
  channelSlug: string | null;
  hasChannel: boolean;
  platforms: Record<
    string,
    {
      state: MatrixCellState;
      handle: string | null;
      receipts?: number;
      sharesOAuthWith?: string | null;
    }
  >;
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
    destinationCapacity?: FleetDestinationCapacityDto;
    rows: PlatformMatrixRowDto[];
  };
}

export interface SpecialistWorkerModeDto {
  id: string;
  label: string;
  stages: string[];
  capabilities: string[];
  executionModel: string;
  requiresOwnerApproval: boolean;
}

export interface BrainTemplateSpecDto {
  templateVersion: string;
  ownership: {
    ECC: { responsibility: string; scope: string[]; runsDailyProduction: boolean };
    HERMES: { responsibility: string; scope: string[]; canOverrideOwnerAuthority: boolean };
    DIRECTOR: { responsibility: string; scope: string[]; isolatedFromOtherDirectors: boolean };
  };
  scaleArchitecture: {
    maxDirectors: number;
    destinationsPerDirector: number;
    totalConfiguredDestinationCapacity: number;
    specialistModesPerDirector: number;
    theoreticalRoleCombinations: number;
    liveRuntimeProcesses: number;
    executionModel: string;
    referencePilotDirectorId: string;
  };
  canonicalDestinations: string[];
  specialistWorkerModes: SpecialistWorkerModeDto[];
  pillars: string[];
}

export interface DirectorBrainSlotDto {
  destination: string;
  label: string;
  formats: string[];
  underlyingAccountPlatform: string;
  sharesOAuthWith: string | null;
  sharingYoutubeOAuth: boolean;
  accountStatus: string;
  distributionStatus: string;
  publicAccountName: string | null;
  lastVerifiedAt: string | null;
}

export interface DirectorBrainDto {
  directorId: string;
  displayLabel?: string;
  persisted?: boolean;
  templateVersion: string;
  instantiationMode: string;
  referencePilot: boolean;
  status: string;
  executionModel: string;
  enabledWorkerModes: string[];
  charter: {
    niche: string | null;
    language: string;
    targetAudience: string | null;
    visualStyle: string | null;
    narrativeStyle: string | null;
    ownerDecisionNote: string | null;
  };
  memory: {
    worldContinuityRef: string | null;
    characterIds: string[];
    pastEpisodesCount: number;
    performanceSignalsSummary: string | null;
    isolationScope: string;
  };
  voiceAndStyleRules: {
    narrationTone: string | null;
    captionRules: string[];
    disclosureRules: string[];
  };
  commercialProfile: {
    brandFit: string | null;
    exclusions: string[];
    offersSummary: string | null;
  };
  platformSlots: DirectorBrainSlotDto[];
  slotSummary: {
    totalSlots: number;
    configuredSlots: number;
    connectedSlots: number;
    liveEnabledSlots: number;
  };
  observedCounts?: {
    worldBibles: number;
    characterReferences: number;
    commercialPrograms: number;
    configuredDestinationSlots: number;
    totalDestinationCapacity: number;
  };
  updatedAt: string | null;
}

/* ------------------------------- G1 / G3 / G5 Distribution & Capabilities */

export interface DistributionProfileDto {
  id: string | null;
  directorId: string;
  platform: string;
  destination: string;
  underlyingAccountPlatform?: string;
  sharesOAuthWith?: string | null;
  accountRef: string | null;
  accountOwner: string | null;
  language: string;
  region: string;
  allowedFormats: string[];
  disclosureDefaults: string | null;
  status: string;
  suspensionReason: string | null;
  receiptId: string | null;
  charterVersion: number;
  oauthConnectionId: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface DistributionAuditEventDto {
  id: string | null;
  directorId: string;
  platform: string;
  fromStatus: string | null;
  toStatus: string;
  reason: string;
  receiptId: string | null;
  actorRole: string;
  charterVersion: number;
  createdAt: string | null;
}

export interface PlatformCapabilityDto {
  id: string | null;
  directorId: string;
  platform: string;
  feature: string;
  supportState: string;
  mediaSpecs: Record<string, unknown>;
  evidenceReceiptId: string | null;
  observedAt: string | null;
  updatedAt: string | null;
}

export interface ComplianceAuditDto {
  id: string | null;
  directorId: string;
  platform: string;
  auditKind: string;
  status: string;
  evidenceRef: string | null;
  notes: string | null;
  updatedAt: string | null;
}

/* ----------------------------------------------------- G4 Shared Quotas */

export interface SharedQuotaPoolDto {
  id: string | null;
  platform: string;
  poolKey: string;
  dailyLimitUnits: number;
  reservedHeadroomUnits: number;
  perDirectorFairShareUnits: number;
  usedUnits: number;
  reservedUnits: number;
  allocatableUnits: number;
  remainingUnits: number;
  resetAt: string | null;
  status: string;
  updatedAt: string | null;
}

export interface SharedQuotaReservationDto {
  id: string | null;
  poolId: string | null;
  platform: string;
  poolKey: string;
  directorId: string;
  operationKey: string;
  units: number;
  idempotencyKey: string;
  status: string;
  reason: string | null;
  createdAt: string | null;
  resolvedAt: string | null;
}

/* ------------------------------------------- G2 Commercial & 9-Class P&L */

export interface CommercialProgramDto {
  id: string;
  directorId: string;
  streamType: string;
  title: string;
  counterpartyName: string | null;
  productIdentity: string | null;
  promoteMainVideo: boolean;
  disclosureText: string | null;
  rightsVerified: boolean;
  ownerApprovalRef: string | null;
  status: string;
  metadata: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface CommercialLedgerEntryDto {
  id: string;
  directorId: string;
  programId: string | null;
  entryClass: string;
  currency: string;
  amountMinor: number;
  occurredOn: string;
  sourceReference: string;
  artifactSha256: string | null;
  releaseId: string | null;
  disclosureVerified: boolean;
  ownerApprovalRef: string | null;
  notes: string | null;
  createdAt: string;
}

export interface CommercialCurrencySummaryDto {
  currency: string;
  classes: Record<string, number>;
  actualVerified: {
    earnedRevenueMinor: number;
    verifiedPlatformRevenueMinor: number;
    affiliateCommissionMinor: number;
    receivedPaymentMinor: number;
    contractedRevenueMinor: number;
    operatingCostMinor: number;
    providerCostMinor: number;
    totalCostsMinor: number;
    cashProfitLossMinor: number;
  };
  nonActualExcludedFromPnl: {
    excludedFromPnl: boolean;
    estimatedRevenueMinor: number;
    potentialRevenueMinor: number;
    totalNonActualMinor: number;
  };
}

export interface CommercialSummaryDto {
  reportingRule: string;
  estimatedExcludedFromPnl: boolean;
  currencies: Record<string, CommercialCurrencySummaryDto>;
}

/* ------------------------------------------- G11 HERMES -> ECC Queue */

export interface EccRequestDto {
  id: string;
  requestNumber: number;
  requestingDomain: string;
  title: string;
  motivationEvidence: Record<string, unknown>;
  affectedSystems: string[];
  acceptanceTest: string;
  authorityClass: string;
  ownerApprovalRef: string | null;
  priority: string;
  status: string;
  triageNote: string | null;
  triageActor: string | null;
  blockerReason: string | null;
  closureEvidence: Record<string, unknown> | null;
  closedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/* ------------------------------------------- G6/G7 Continuity & Worlds */

export interface WorldBibleDto {
  id: string | null;
  ownerId?: string;
  directorId: string;
  worldKey: string;
  universeName: string;
  settingSummary: string;
  canonicalRules: string[];
  timelineEpoch: string | null;
  version: number;
  previousVersionId: string | null;
  contentSha256: string;
  createdAt: string | null;
}

export interface CharacterReferenceDto {
  id: string | null;
  ownerId?: string;
  directorId: string;
  characterKey: string;
  displayName: string;
  characterRecordId: string;
  characterVersion: number;
  referenceType: string;
  referenceArtifactSha256: string;
  referenceVerification: string;
  assetSha256?: string;
  verificationState?: string;
  appearanceAnchor: string;
  wardrobeAnchor: string | null;
  paletteTokens: string[];
  continuitySha256: string;
  createdAt: string | null;
}

/* ------------------------------------------- G10 Production Telemetry */

export interface ProductionTelemetryRowDto {
  id: string | null;
  directorId: string;
  idempotencyKey: string;
  releaseId: string;
  productionRunId: string;
  artifactSha256: string | null;
  completedVideoSeconds: number | null;
  completedVideoStatus: string;
  renderWallClockMs: number | null;
  renderWallClockStatus: string;
  vcpuMinutes: number | null;
  vcpuMinutesStatus: string;
  gpuMinutes: number | null;
  gpuMinutesStatus: string;
  storageBytesWritten: number | null;
  storageBytesWrittenStatus: string;
  storageBytesRetained: number | null;
  storageBytesRetainedStatus: string;
  objectCount: number | null;
  objectCountStatus: string;
  bandwidthBytes: number | null;
  bandwidthStatus: string;
  providerQuotaUsage: { provider: string; unit: string; unitsConsumed: number }[];
  costBasis: string;
  currency: string | null;
  recordedCostMinor: number | null;
  costPerCompletedMinuteMinor: number | null;
  costPerCompletedMinuteStatus: string;
  environmentLabel: string;
  measurementConditions: Record<string, unknown>;
}

export interface TelemetrySummaryDto {
  runCount: number;
  runsCount?: number;
  measuredDurationRuns: number;
  totalCompletedVideoSeconds: number | null;
  measuredWallClockRuns: number;
  totalRenderWallClockMs: number | null;
  measuredVcpuRuns: number;
  totalVcpuMinutes: number | null;
  measuredGpuRuns: number;
  totalGpuMinutes: number | null;
  measuredStorageRuns: number;
  totalStorageBytesWritten: number | null;
  totalStorageBytesRetained: number | null;
  measuredBandwidthRuns: number;
  totalBandwidthBytes: number | null;
  averageStorageBytesPerCompletedMinute: number | null;
  averageWallClockSecondsPerCompletedMinute: number | null;
  unknownMetricRuns: number;
  byCurrency: Record<string, unknown>;
  providerQuotaTotals: { provider: string; unit: string; totalUnitsConsumed: number }[];
}

/* ------------------------------------------------- G9 Localization */

export interface LocalizationPackageDto {
  id: string | null;
  directorId: string;
  sourceReleaseId: string;
  sourceLanguage: string;
  targetLanguage: string;
  localizedTitle: string;
  localizedDisclosure: string | null;
  voiceProfileRef: string;
  subtitleFormat: string;
  scriptAdaptationStatus: string;
  dubbingStatus: string;
  packagingStatus: string;
  sourceArtifactSha256: string | null;
  packageSha256: string;
  overwritesSourceArtifact: boolean;
}

/* ------------------------------------------- G14/G15 Acceptance & Capacity */

export interface AcceptanceEvaluationDto {
  evaluatedAt: string;
  runtimeTruth: {
    storageMode: string;
    isDemoStorage: boolean;
    durableCloudOperational: boolean;
    watchdogSpanHours: number;
    watchdogHeartbeatsCount: number;
  };
  acceptanceConditions: {
    id: string;
    title: string;
    status: string;
    evidence: string;
  }[];
  measurements: {
    id: string;
    name: string;
    status: string;
    count: number;
  }[];
  maximumSustainableVolume: {
    youtubeUploadsPerDayCeiling: number | null;
    youtubePoolDailyLimitUnits: number | null;
    assumptionUnitsPerUpload: number;
    measuredTotals: {
      telemetryRuns: number;
      completedVideoSeconds: number;
    };
  };
}

