import React, { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Eye, FileText, Film, Layers, Play, Plus, Send, ShieldCheck, X } from "lucide-react";
import type { Channel, ProductionRelease } from "../types/models";
import type {
  ApprovalCard,
  ProductionArtifactDetailDto,
  ProductionArtifactDto,
  ProductionDetailDto,
} from "../types/ownerApi";
import type { DataSourceStatus } from "../types/dataState";
import { StatusBadge, StatusTone } from "../components/StatusBadge";
import { DataSourceNotice, ScreenHeader } from "../components/DataSourceBadge";

interface ProductionScreenProps {
  channels: Channel[];
  releases: ProductionRelease[];
  approvals: ApprovalCard[];
  status: DataSourceStatus;
  onStartProduction: (
    channelId: string,
    title: string,
    season: number,
    episode: number
  ) => Promise<void>;
  onRunStage: (releaseId: string) => Promise<void>;
  onFetchDetail: (releaseId: string) => Promise<ProductionDetailDto | null>;
  onFetchArtifact: (
    releaseId: string,
    artifactId: string
  ) => Promise<ProductionArtifactDetailDto | null>;
  onSubmitForApproval: (releaseId: string) => Promise<void>;
  onOpenApprovals: () => void;
  onOpenFleet: () => void;
  onRefresh: () => void;
  busy: boolean;
}

const STUDIO_STAGES = [
  { key: "story", label: "Story", mode: "Strategist" },
  { key: "visual", label: "Visuals", mode: "Producer" },
  { key: "audio", label: "Narration", mode: "Scriptwriter" },
  { key: "reels", label: "6-Slot Reels", mode: "Producer" },
  { key: "assembly", label: "Assembly", mode: "Packaging" },
  { key: "qc", label: "QC Check", mode: "Quality Checker" },
] as const;

type InspectorTab = "story" | "script" | "reels" | "assembly";

function toneFor(status: string): StatusTone {
  if (status === "published") return "ok";
  if (status === "cancelled") return "bad";
  if (status === "review" || status === "rendering") return "warn";
  return "info";
}

function formatBytes(value: number | null): string {
  if (!value || value <= 0) return "—";
  if (value < 1024) return `${value} B`;
  return `${(value / 1024).toFixed(1)} KB`;
}

function generationLabel(mode: string | null | undefined): { label: string; tone: StatusTone } {
  if (mode === "gemini_studio_generated") {
    return { label: "Gemini Studio AI", tone: "ok" };
  }
  if (mode === "deterministic_local") {
    return { label: "Deterministic Planning", tone: "warn" };
  }
  return { label: mode || "Unknown", tone: "info" };
}

function stageForTab(tab: InspectorTab): string {
  if (tab === "story") return "story";
  if (tab === "script") return "audio";
  if (tab === "reels") return "reels";
  return "assembly";
}

