import React, { useState } from "react";
import type { Agent } from "../types/models";
import type {
  AcceptanceEvaluationDto,
  CharacterReferenceDto,
  EccRequestDto,
  LocalizationPackageDto,
  ProductionTelemetryRowDto,
  TelemetrySummaryDto,
  WorldBibleDto,
} from "../types/ownerApi";
import type { DataSourceStatus } from "../types/dataState";
import { MetricCard, StatusBadge, StatusTone } from "../components/StatusBadge";
import { DataSourceNotice, ScreenHeader } from "../components/DataSourceBadge";

interface OperationsScreenProps {
  agents: Agent[];
  selectedAgentId: string;
  onSelectAgent: (agentId: string) => void;
  acceptanceEvaluation: AcceptanceEvaluationDto | null;
  acceptanceStatus: DataSourceStatus;
  eccRequests: EccRequestDto[];
  eccStatus: DataSourceStatus;
  worlds: WorldBibleDto[];
  characterReferences: CharacterReferenceDto[];
  continuityStatus: DataSourceStatus;
  telemetryRows: ProductionTelemetryRowDto[];
  telemetrySummary: TelemetrySummaryDto | null;
  telemetryStatus: DataSourceStatus;
  localizationPackages: LocalizationPackageDto[];
  localizationStatus: DataSourceStatus;
  onRefreshAcceptance: () => void;
  onRefreshEcc: () => void;
  onSubmitEcc: (payload: Record<string, unknown>) => Promise<void>;
  onTriageEcc: (id: string, payload: Record<string, unknown>) => Promise<void>;
  onSaveWorld: (payload: Record<string, unknown>) => Promise<void>;
  onRecordTelemetry: (payload: Record<string, unknown>) => Promise<void>;
  onUpsertLocalization: (payload: Record<string, unknown>) => Promise<void>;
  busy: boolean;
}

type OpsTab = "acceptance" | "ecc" | "continuity" | "telemetry" | "localization";

const CANONICAL_LANGUAGES = [
  { code: "en", label: "English (en)" },
  { code: "hi", label: "Hindi (hi)" },
  { code: "es", label: "Spanish (es)" },
  { code: "fr", label: "French (fr)" },
  { code: "de", label: "German (de)" },
  { code: "ja", label: "Japanese (ja)" },
  { code: "ko", label: "Korean (ko)" },
  { code: "pt", label: "Portuguese (pt)" },
  { code: "ar", label: "Arabic (ar)" },
  { code: "zh-hans", label: "Chinese Simplified (zh-hans)" },
];

function toneForVerdict(status: string): StatusTone {
  const s = status.toUpperCase();
  if (s === "MET" || s === "VERIFIED" || s === "MEASURED" || s === "CLOSED_VERIFIED") return "ok";
  if (s === "NOT_MET" || s === "REJECTED" || s === "FAILED") return "bad";
  return "warn";
}

export const OperationsScreen: React.FC<OperationsScreenProps> = ({
  agents,
  selectedAgentId,
  onSelectAgent,
  acceptanceEvaluation,
  acceptanceStatus,
  eccRequests,
  eccStatus,
  worlds,
  characterReferences,
  continuityStatus,
  telemetryRows,
  telemetrySummary,
  telemetryStatus,
  localizationPackages,
  localizationStatus,
  onRefreshAcceptance,
  onRefreshEcc,
  onSubmitEcc,
  onTriageEcc,
  onSaveWorld,
  onRecordTelemetry,
  onUpsertLocalization,
  busy,
}) => {
  const [tab, setTab] = useState<OpsTab>("acceptance");

  // ECC Request form
  const [eccDomain, setEccDomain] = useState("production");
  const [eccTitle, setEccTitle] = useState("");
  const [eccAffected, setEccAffected] = useState("src/media/assemblyPlan.js");
  const [eccTest, setEccTest] = useState("npm test");

  // World Bible form
  const [worldKey, setWorldKey] = useState("main-universe");
  const [universeName, setUniverseName] = useState("");
  const [settingSummary, setSettingSummary] = useState("");
  const [timelineEpoch, setTimelineEpoch] = useState("");

  // Telemetry form
  const [telRunId, setTelRunId] = useState("run-manual-01");
  const [telSeconds, setTelSeconds] = useState(1800);
  const [telVcpu, setTelVcpu] = useState(12.5);
  const [telBandwidthBytes, setTelBandwidthBytes] = useState(52428800);
  const [telCostBasis, setTelCostBasis] = useState("free_tier_zero_direct");

  // Localization sibling package form
  const [locReleaseId, setLocReleaseId] = useState("rel-ep01");
  const [locSourceLang, setLocSourceLang] = useState("en");
  const [locTargetLang, setLocTargetLang] = useState("hi");
  const [locTitle, setLocTitle] = useState("");
  const [locSubtitleFormat, setLocSubtitleFormat] = useState("srt");

  return (
    <div className="space-y-5">
      <ScreenHeader
        title="Operations: Acceptance (A1–A8 / M1–M11), ECC Queue, Continuity, Telemetry &amp; Localization"
        subtitle="Unified engineering control surface for truthful verification verdicts, HERMES → ECC requests, world/character continuity, measured compute cost, and sibling dubbing packages."
        status={acceptanceStatus}
        onRefresh={onRefreshAcceptance}
      />

      {/* Sub-navigation tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1E2A40] pb-3">
        <div className="flex flex-wrap gap-2">
          {(
            [
              ["acceptance", "Acceptance & Capacity (G14/G15)"],
              ["ecc", "HERMES → ECC Queue (G11)"],
              ["continuity", "Continuity & Worlds (G6/G7)"],
              ["telemetry", "Resource & Cost Telemetry (G10)"],
              ["localization", "Localization & Dubs (G9)"],
            ] as [OpsTab, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer transition-colors ${
                tab === id
                  ? "bg-[#4F8CFF]/15 border-[#4F8CFF] text-[#22D3EE]"
                  : "bg-[#0D1420] border-[#1E2A40] text-[#8D9AB3] hover:text-[#E8EEF8]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <select
          value={selectedAgentId}
          onChange={(e) => onSelectAgent(e.target.value)}
          className="px-2.5 py-1.5 rounded bg-[#0D1420] border border-[#1E2A40] text-xs font-mono text-[#E8EEF8]"
        >
          {agents.map((a) => (
            <option key={a.id} value={a.id}>
              Director {a.id}
            </option>
          ))}
        </select>
      </div>

      {/* TAB 1: Acceptance A1-A8 & M1-M11 */}
      {tab === "acceptance" && (
        <div className="space-y-5">
          {!acceptanceEvaluation ? (
            <DataSourceNotice status={acceptanceStatus} title="acceptance evaluation" onRetry={onRefreshAcceptance} />
          ) : (
            <>
              <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <MetricCard
                  label="Storage Custody"
                  value={acceptanceEvaluation.runtimeTruth.storageMode}
                  subtext={
                    acceptanceEvaluation.runtimeTruth.durableCloudOperational
                      ? "24h+ Cloud Watchdog Verified"
                      : "Pending live PG15 24h watchdog soak"
                  }
                  tone={acceptanceEvaluation.runtimeTruth.durableCloudOperational ? "ok" : "warn"}
                />
                <MetricCard
                  label="Watchdog Span"
                  value={`${acceptanceEvaluation.runtimeTruth.watchdogSpanHours}h`}
                  subtext={`${acceptanceEvaluation.runtimeTruth.watchdogHeartbeatsCount} heartbeat(s)`}
                  tone="info"
                />
                <MetricCard
                  label="Sustainable YouTube Ceiling"
                  value={
                    acceptanceEvaluation.maximumSustainableVolume.youtubeUploadsPerDayCeiling !== null
                      ? `${acceptanceEvaluation.maximumSustainableVolume.youtubeUploadsPerDayCeiling}/day`
                      : "unmeasured"
                  }
                  subtext={
                    acceptanceEvaluation.maximumSustainableVolume.youtubePoolDailyLimitUnits
                      ? `Pool ${acceptanceEvaluation.maximumSustainableVolume.youtubePoolDailyLimitUnits} units (${acceptanceEvaluation.maximumSustainableVolume.assumptionUnitsPerUpload}/upload)`
                      : "Configure YouTube shared quota pool to derive"
                  }
                  tone={
                    acceptanceEvaluation.maximumSustainableVolume.youtubeUploadsPerDayCeiling !== null
                      ? "ok"
                      : "warn"
                  }
                />
                <MetricCard
                  label="Measured Telemetry Runs"
                  value={acceptanceEvaluation.maximumSustainableVolume.measuredTotals.telemetryRuns}
                  subtext={`${Math.round(
                    acceptanceEvaluation.maximumSustainableVolume.measuredTotals.completedVideoSeconds / 60
                  )} completed min`}
                  tone="info"
                />
              </section>

              <section className="bg-[#0D1420] border border-[#1E2A40] rounded-xl p-5 space-y-3">
                <h2 className="text-sm font-bold font-display text-[#E8EEF8]">
                  Acceptance Conditions (Blueprint §19.9 A1–A8)
                </h2>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {acceptanceEvaluation.acceptanceConditions.map((cond) => (
                    <div key={cond.id} className="bg-[#101A2B] border border-[#1E2A40] rounded-lg p-3.5 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[#E8EEF8]">
                          <span className="font-mono text-[#22D3EE] mr-1.5">{cond.id}</span>
                          {cond.title}
                        </span>
                        <StatusBadge label={cond.status} tone={toneForVerdict(cond.status)} />
                      </div>
                      <p className="text-[11px] text-[#8D9AB3]">{cond.evidence}</p>
                    </div>
                  ))}
                </div>
              </section>

              <section className="bg-[#0D1420] border border-[#1E2A40] rounded-xl p-5 space-y-3">
                <h2 className="text-sm font-bold font-display text-[#E8EEF8]">
                  Quantitative Verification Matrix (M1–M11)
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {acceptanceEvaluation.measurements.map((m) => (
                    <div key={m.id} className="bg-[#101A2B] border border-[#1E2A40] rounded-lg px-3 py-2.5 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-[#E8EEF8] truncate">
                          <span className="font-mono text-[#22D3EE] mr-1">{m.id}</span> {m.name}
                        </div>
                        <div className="text-[11px] font-mono text-[#8D9AB3] tabular-nums">records: {m.count}</div>
                      </div>
                      <StatusBadge label={m.status} tone={toneForVerdict(m.status)} />
                    </div>
                  ))}
                </div>
              </section>
            </>
          )}
        </div>
      )}

      {/* TAB 2: HERMES -> ECC Queue (G11) */}
      {tab === "ecc" && (
        <div className="space-y-4">
          {eccStatus.state !== "live" && eccStatus.state !== "stale" ? (
            <DataSourceNotice status={eccStatus} title="HERMES → ECC Engineering Queue" onRetry={onRefreshEcc} />
          ) : (
            <>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void onSubmitEcc({
                    idempotencyKey: `ecc-console-${Date.now()}`,
                    requestingDomain: eccDomain,
                    title: eccTitle.trim(),
                    motivationEvidence: { source: "owner_console", summary: eccTitle.trim() },
                    affectedSystems: eccAffected.split(",").map((s) => s.trim()).filter(Boolean),
                    acceptanceTest: eccTest.trim(),
                    authorityClass: "ecc_engineering",
                    priority: "normal",
                  });
                  setEccTitle("");
                }}
                className="bg-[#0D1420] border border-[#1E2A40] rounded-xl p-4 grid grid-cols-1 md:grid-cols-4 gap-3"
              >
                <select
                  value={eccDomain}
                  onChange={(e) => setEccDomain(e.target.value)}
                  className="px-2.5 py-1.5 rounded bg-[#070B12] border border-[#1E2A40] text-xs text-[#E8EEF8]"
                >
                  <option value="production">production</option>
                  <option value="media">media</option>
                  <option value="publishing">publishing</option>
                  <option value="reliability">reliability</option>
                  <option value="security">security</option>
                </select>
                <input
                  type="text"
                  required
                  value={eccTitle}
                  onChange={(e) => setEccTitle(e.target.value)}
                  placeholder="Engineering request title"
                  className="px-2.5 py-1.5 rounded bg-[#070B12] border border-[#1E2A40] text-xs text-[#E8EEF8]"
                />
                <input
                  type="text"
                  required
                  value={eccAffected}
                  onChange={(e) => setEccAffected(e.target.value)}
                  placeholder="Affected systems (comma separated)"
                  className="px-2.5 py-1.5 rounded bg-[#070B12] border border-[#1E2A40] text-xs font-mono text-[#E8EEF8]"
                />
                <input
                  type="text"
                  required
                  value={eccTest}
                  onChange={(e) => setEccTest(e.target.value)}
                  placeholder="Acceptance verification command"
                  className="px-2.5 py-1.5 rounded bg-[#070B12] border border-[#1E2A40] text-xs font-mono text-[#E8EEF8] md:col-span-3"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="px-3 py-1.5 rounded bg-[#4F8CFF]/20 border border-[#4F8CFF]/50 text-xs font-semibold text-[#22D3EE] cursor-pointer"
                >
                  Submit ECC Request
                </button>
              </form>

              <div className="space-y-2.5">
                {eccRequests.length === 0 ? (
                  <p className="text-xs text-[#8D9AB3]">No engineering requests in queue.</p>
                ) : (
                  eccRequests.map((req) => (
                    <div key={req.id} className="bg-[#0D1420] border border-[#1E2A40] rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs text-[#22D3EE]">#{req.requestNumber}</span>
                          <span className="text-xs font-bold text-[#E8EEF8]">{req.title}</span>
                          <StatusBadge label={req.status} tone={toneForVerdict(req.status)} />
                        </div>
                        <div className="text-[11px] text-[#8D9AB3] font-mono">
                          {req.requestingDomain} · {req.authorityClass} · systems: {req.affectedSystems.join(", ")}
                        </div>
                      </div>
                      {req.status === "SUBMITTED" && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void onTriageEcc(req.id, {
                              targetStatus: "TRIAGED",
                              actorRole: "ECC",
                              triageNote: "Accepted into engineering queue",
                            })
                          }
                          className="px-3 py-1 rounded border border-[#22D3EE]/40 text-xs text-[#22D3EE] cursor-pointer"
                        >
                          Triage → TRIAGED
                        </button>
                      )}
                    </div>
                  ))
                )}
              </div>
            </>
          )}
        </div>
      )}

      {/* TAB 3: Continuity G6/G7 */}
      {tab === "continuity" && (
        <div className="space-y-4">
          {continuityStatus.state !== "live" && continuityStatus.state !== "stale" ? (
            <DataSourceNotice status={continuityStatus} title={`continuity (${selectedAgentId})`} onRetry={onRefreshAcceptance} />
          ) : (
            <>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void onSaveWorld({
                    agentId: selectedAgentId,
                    worldKey: worldKey.trim(),
                    universeName: universeName.trim(),
                    settingSummary: settingSummary.trim(),
                    timelineEpoch: timelineEpoch.trim() || null,
                    canonicalRules: ["Preserve recurring character wardrobe and colour palette"],
                  });
                  setUniverseName("");
                  setSettingSummary("");
                }}
                className="bg-[#0D1420] border border-[#1E2A40] rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3"
              >
                <input
                  type="text"
                  required
                  value={worldKey}
                  onChange={(e) => setWorldKey(e.target.value)}
                  placeholder="world-key (slug)"
                  className="px-2.5 py-1.5 rounded bg-[#070B12] border border-[#1E2A40] text-xs font-mono text-[#E8EEF8]"
                />
                <input
                  type="text"
                  required
                  value={universeName}
                  onChange={(e) => setUniverseName(e.target.value)}
                  placeholder="Universe Display Name"
                  className="px-2.5 py-1.5 rounded bg-[#070B12] border border-[#1E2A40] text-xs text-[#E8EEF8]"
                />
                <input
                  type="text"
                  value={timelineEpoch}
                  onChange={(e) => setTimelineEpoch(e.target.value)}
                  placeholder="Timeline Epoch (optional)"
                  className="px-2.5 py-1.5 rounded bg-[#070B12] border border-[#1E2A40] text-xs text-[#E8EEF8]"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="px-3 py-1.5 rounded bg-[#4F8CFF]/20 border border-[#4F8CFF]/50 text-xs font-semibold text-[#22D3EE] cursor-pointer"
                >
                  Save World Bible Version
                </button>
                <input
                  type="text"
                  required
                  value={settingSummary}
                  onChange={(e) => setSettingSummary(e.target.value)}
                  placeholder="Canonical world setting & lore rules summary"
                  className="sm:col-span-2 lg:col-span-4 px-2.5 py-1.5 rounded bg-[#070B12] border border-[#1E2A40] text-xs text-[#E8EEF8]"
                />
              </form>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="bg-[#0D1420] border border-[#1E2A40] rounded-xl p-4 space-y-2.5">
                  <h3 className="text-xs font-bold uppercase text-[#8D9AB3]">World Bibles ({worlds.length})</h3>
                  {worlds.map((w) => (
                    <div key={w.id} className="bg-[#101A2B] border border-[#1E2A40] rounded p-3 space-y-1 text-xs">
                      <div className="flex justify-between">
                        <span className="font-bold text-[#E8EEF8]">{w.universeName} (v{w.version})</span>
                        <span className="font-mono text-[#22D3EE]">{w.worldKey}</span>
                      </div>
                      <p className="text-[11px] text-[#8D9AB3]">{w.settingSummary}</p>
                      <div className="font-mono text-[10px] text-[#34D399] truncate">sha256: {w.contentSha256}</div>
                    </div>
                  ))}
                </div>

                <div className="bg-[#0D1420] border border-[#1E2A40] rounded-xl p-4 space-y-2.5">
                  <h3 className="text-xs font-bold uppercase text-[#8D9AB3]">
                    Character Reference Sets ({characterReferences.length})
                  </h3>
                  {characterReferences.map((c) => (
                    <div key={c.id} className="bg-[#101A2B] border border-[#1E2A40] rounded p-3 flex items-center justify-between text-xs gap-2">
                      <div className="min-w-0">
                        <div className="font-mono text-[#E8EEF8] truncate">{c.characterKey} · {c.referenceType}</div>
                        <div className="text-[10px] font-mono text-[#8D9AB3] truncate">{c.referenceArtifactSha256 ?? c.assetSha256 ?? "—"}</div>
                      </div>
                      <StatusBadge
                        label={c.referenceVerification ?? c.verificationState ?? "UNVERIFIED"}
                        tone={toneForVerdict(c.referenceVerification ?? c.verificationState ?? "UNVERIFIED")}
                      />
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* TAB 4: Telemetry G10 */}
      {tab === "telemetry" && (
        <div className="space-y-4">
          {telemetryStatus.state !== "live" && telemetryStatus.state !== "stale" ? (
            <DataSourceNotice status={telemetryStatus} title="production telemetry" onRetry={onRefreshAcceptance} />
          ) : (
            <>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <MetricCard label="Telemetry Runs" value={telemetrySummary?.runCount ?? telemetrySummary?.runsCount ?? 0} tone="info" />
                <MetricCard
                  label="Completed Video"
                  value={
                    telemetrySummary?.totalCompletedVideoSeconds != null
                      ? `${Math.round(telemetrySummary.totalCompletedVideoSeconds / 60)} min`
                      : "unmeasured"
                  }
                  tone="ok"
                />
                <MetricCard
                  label="Compute vCPU Min"
                  value={telemetrySummary?.totalVcpuMinutes ?? "unmeasured"}
                  tone="info"
                />
                <MetricCard
                  label="Bandwidth Used"
                  value={
                    telemetrySummary?.totalBandwidthBytes != null
                      ? `${(telemetrySummary.totalBandwidthBytes / (1024 * 1024)).toFixed(2)} MB`
                      : "unmeasured"
                  }
                  tone="info"
                />
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void onRecordTelemetry({
                    directorId: selectedAgentId,
                    idempotencyKey: `tel-${selectedAgentId}-${Date.now()}`,
                    releaseId: `rel-${selectedAgentId}`,
                    productionRunId: telRunId.trim(),
                    completedVideoSeconds: Number(telSeconds),
                    vcpuMinutes: Number(telVcpu),
                    bandwidthBytes: Number(telBandwidthBytes),
                    costBasis: telCostBasis,
                    recordedCostMinor: telCostBasis === "free_tier_zero_direct" ? 0 : null,
                    environmentLabel: "cloud_worker",
                  });
                }}
                className="bg-[#0D1420] border border-[#1E2A40] rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5"
              >
                <input
                  type="text"
                  value={telRunId}
                  onChange={(e) => setTelRunId(e.target.value)}
                  placeholder="Production Run ID"
                  className="px-2.5 py-1.5 rounded bg-[#070B12] border border-[#1E2A40] text-xs font-mono text-[#E8EEF8]"
                />
                <input
                  type="number"
                  min={1}
                  value={telSeconds}
                  onChange={(e) => setTelSeconds(Number(e.target.value))}
                  placeholder="Completed sec"
                  className="px-2.5 py-1.5 rounded bg-[#070B12] border border-[#1E2A40] text-xs tabular-nums text-[#E8EEF8]"
                />
                <input
                  type="number"
                  step="0.1"
                  value={telVcpu}
                  onChange={(e) => setTelVcpu(Number(e.target.value))}
                  placeholder="vCPU min"
                  className="px-2.5 py-1.5 rounded bg-[#070B12] border border-[#1E2A40] text-xs tabular-nums text-[#E8EEF8]"
                />
                <input
                  type="number"
                  min={0}
                  value={telBandwidthBytes}
                  onChange={(e) => setTelBandwidthBytes(Number(e.target.value))}
                  placeholder="Bandwidth bytes"
                  className="px-2.5 py-1.5 rounded bg-[#070B12] border border-[#1E2A40] text-xs tabular-nums text-[#E8EEF8]"
                />
                <div className="flex gap-2">
                  <select
                    value={telCostBasis}
                    onChange={(e) => setTelCostBasis(e.target.value)}
                    className="px-2 py-1.5 rounded bg-[#070B12] border border-[#1E2A40] text-xs text-[#E8EEF8] flex-1"
                  >
                    <option value="free_tier_zero_direct">free_tier_zero_direct</option>
                    <option value="unknown">unknown</option>
                  </select>
                  <button
                    type="submit"
                    disabled={busy}
                    className="px-3 py-1.5 rounded bg-[#4F8CFF]/20 border border-[#4F8CFF]/50 text-xs font-semibold text-[#22D3EE] cursor-pointer"
                  >
                    Log
                  </button>
                </div>
              </form>

              <div className="space-y-2">
                {telemetryRows.map((row) => (
                  <div key={row.id} className="bg-[#0D1420] border border-[#1E2A40] rounded-lg px-3.5 py-2.5 flex flex-wrap justify-between gap-2 text-xs font-mono tabular-nums">
                    <span>{row.directorId} · {row.productionRunId} ({row.costBasis})</span>
                    <span className="text-[#8D9AB3]">
                      {row.completedVideoSeconds ?? "unmeasured"}s · vCPU {row.vcpuMinutes ?? "unmeasured"}m · BW {row.bandwidthBytes ?? "unmeasured"}B · cost/min: {row.costPerCompletedMinuteStatus}
                    </span>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {/* TAB 5: Localization & Sibling Packages (G9) */}
      {tab === "localization" && (
        <div className="space-y-4">
          {localizationStatus.state !== "live" && localizationStatus.state !== "stale" ? (
            <DataSourceNotice status={localizationStatus} title="multi-language localization" onRetry={onRefreshAcceptance} />
          ) : (
            <>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void onUpsertLocalization({
                    directorId: selectedAgentId,
                    sourceReleaseId: locReleaseId.trim(),
                    sourceLanguage: locSourceLang,
                    targetLanguage: locTargetLang,
                    localizedTitle: locTitle.trim() || `Sibling dub (${locTargetLang})`,
                    subtitleFormat: locSubtitleFormat,
                    scriptAdaptationStatus: "ready",
                    dubbingStatus: "planned",
                    packagingStatus: "planned",
                  });
                  setLocTitle("");
                }}
                className="bg-[#0D1420] border border-[#1E2A40] rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5"
              >
                <input
                  type="text"
                  required
                  value={locReleaseId}
                  onChange={(e) => setLocReleaseId(e.target.value)}
                  placeholder="Source Release ID"
                  className="px-2.5 py-1.5 rounded bg-[#070B12] border border-[#1E2A40] text-xs font-mono text-[#E8EEF8]"
                />
                <select
                  value={locSourceLang}
                  onChange={(e) => setLocSourceLang(e.target.value)}
                  className="px-2 py-1.5 rounded bg-[#070B12] border border-[#1E2A40] text-xs text-[#E8EEF8]"
                >
                  {CANONICAL_LANGUAGES.map((l) => (
                    <option key={l.code} value={l.code}>From: {l.label}</option>
                  ))}
                </select>
                <select
                  value={locTargetLang}
                  onChange={(e) => setLocTargetLang(e.target.value)}
                  className="px-2 py-1.5 rounded bg-[#070B12] border border-[#1E2A40] text-xs text-[#E8EEF8]"
                >
                  {CANONICAL_LANGUAGES.map((l) => (
                    <option key={l.code} value={l.code}>To: {l.label}</option>
                  ))}
                </select>
                <input
                  type="text"
                  value={locTitle}
                  onChange={(e) => setLocTitle(e.target.value)}
                  placeholder="Localized Title"
                  className="px-2.5 py-1.5 rounded bg-[#070B12] border border-[#1E2A40] text-xs text-[#E8EEF8]"
                />
                <select
                  value={locSubtitleFormat}
                  onChange={(e) => setLocSubtitleFormat(e.target.value)}
                  className="px-2 py-1.5 rounded bg-[#070B12] border border-[#1E2A40] text-xs text-[#E8EEF8]"
                >
                  <option value="srt">SRT Subtitles</option>
                  <option value="vtt">VTT Subtitles</option>
                </select>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-3 py-1.5 rounded bg-[#4F8CFF]/20 border border-[#4F8CFF]/50 text-xs font-semibold text-[#22D3EE] cursor-pointer"
                >
                  Plan Sibling Dub
                </button>
              </form>

              <div className="space-y-2.5">
                {localizationPackages.length === 0 ? (
                  <p className="text-xs text-[#8D9AB3]">
                    No localized sibling packages planned yet. Source language assets are never overwritten (§6.1).
                  </p>
                ) : (
                  localizationPackages.map((pkg) => (
                    <div key={pkg.id} className="bg-[#0D1420] border border-[#1E2A40] rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold text-[#E8EEF8]">{pkg.localizedTitle}</span>
                          <StatusBadge label={`${pkg.sourceLanguage} → ${pkg.targetLanguage}`} tone="info" />
                          <StatusBadge label={pkg.packagingStatus} tone={toneForVerdict(pkg.packagingStatus)} />
                        </div>
                        <div className="text-[11px] font-mono text-[#8D9AB3]">
                          {pkg.directorId} · release: {pkg.sourceReleaseId} · voice: {pkg.voiceProfileRef} · {pkg.subtitleFormat.toUpperCase()} · sha256: {pkg.packageSha256.slice(0, 16)}…
                        </div>
                      </div>
                      <div className="text-[11px] text-[#34D399] font-mono">
                        Source isolated (overwritesSourceArtifact: false)
                      </div>
                    </div>
                  ))
                )}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
};