export const ProductionScreen: React.FC<ProductionScreenProps> = ({
  channels,
  releases,
  approvals,
  status,
  onStartProduction,
  onRunStage,
  onFetchDetail,
  onFetchArtifact,
  onSubmitForApproval,
  onOpenApprovals,
  onOpenFleet,
  onRefresh,
  busy,
}) => {
  const [showDialog, setShowDialog] = useState(false);
  const [selectedChannelId, setSelectedChannelId] = useState(channels[0]?.id ?? "");
  const [title, setTitle] = useState("");
  const [season, setSeason] = useState(1);
  const [episode, setEpisode] = useState(1);

  const [inspectedReleaseId, setInspectedReleaseId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ProductionDetailDto | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [activeTab, setActiveTab] = useState<InspectorTab>("story");
  const [selectedStage, setSelectedStage] = useState<string>("story");
  const [artifactCache, setArtifactCache] = useState<Record<string, ProductionArtifactDetailDto>>({});
  const [loadingArtifactId, setLoadingArtifactId] = useState<string | null>(null);

  const connected = status.state === "live" || status.state === "stale";
  const activeChannels = channels;

  useEffect(() => {
    if (!selectedChannelId && channels[0]?.id) {
      setSelectedChannelId(channels[0].id);
    }
  }, [channels, selectedChannelId]);

  const loadStageArtifact = useCallback(
    async (releaseId: string, artifacts: ProductionArtifactDto[], stageKey: string) => {
      const match =
        artifacts.find((item) => item.stage === stageKey) ??
        (stageKey === "story" ? artifacts[0] : undefined);
      if (!match) return;
      if (artifactCache[match.id]) return;
      setLoadingArtifactId(match.id);
      try {
        const loaded = await onFetchArtifact(releaseId, match.id);
        if (loaded) {
          setArtifactCache((prev) => ({ ...prev, [loaded.id]: loaded }));
        }
      } finally {
        setLoadingArtifactId(null);
      }
    },
    [artifactCache, onFetchArtifact]
  );

  const handleInspectRelease = useCallback(
    async (releaseId: string) => {
      setInspectedReleaseId(releaseId);
      setLoadingDetail(true);
      try {
        const loaded = await onFetchDetail(releaseId);
        setDetail(loaded);
        if (loaded && loaded.artifacts.length > 0) {
          const initialStage =
            loaded.artifacts.find((a) => a.stage === "story")?.stage ?? loaded.artifacts[0].stage;
          setSelectedStage(initialStage);
          setActiveTab(initialStage === "audio" ? "script" : initialStage === "reels" ? "reels" : initialStage === "assembly" || initialStage === "qc" ? "assembly" : "story");
          await loadStageArtifact(releaseId, loaded.artifacts, initialStage);
        }
      } finally {
        setLoadingDetail(false);
      }
    },
    [loadStageArtifact, onFetchDetail]
  );

  const handleRunRelease = async (releaseId: string) => {
    await onRunStage(releaseId);
    if (inspectedReleaseId === releaseId) {
      setArtifactCache({});
      await handleInspectRelease(releaseId);
    }
  };

  const handleSelectStage = async (stageKey: string, targetTab?: InspectorTab) => {
    setSelectedStage(stageKey);
    if (targetTab) {
      setActiveTab(targetTab);
    } else if (stageKey === "audio") {
      setActiveTab("script");
    } else if (stageKey === "reels" || stageKey === "visual") {
      setActiveTab("reels");
    } else if (stageKey === "assembly" || stageKey === "qc") {
      setActiveTab("assembly");
    } else {
      setActiveTab("story");
    }
    if (detail) {
      await loadStageArtifact(detail.release.id, detail.artifacts, stageKey);
    }
  };

  const handleSelectTab = async (tab: InspectorTab) => {
    setActiveTab(tab);
    const stageKey = stageForTab(tab);
    setSelectedStage(stageKey);
    if (detail) {
      const targetArtifact =
        detail.artifacts.find((a) => a.stage === stageKey) ??
        (tab === "reels" ? detail.artifacts.find((a) => a.stage === "visual") : undefined) ??
        (tab === "assembly" ? detail.artifacts.find((a) => a.stage === "qc") : undefined);
      if (targetArtifact) {
        setSelectedStage(targetArtifact.stage);
        await loadStageArtifact(detail.release.id, detail.artifacts, targetArtifact.stage);
      }
    }
  };

  const handleStart = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!title.trim() || !selectedChannelId) return;
    await onStartProduction(selectedChannelId, title, season, episode);
    setShowDialog(false);
    setTitle("");
  };

  const inspectedApproval = inspectedReleaseId
    ? approvals.find((item) => item.packageId === inspectedReleaseId) ?? null
    : null;

  const activeArtifactMeta =
    detail?.artifacts.find((a) => a.stage === selectedStage) ?? detail?.artifacts[0] ?? null;
  const activeArtifact = activeArtifactMeta
    ? artifactCache[activeArtifactMeta.id] ?? null
    : null;

  const storyArtifactMeta = detail?.artifacts.find((a) => a.stage === "story") ?? null;
  const scriptArtifactMeta = detail?.artifacts.find((a) => a.stage === "audio") ?? null;
  const visualArtifactMeta = detail?.artifacts.find((a) => a.stage === "visual") ?? null;
  const reelsArtifactMeta = detail?.artifacts.find((a) => a.stage === "reels") ?? null;
  const assemblyArtifactMeta = detail?.artifacts.find((a) => a.stage === "assembly") ?? null;
  const qcArtifactMeta = detail?.artifacts.find((a) => a.stage === "qc") ?? null;

  const storyContent = (storyArtifactMeta ? artifactCache[storyArtifactMeta.id]?.content : null) as Record<string, any> | null;
  const scriptContent = (scriptArtifactMeta ? artifactCache[scriptArtifactMeta.id]?.content : null) as Record<string, any> | null;
  const visualContent = (visualArtifactMeta ? artifactCache[visualArtifactMeta.id]?.content : null) as Record<string, any> | null;
  const reelsContent = (reelsArtifactMeta ? artifactCache[reelsArtifactMeta.id]?.content : null) as Record<string, any> | null;
  const assemblyContent = (assemblyArtifactMeta ? artifactCache[assemblyArtifactMeta.id]?.content : null) as Record<string, any> | null;
  const qcContent = (qcArtifactMeta ? artifactCache[qcArtifactMeta.id]?.content : null) as Record<string, any> | null;

  useEffect(() => {
    if (!detail || !inspectedReleaseId) return;
    if (activeTab === "reels" && visualArtifactMeta && !artifactCache[visualArtifactMeta.id]) {
      void loadStageArtifact(inspectedReleaseId, detail.artifacts, "visual");
    }
    if (activeTab === "assembly" && qcArtifactMeta && !artifactCache[qcArtifactMeta.id]) {
      void loadStageArtifact(inspectedReleaseId, detail.artifacts, "qc");
    }
  }, [activeTab, artifactCache, detail, inspectedReleaseId, loadStageArtifact, qcArtifactMeta, visualArtifactMeta]);

  const primaryGenBadge = generationLabel(
    detail?.artifacts.find((a) => a.generationMode === "gemini_studio_generated")?.generationMode ??
      detail?.artifacts[0]?.generationMode
  );

  const fallbackReason =
    typeof activeArtifact?.content?.providerFallbackReason === "string"
      ? activeArtifact.content.providerFallbackReason
      : typeof qcContent?.providerFallbackReason === "string"
      ? qcContent.providerFallbackReason
      : null;

  return (
    <div className="space-y-5">
      <ScreenHeader
        title="Production Studio"
        subtitle="Queue channel episodes, run the 7-mode Director Brain studio pipeline, inspect generated deliverables, and route verified digests into the 5-hour approval gate."
        status={status}
        onRefresh={onRefresh}
        busy={busy}
      >
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onOpenFleet}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#2C3D5E] hover:border-[#4F8CFF] text-xs font-medium text-[#E8EEF8] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Layers className="w-3.5 h-3.5" />
            Director Brains
          </button>
          <button
            type="button"
            disabled={activeChannels.length === 0}
            onClick={() => setShowDialog(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#4F8CFF] hover:bg-[#3B7DF8] disabled:opacity-50 text-[#070B12] text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            New Release
          </button>
        </div>
      </ScreenHeader>

      {!connected ? (
        <DataSourceNotice status={status} title="production releases" onRetry={onRefresh} />
      ) : releases.length === 0 ? (
        <div className="bg-[#0D1420] border border-[#1E2A40] rounded-xl p-10 text-center space-y-3">
          <p className="text-sm text-[#E8EEF8] font-medium">No production releases queued yet.</p>
          <p className="text-xs text-[#8D9AB3]">
            {activeChannels.length === 0
              ? "Register a channel under Director Brains / Channels first, then queue an episode."
              : "Click New Release to queue an episode, run its Director Brain pipeline, and generate its 6-slot publishing package."}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {releases.map((release) => {
            const releaseApproval = approvals.find((item) => item.packageId === release.id) ?? null;
            const isInspected = inspectedReleaseId === release.id;
            return (
              <div
                key={release.id}
                className={`bg-[#0D1420] border rounded-xl p-4 space-y-3 ${
                  isInspected ? "border-[#4F8CFF]" : "border-[#1E2A40]"
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="text-base font-bold font-display text-[#E8EEF8] truncate">
                      {release.title}
                    </h2>
                    <p className="text-xs text-[#8D9AB3] mt-0.5 tabular-nums">
                      {release.channelName} · S{release.season} E{release.episode}
                    </p>
                    <p className="text-[11px] font-mono text-[#8D9AB3] mt-1 break-all">
                      id: {release.id} · created {release.createdAt || "unknown"}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {releaseApproval && (
                      <StatusBadge
                        label={`Approval: ${releaseApproval.status}`}
                        tone={
                          releaseApproval.publishingAuthorized
                            ? "ok"
                            : releaseApproval.status.includes("REJECT")
                            ? "bad"
                            : "warn"
                        }
                      />
                    )}
                    <StatusBadge
                      label={(release.backendStatus ?? release.status).replace(/_/g, " ")}
                      tone={toneFor(release.status)}
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#1E2A40] pt-2.5">
                  <span className="text-[11px] text-[#8D9AB3]">
                    {release.status === "planned"
                      ? "Queued — run the 7-mode pipeline to generate story, script, visuals, 6-slot Reels & open 5h Owner review."
                      : releaseApproval
                      ? `Linked to approval ${releaseApproval.approvalId.slice(0, 8)} · ${releaseApproval.destinations.length} destinations.`
                      : "Artifacts ready — open Studio Inspector to review deliverables or submit for approval."}
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={busy || loadingDetail}
                      onClick={() => void handleInspectRelease(release.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#2C3D5E] hover:border-[#4F8CFF] text-xs font-medium text-[#E8EEF8] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      {isInspected ? "Refresh Package" : "Inspect Package"}
                    </button>
                    {release.status === "planned" && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleRunRelease(release.id)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#4F8CFF] hover:bg-[#3B7DF8] disabled:opacity-60 text-[#070B12] text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Play className="w-3.5 h-3.5" />
                        Run Studio Pipeline
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {inspectedReleaseId && (
        <section
          aria-label="Studio Production Inspector"
          className="bg-[#0D1420] border border-[#2C3D5E] rounded-xl p-5 space-y-4"
        >
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#1E2A40] pb-4">
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-bold font-display text-[#E8EEF8]">
                  Studio Package Inspector{detail ? ` · ${detail.release.title}` : ""}
                </h2>
                {detail && detail.artifacts.length > 0 && (
                  <StatusBadge label={primaryGenBadge.label} tone={primaryGenBadge.tone} />
                )}
              </div>
              {detail && (
                <p className="text-xs text-[#8D9AB3] tabular-nums">
                  {detail.release.channelName || detail.release.channelId} · S{detail.release.season} E
                  {detail.release.episode} · {detail.artifacts.length} persisted deliverables
                  {detail.artifacts[0]?.model ? ` · model ${detail.artifacts[0].model}` : ""}
                </p>
              )}
              {fallbackReason && (
                <p className="text-[11px] text-[#FBBF24]">
                  Provider fallback ({fallbackReason}): structured deliverables generated deterministically
                  without inventing provider credentials or FFprobe verification.
                </p>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {detail && detail.artifacts.length > 0 && !inspectedApproval && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void onSubmitForApproval(detail.release.id)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#34D399]/15 border border-[#34D399]/50 hover:bg-[#34D399]/25 text-xs font-semibold text-[#34D399] whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                >
                  <Send className="w-3.5 h-3.5" />
                  Submit to 5h Approval Queue
                </button>
              )}
              {inspectedApproval && (
                <button
                  type="button"
                  onClick={onOpenApprovals}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#4F8CFF]/15 border border-[#4F8CFF]/50 hover:bg-[#4F8CFF]/25 text-xs font-semibold text-[#22D3EE] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  Open Approval Center
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setInspectedReleaseId(null);
                  setDetail(null);
                }}
                className="p-1.5 rounded-lg border border-[#1E2A40] text-[#8D9AB3] hover:text-[#E8EEF8] cursor-pointer"
                aria-label="Close studio inspector"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {loadingDetail ? (
            <div className="py-8 text-center text-xs text-[#8D9AB3]">
              Loading persisted pipeline deliverables…
            </div>
          ) : !detail || detail.artifacts.length === 0 ? (
            <div className="py-6 text-center text-xs text-[#8D9AB3] space-y-2">
              <p>No pipeline stage artifacts exist for this release yet.</p>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleRunRelease(inspectedReleaseId)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#4F8CFF] text-[#070B12] text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                Run Studio Pipeline Now
              </button>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
                {STUDIO_STAGES.map((stage) => {
                  const found = detail.artifacts.find((a) => a.stage === stage.key);
                  const active = selectedStage === stage.key;
                  return (
                    <button
                      key={stage.key}
                      type="button"
                      disabled={!found}
                      onClick={() => void handleSelectStage(stage.key)}
                      className={`text-left rounded-lg border px-3 py-2 transition-colors cursor-pointer disabled:opacity-45 ${
                        active
                          ? "bg-[#101A2B] border-[#4F8CFF] text-[#E8EEF8]"
                          : "bg-[#101A2B] border-[#1E2A40] text-[#8D9AB3] hover:border-[#2C3D5E]"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1 text-[11px] font-semibold">
                        <span>{stage.label}</span>
                        {found && <CheckCircle2 className="w-3.5 h-3.5 text-[#34D399] shrink-0" />}
                      </div>
                      <div className="text-[10px] text-[#8D9AB3] mt-0.5 truncate">{stage.mode}</div>
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap gap-2 border-b border-[#1E2A40] pb-2">
                {(
                  [
                    { id: "story", label: "Story & Beats", icon: FileText },
                    { id: "script", label: "Narration Script", icon: FileText },
                    { id: "reels", label: "Visuals & 6-Slot Reels", icon: Film },
                    { id: "assembly", label: "Assembly & QC", icon: ShieldCheck },
                  ] as const
                ).map((tab) => {
                  const Icon = tab.icon;
                  const active = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => void handleSelectTab(tab.id)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        active
                          ? "bg-[#4F8CFF]/15 border-[#4F8CFF] text-[#22D3EE]"
                          : "bg-[#101A2B] border-[#1E2A40] text-[#8D9AB3] hover:text-[#E8EEF8]"
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              {loadingArtifactId && (
                <p className="text-xs text-[#8D9AB3]">Loading deliverable payload…</p>
              )}

              {activeTab === "story" && (
                <div className="space-y-3 text-xs">
                  {!storyContent ? (
                    <p className="text-[#8D9AB3]">Select the Story stage above to inspect narrative beats.</p>
                  ) : (
                    <>
                      <div className="bg-[#101A2B] border border-[#1E2A40] rounded-lg p-3.5 space-y-1.5">
                        <div className="text-[11px] font-semibold text-[#22D3EE] uppercase tracking-wider">
                          Premise & Hook ({String(storyContent.workerMode || "strategist")})
                        </div>
                        <p className="text-[#E8EEF8] leading-relaxed">{String(storyContent.premise || "—")}</p>
                        <p className="text-[#8D9AB3] leading-relaxed">
                          Opening hook: {String(storyContent.audienceHook || "—")}
                        </p>
                        {storyContent.continuitySummary && (
                          <p className="text-[11px] text-[#8D9AB3] leading-relaxed">
                            Continuity: {String(storyContent.continuitySummary)}
                          </p>
                        )}
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                        {Array.isArray(storyContent.beats) &&
                          storyContent.beats.map((beat: Record<string, any>, idx: number) => (
                            <div
                              key={`${beat.beat ?? idx}`}
                              className="bg-[#101A2B] border border-[#1E2A40] rounded-lg p-3 space-y-1"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-semibold text-[#E8EEF8]">
                                  Beat {beat.beat ?? idx + 1}: {beat.name || beat.heading || "Scene"}
                                </span>
                              </div>
                              <p className="text-[#8D9AB3] leading-relaxed">{beat.summary}</p>
                            </div>
                          ))}
                      </div>
                    </>
                  )}
                </div>
              )}

              {activeTab === "script" && (
                <div className="space-y-3 text-xs">
                  {!scriptContent ? (
                    <p className="text-[#8D9AB3]">Select the Narration stage to inspect the episode script.</p>
                  ) : (
                    <>
                      <div className="bg-[#101A2B] border border-[#1E2A40] rounded-lg p-3.5 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold text-[#22D3EE] uppercase tracking-wider">
                            Voice & Cadence ({String(scriptContent.narrationTone || "narrative")})
                          </span>
                          <span className="font-mono text-[11px] text-[#8D9AB3] tabular-nums">
                            {scriptContent.targetSeconds ?? scriptArtifactMeta?.durationSeconds ?? "—"}s target ·{" "}
                            {scriptContent.wordCount ?? "—"} words
                          </span>
                        </div>
                        {Array.isArray(scriptContent.disclosures) && scriptContent.disclosures.length > 0 && (
                          <p className="text-[11px] text-[#8D9AB3]">
                            Disclosures: {scriptContent.disclosures.join(" · ")}
                          </p>
                        )}
                      </div>
                      {Array.isArray(scriptContent.narrationLines) &&
                        scriptContent.narrationLines.length > 0 && (
                          <div className="space-y-2">
                            {scriptContent.narrationLines.map((seg: Record<string, any>, idx: number) => (
                              <div
                                key={`${seg.line ?? idx}`}
                                className="bg-[#101A2B] border border-[#1E2A40] rounded-lg p-3 flex flex-wrap items-start justify-between gap-2"
                              >
                                <div className="space-y-0.5 max-w-3xl">
                                  <div className="font-semibold text-[#E8EEF8]">
                                    Segment {seg.line ?? idx + 1} · {seg.beat || "Narrative"}
                                  </div>
                                  <p className="text-[#8D9AB3] leading-relaxed">{seg.text}</p>
                                </div>
                                <span className="font-mono text-[11px] text-[#8D9AB3] tabular-nums">
                                  ~{seg.estimatedSeconds}s
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                    </>
                  )}
                </div>
              )}

              {activeTab === "reels" && (
                <div className="space-y-4 text-xs">
                  {visualContent && Array.isArray(visualContent.frames) && (
                    <div className="space-y-2">
                      <div className="text-[11px] font-semibold text-[#8D9AB3] uppercase tracking-wider">
                        Visual Storyboard ({visualContent.frames.length} shots)
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                        {visualContent.frames.map((shot: Record<string, any>, idx: number) => (
                          <div
                            key={`${shot.frame ?? idx}`}
                            className="bg-[#101A2B] border border-[#1E2A40] rounded-lg p-3 space-y-1"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-[#E8EEF8]">
                                Shot {shot.frame ?? idx + 1} · {shot.shotType || shot.beat}
                              </span>
                              <span className="font-mono text-[11px] text-[#8D9AB3] tabular-nums">
                                {shot.durationSeconds}s · {shot.aspectRatio || "16:9"}
                              </span>
                            </div>
                            <p className="text-[#8D9AB3] leading-relaxed">{shot.visualPrompt}</p>
                            {shot.cameraMotion && (
                              <p className="text-[11px] text-[#22D3EE]">Motion: {shot.cameraMotion}</p>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {reelsContent && (
                    <div className="space-y-2.5">
                      <div className="text-[11px] font-semibold text-[#8D9AB3] uppercase tracking-wider">
                        6-Destination Slotting & Promo Reels (Rule 8 & Rule 9 enforced)
                      </div>
                      {Array.isArray(reelsContent.reels) && (
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                          {reelsContent.reels.map((reel: Record<string, any>, idx: number) => (
                            <div
                              key={String(reel.reelKey ?? idx)}
                              className="bg-[#101A2B] border border-[#1E2A40] rounded-lg p-3 space-y-1"
                            >
                              <div className="font-semibold text-[#22D3EE]">
                                {reel.kind} · {reel.aspectRatio || "9:16"}
                              </div>
                              <div className="text-[#E8EEF8] font-medium">{reel.reelKey}</div>
                              <p className="text-[11px] text-[#8D9AB3] leading-relaxed">{reel.hook}</p>
                              <p className="text-[11px] font-mono text-[#8D9AB3] tabular-nums">
                                {reel.durationSeconds}s ·{" "}
                                {Array.isArray(reel.targetDestinations)
                                  ? reel.targetDestinations.join(", ")
                                  : ""}
                              </p>
                            </div>
                          ))}
                        </div>
                      )}
                      {Array.isArray(reelsContent.destinationRouting) && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                          {reelsContent.destinationRouting.map((slot: Record<string, any>) => (
                            <div
                              key={String(slot.destination)}
                              className="bg-[#101A2B] border border-[#1E2A40] rounded-lg p-3 space-y-1"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-semibold text-[#E8EEF8]">
                                  {slot.label || slot.destination}
                                </span>
                                <span className="text-[10px] font-mono text-[#22D3EE]">
                                  {slot.format}
                                </span>
                              </div>
                              <p className="text-[10px] font-mono text-[#8D9AB3]">
                                Slot state: {slot.slotStatus} ·{" "}
                                {slot.requiresOwnerApproval ? "Owner gate required" : "Standard"}
                              </p>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {activeTab === "assembly" && (
                <div className="space-y-3 text-xs">
                  <div className="bg-[#101A2B] border border-[#1E2A40] rounded-lg p-4 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-[#E8EEF8]">
                        Assembly Packaging & Digest Verification
                      </span>
                      <StatusBadge
                        label={
                          assemblyArtifactMeta?.ffprobeVerified
                            ? "FFprobe Media Verified"
                            : "Unrendered Plan (no FFprobe claim)"
                        }
                        tone={assemblyArtifactMeta?.ffprobeVerified ? "ok" : "warn"}
                      />
                    </div>
                    <div className="font-mono text-[11px] text-[#34D399] break-all">
                      SHA-256: {assemblyArtifactMeta?.sha256 || activeArtifactMeta?.sha256 || "—"}
                    </div>
                    <div className="text-[11px] text-[#8D9AB3] tabular-nums">
                      Size: {formatBytes(assemblyArtifactMeta?.sizeBytes ?? activeArtifactMeta?.sizeBytes ?? null)} ·{" "}
                      Status: {String(assemblyContent?.mediaRenderStatus || "plan_and_script_ready")}
                    </div>
                  </div>

                  {qcContent && (
                    <div className="bg-[#101A2B] border border-[#1E2A40] rounded-lg p-4 space-y-2">
                      <div className="font-semibold text-[#22D3EE]">
                        Quality Checker Verdict ({String(qcContent.verdict || "needs_human")})
                      </div>
                      {Array.isArray(qcContent.notes) && (
                        <ul className="space-y-1 text-[#8D9AB3] list-disc list-inside leading-relaxed">
                          {qcContent.notes.map((note: string, idx: number) => (
                            <li key={idx}>{note}</li>
                          ))}
                        </ul>
                      )}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1">
                        {qcContent.checks &&
                          Object.entries(qcContent.checks as Record<string, any>).map(([key, passed]) => {
                            const ok = passed === true || (typeof passed === "object" && passed?.passed === true);
                            return (
                              <div
                                key={key}
                                className="flex items-center justify-between gap-2 bg-[#0D1420] border border-[#1E2A40] rounded px-2.5 py-1.5 text-[11px]"
                              >
                                <span className="text-[#E8EEF8] truncate">{key}</span>
                                <span
                                  className={
                                    ok
                                      ? "text-[#34D399] font-semibold shrink-0"
                                      : "text-[#FBBF24] font-semibold shrink-0"
                                  }
                                >
                                  {ok ? "PASS" : "UNVERIFIED"}
                                </span>
                              </div>
                            );
                          })}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {activeArtifactMeta && (
                <div className="border-t border-[#1E2A40] pt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#8D9AB3]">
                  <span className="font-mono break-all">
                    Selected stage ({activeArtifactMeta.stage}): sha256 {activeArtifactMeta.sha256 || "—"}
                  </span>
                  <span className="tabular-nums">
                    {formatBytes(activeArtifactMeta.sizeBytes)} ·{" "}
                    {activeArtifactMeta.ffprobeVerified ? "FFprobe verified" : "Planning manifest"}
                  </span>
                </div>
              )}
            </>
          )}
        </section>
      )}

      {showDialog && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="new-release-modal-title"
          onClick={() => setShowDialog(false)}
        >
          <form
            onSubmit={handleStart}
            onClick={(event) => event.stopPropagation()}
            className="w-full max-w-md bg-[#0D1420] border border-[#2C3D5E] rounded-2xl p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2
                id="new-release-modal-title"
                className="text-base font-bold font-display text-[#E8EEF8]"
              >
                Launch New Production Release
              </h2>
              <button
                type="button"
                onClick={() => setShowDialog(false)}
                className="p-1 rounded-lg text-[#8D9AB3] hover:text-[#E8EEF8] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <div className="text-xs text-[#8D9AB3] mb-1.5">Select Channel</div>
                <div className="flex flex-wrap gap-1.5">
                  {activeChannels.map((channel) => {
                    const selected = selectedChannelId === channel.id;
                    return (
                      <button
                        key={channel.id}
                        type="button"
                        onClick={() => setSelectedChannelId(channel.id)}
                        className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                          selected
                            ? "bg-[#4F8CFF]/20 border-[#4F8CFF] text-[#22D3EE]"
                            : "bg-[#101A2B] border-[#1E2A40] text-[#8D9AB3]"
                        }`}
                      >
                        {channel.displayName}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-xs text-[#8D9AB3] mb-1">Episode Title</label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  placeholder="Episode title"
                  className="w-full bg-[#101A2B] border border-[#1E2A40] focus:border-[#4F8CFF] rounded-lg px-3 py-2 text-sm text-[#E8EEF8] outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-[#8D9AB3] mb-1">Season</label>
                  <input
                    type="number"
                    min={1}
                    value={season}
                    onChange={(event) => setSeason(Math.max(1, Number(event.target.value) || 1))}
                    className="w-full bg-[#101A2B] border border-[#1E2A40] focus:border-[#4F8CFF] rounded-lg px-3 py-2 text-sm font-mono tabular-nums text-[#E8EEF8] outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#8D9AB3] mb-1">Episode</label>
                  <input
                    type="number"
                    min={1}
                    value={episode}
                    onChange={(event) => setEpisode(Math.max(1, Number(event.target.value) || 1))}
                    className="w-full bg-[#101A2B] border border-[#1E2A40] focus:border-[#4F8CFF] rounded-lg px-3 py-2 text-sm font-mono tabular-nums text-[#E8EEF8] outline-none"
                  />
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowDialog(false)}
                className="px-4 py-2 rounded-lg text-xs font-medium text-[#8D9AB3] hover:text-[#E8EEF8] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 rounded-lg bg-[#4F8CFF] hover:bg-[#3B7DF8] disabled:opacity-60 text-[#070B12] text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer"
              >
                {busy ? "Submitting…" : "Start Run"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
