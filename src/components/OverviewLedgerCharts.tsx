import React, { useEffect, useMemo, useState } from "react";
import type {
  ApprovalQueueItemDto,
  DashboardLedgerChartsDto,
  MatrixCellState,
  PipelineBucketKey,
} from "../types/ownerApi";
import type { DataSourceStatus } from "../types/dataState";
import type { ScreenSection } from "../types/models";
import { DataSourceNotice } from "./DataSourceBadge";
import { StatusBadge } from "./StatusBadge";

interface OverviewLedgerChartsProps {
  analytics: DashboardLedgerChartsDto | null;
  status: DataSourceStatus;
  onRefresh: () => void;
  onNavigate: (section: ScreenSection) => void;
}

const PIPELINE_STAGE_META: Record<
  PipelineBucketKey,
  { label: string; color: string; textClass: string }
> = {
  script: { label: "Script", color: "#64748B", textClass: "text-[#94A3B8]" },
  voice: { label: "Voice", color: "#38BDF8", textClass: "text-[#38BDF8]" },
  visuals: { label: "Visuals", color: "#A78BFA", textClass: "text-[#A78BFA]" },
  render: { label: "Render", color: "#4F8CFF", textClass: "text-[#4F8CFF]" },
  qc: { label: "QC", color: "#22D3EE", textClass: "text-[#22D3EE]" },
  awaiting_approval: { label: "Awaiting Approval", color: "#FBBF24", textClass: "text-[#FBBF24]" },
  published: { label: "Published", color: "#34D399", textClass: "text-[#34D399]" },
};

const SERIES_PALETTE = [
  "#22D3EE",
  "#34D399",
  "#4F8CFF",
  "#FBBF24",
  "#A78BFA",
  "#FB7185",
  "#38BDF8",
  "#F97316",
];

const MATRIX_STATE_STYLE: Record<
  MatrixCellState,
  { label: string; short: string; cellClass: string; swatchClass: string }
> = {
  not_configured: {
    label: "Not configured",
    short: "—",
    cellClass: "bg-[#101A2B] border-[#1E2A40] text-[#64748B]",
    swatchClass: "bg-[#101A2B] border border-[#2C3D5E]",
  },
  credentials_pending: {
    label: "Access unverified / credentials pending",
    short: "Pending",
    cellClass: "bg-[#FBBF24]/15 border-[#FBBF24]/35 text-[#FBBF24]",
    swatchClass: "bg-[#FBBF24]/30 border border-[#FBBF24]/60",
  },
  approved_private_only: {
    label: "Approved, private only",
    short: "Private",
    cellClass: "bg-[#4F8CFF]/15 border-[#4F8CFF]/40 text-[#93C5FD]",
    swatchClass: "bg-[#4F8CFF]/35 border border-[#4F8CFF]/70",
  },
  live_enabled: {
    label: "Live enabled",
    short: "Live",
    cellClass: "bg-[#34D399]/18 border-[#34D399]/45 text-[#34D399]",
    swatchClass: "bg-[#34D399]/35 border border-[#34D399]/70",
  },
  suspended: {
    label: "Suspended",
    short: "Suspended",
    cellClass: "bg-[#F87171]/15 border-[#F87171]/40 text-[#F87171]",
    swatchClass: "bg-[#F87171]/30 border border-[#F87171]/60",
  },
};

function formatDurationMs(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms) || ms < 0) return "—";
  const totalSec = Math.floor(ms / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${mins}m`;
  return `${mins}m`;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let val = bytes;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${val >= 10 || idx === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[idx]}`;
}

function formatMinorCurrency(minor: number | null, currency: string | null): string {
  if (minor === null || !Number.isFinite(minor)) return "unmeasured";
  const major = (minor / 100).toFixed(2);
  return currency ? `${currency} ${major}` : `${minor} minor`;
}

function formatShortDay(isoDay: string): string {
  if (!isoDay || isoDay.length < 10) return isoDay;
  return isoDay.slice(5);
}

function computeLiveApprovalWindow(item: ApprovalQueueItemDto, nowMs: number) {
  const createdMs = item.createdAt ? Date.parse(item.createdAt) : NaN;
  const ageMs = Number.isFinite(createdMs) ? Math.max(0, nowMs - createdMs) : item.ageMs;
  const notifiedMs = item.notifiedAt ? Date.parse(item.notifiedAt) : NaN;
  const deadlineMs = item.deadlineAt ? Date.parse(item.deadlineAt) : NaN;

  if (item.windowStatus === "decided") {
    return {
      ageMs,
      status: "decided" as const,
      label: item.hermesDecision ?? item.status,
      progressPct: 100,
    };
  }
  if (!Number.isFinite(notifiedMs) || !Number.isFinite(deadlineMs) || item.status === "PENDING_NOTIFICATION") {
    return {
      ageMs,
      status: "pending_notification" as const,
      label: "Pending Owner delivery (5h clock not started)",
      progressPct: 0,
    };
  }
  const windowDuration = item.windowDurationMs || 5 * 60 * 60 * 1000;
  if (nowMs < deadlineMs) {
    const remainingMs = deadlineMs - nowMs;
    const progressPct = Math.min(100, Math.max(0, ((nowMs - notifiedMs) / windowDuration) * 100));
    return {
      ageMs,
      status: "within_5h_window" as const,
      label: `${formatDurationMs(remainingMs)} left in 5h window`,
      progressPct,
    };
  }
  const overdueMs = nowMs - deadlineMs;
  return {
    ageMs,
    status: "window_expired" as const,
    label: `5h window elapsed (+${formatDurationMs(overdueMs)}) · HERMES gate`,
    progressPct: 100,
  };
}

export const OverviewLedgerCharts: React.FC<OverviewLedgerChartsProps> = ({
  analytics,
  status,
  onRefresh,
  onNavigate,
}) => {
  const [showAllDirectorsPipeline, setShowAllDirectorsPipeline] = useState(false);
  const [hoveredPipelineDirector, setHoveredPipelineDirector] = useState<string | null>(null);
  const [receiptMode, setReceiptMode] = useState<"daily" | "cumulative">("daily");
  const [hoveredDayIndex, setHoveredDayIndex] = useState<number | null>(null);
  const [showAllMatrixRows, setShowAllMatrixRows] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const connected = status.state === "live" || status.state === "stale";

  const visiblePipelineRows = useMemo(() => {
    if (!analytics) return [];
    const all = analytics.pipelineByDirector.directors;
    if (showAllDirectorsPipeline) return all;
    const active = all.filter((d) => d.totalEpisodes > 0 || d.hasChannel);
    return active.length > 0 ? active : all.slice(0, 12);
  }, [analytics, showAllDirectorsPipeline]);

  const maxPipelineEpisodes = useMemo(() => {
    let max = 1;
    for (const row of visiblePipelineRows) {
      if (row.totalEpisodes > max) max = row.totalEpisodes;
    }
    return max;
  }, [visiblePipelineRows]);

  const visibleMatrixRows = useMemo(() => {
    if (!analytics) return [];
    const rows = analytics.platformMatrix.rows;
    if (showAllMatrixRows) return rows;
    const active = rows.filter(
      (r) =>
        r.hasChannel ||
        r.publishedCount > 0 ||
        Object.values(r.platforms).some((cell) => cell.state !== "not_configured" && cell.state !== "suspended")
    );
    return active.length > 0 ? active : rows.slice(0, 12);
  }, [analytics, showAllMatrixRows]);

  if (!connected || !analytics) {
    return (
      <section aria-label="Evidence ledger analytics" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold font-display text-[#E8EEF8]">
              Evidence-Ledger Operations Analytics
            </h2>
            <p className="text-xs text-[#8D9AB3]">
              Pipeline stage progress, verified publishing receipts, 5h approval window, and shared quota pool.
            </p>
          </div>
          <StatusBadge label={`ledger analytics: ${status.state.toUpperCase()}`} tone="warn" />
        </div>
        <DataSourceNotice status={status} title="evidence-ledger analytics" onRetry={onRefresh} />
      </section>
    );
  }

  const { pipelineByDirector, receiptsOverTime, approvalQueue, quotaAndCost, platformMatrix } = analytics;
  const stagesOrder = pipelineByDirector.stagesOrder;

  // Chart 2 SVG geometry
  const chartW = 640;
  const chartH = 210;
  const padL = 40;
  const padR = 16;
  const padT = 16;
  const padB = 28;
  const plotW = chartW - padL - padR;
  const plotH = chartH - padT - padB;
  const days = receiptsOverTime.days;
  const series = receiptsOverTime.series;

  const maxReceiptY = Math.max(
    1,
    ...series.flatMap((s) =>
      s.points.map((pt) => (receiptMode === "daily" ? pt.count : pt.cumulative))
    )
  );
  const yTicks = [0, Math.ceil(maxReceiptY / 2), maxReceiptY].filter(
    (v, idx, arr) => arr.indexOf(v) === idx
  );

  const xForIndex = (idx: number) => {
    if (days.length <= 1) return padL + plotW / 2;
    return padL + (idx / (days.length - 1)) * plotW;
  };
  const yForValue = (val: number) => padT + plotH - (val / maxReceiptY) * plotH;

  const waitingItems = approvalQueue.waiting;
  const youtubePool = quotaAndCost.youtubePool;
  const freeTier = quotaAndCost.freeTier;
  const costRows = quotaAndCost.cost.byDirector;
  const maxFreeTierUsed = Math.max(
    1,
    ...freeTier.providers.map((p) => p.totalUsed + p.totalReserved)
  );

  return (
    <div className="space-y-6">
      {/* Row 1: Chart 1 (Pipeline Status) & Chart 2 (Publishing Receipts Over Time) */}
      <section aria-label="Pipeline and Publishing Receipts Charts" className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {/* CHART 1: Pipeline status per Director */}
        <article className="bg-[#0D1420] border border-[#1E2A40] rounded-xl p-5 flex flex-col gap-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold font-display text-[#E8EEF8]">
                1. Pipeline Status per Director
              </h2>
              <p className="text-[11px] text-[#8D9AB3] mt-0.5">
                Current episode stage across script → voice → visuals → render → QC → awaiting approval → published.
              </p>
            </div>
            <div className="flex items-center gap-2">
              {pipelineByDirector.totalStuckEpisodes > 0 && (
                <StatusBadge
                  label={`${pipelineByDirector.totalStuckEpisodes} stuck`}
                  tone="bad"
                />
              )}
              <button
                type="button"
                onClick={() => setShowAllDirectorsPipeline((v) => !v)}
                className="px-2.5 py-1 rounded-md border border-[#2C3D5E] hover:border-[#4F8CFF] text-[11px] text-[#8D9AB3] hover:text-[#E8EEF8] cursor-pointer"
              >
                {showAllDirectorsPipeline ? "Active / Channeled" : `All (${pipelineByDirector.directors.length})`}
              </button>
            </div>
          </div>

          {/* Stage Totals Strip */}
          <div className="grid grid-cols-4 sm:grid-cols-7 gap-1.5">
            {stagesOrder.map((stage) => {
              const meta = PIPELINE_STAGE_META[stage];
              return (
                <div
                  key={stage}
                  className="bg-[#101A2B] border border-[#1E2A40] rounded-lg px-2 py-1.5"
                >
                  <div className="flex items-center gap-1.5">
                    <span
                      className="w-2 h-2 rounded-xs shrink-0"
                      style={{ backgroundColor: meta.color }}
                      aria-hidden="true"
                    />
                    <span className="text-[10px] text-[#8D9AB3] truncate">{meta.label}</span>
                  </div>
                  <div className={`text-sm font-bold font-mono tabular-nums mt-0.5 ${meta.textClass}`}>
                    {pipelineByDirector.stageTotals[stage] ?? 0}
                  </div>
                </div>
              );
            })}
          </div>

          {analytics.sourceAvailability?.pipelineEvents === "unavailable" ? (
            <p className="text-xs text-[#FBBF24]">
              `pipeline_events` table is unavailable in this runtime; showing states derived from releases &amp; evidence ledger only.
            </p>
          ) : null}

          {pipelineByDirector.totalEpisodes === 0 ? (
            <div className="bg-[#101A2B] border border-[#1E2A40] rounded-lg p-5 text-xs text-[#8D9AB3]">
              No active episodes sit in any pipeline stage yet. Queue a release on Production to track real stage progress from the evidence ledger.
            </div>
          ) : (
            <div className="space-y-2 max-h-[340px] overflow-y-auto pr-1">
              {visiblePipelineRows.map((row) => {
                const isHovered = hoveredPipelineDirector === row.directorId;
                return (
                  <div
                    key={row.directorId}
                    onMouseEnter={() => setHoveredPipelineDirector(row.directorId)}
                    onMouseLeave={() => setHoveredPipelineDirector(null)}
                    className={`rounded-lg border px-3 py-2 transition-colors ${
                      isHovered
                        ? "bg-[#142035] border-[#4F8CFF]/60"
                        : "bg-[#101A2B] border-[#1E2A40]"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs mb-1.5">
                      <div className="min-w-0 flex items-center gap-2">
                        <span className="font-medium text-[#E8EEF8] truncate">
                          {row.displayLabel}
                        </span>
                        <span className="text-[10px] font-mono text-[#64748B] shrink-0">
                          {row.directorId}
                        </span>
                        {row.stuckCount > 0 && (
                          <span className="text-[10px] font-semibold text-[#F87171]">
                            · {row.stuckCount} stuck
                            {row.stuckDetails[0]?.reason ? ` (${row.stuckDetails[0].reason})` : ""}
                          </span>
                        )}
                      </div>
                      <span className="font-mono tabular-nums text-[11px] text-[#8D9AB3] shrink-0">
                        {row.totalEpisodes} ep
                      </span>
                    </div>

                    <div
                      className="h-3.5 w-full rounded bg-[#070B12] overflow-hidden flex"
                      role="img"
                      aria-label={`${row.displayLabel}: ${stagesOrder
                        .filter((s) => row.stages[s] > 0)
                        .map((s) => `${row.stages[s]} ${PIPELINE_STAGE_META[s].label}`)
                        .join(", ") || "0 episodes"}`}
                    >
                      {row.totalEpisodes === 0 ? (
                        <div className="w-full h-full bg-[#070B12]" />
                      ) : (
                        stagesOrder.map((stage) => {
                          const count = row.stages[stage] ?? 0;
                          if (count <= 0) return null;
                          const pct = (count / maxPipelineEpisodes) * 100;
                          return (
                            <div
                              key={stage}
                              title={`${PIPELINE_STAGE_META[stage].label}: ${count}`}
                              style={{
                                width: `${pct}%`,
                                backgroundColor: PIPELINE_STAGE_META[stage].color,
                              }}
                              className="h-full border-r border-[#070B12]/60 last:border-r-0"
                            />
                          );
                        })
                      )}
                    </div>

                    {isHovered && row.totalEpisodes > 0 && (
                      <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-[10px] font-mono text-[#8D9AB3]">
                        {stagesOrder.map((stage) =>
                          row.stages[stage] > 0 ? (
                            <span key={stage} className={PIPELINE_STAGE_META[stage].textClass}>
                              {PIPELINE_STAGE_META[stage].label}: {row.stages[stage]}
                            </span>
                          ) : null
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </article>

        {/* CHART 2: Publishing receipts over time */}
        <article className="bg-[#0D1420] border border-[#1E2A40] rounded-xl p-5 flex flex-col gap-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold font-display text-[#E8EEF8]">
                2. Publishing Receipts Over Time
              </h2>
              <p className="text-[11px] text-[#8D9AB3] mt-0.5">
                Confirmed uploads by UTC day per Director — counted strictly when a platform receipt SHA-256 exists.
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setReceiptMode("daily")}
                className={`px-2.5 py-1 rounded-md text-[11px] border cursor-pointer ${
                  receiptMode === "daily"
                    ? "bg-[#132238] border-[#22D3EE] text-[#22D3EE]"
                    : "border-[#2C3D5E] text-[#8D9AB3] hover:text-[#E8EEF8]"
                }`}
              >
                Daily
              </button>
              <button
                type="button"
                onClick={() => setReceiptMode("cumulative")}
                className={`px-2.5 py-1 rounded-md text-[11px] border cursor-pointer ${
                  receiptMode === "cumulative"
                    ? "bg-[#132238] border-[#22D3EE] text-[#22D3EE]"
                    : "border-[#2C3D5E] text-[#8D9AB3] hover:text-[#E8EEF8]"
                }`}
              >
                Cumulative
              </button>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 text-xs">
            <div className="bg-[#101A2B] border border-[#1E2A40] rounded-lg px-3 py-2">
              <div className="text-[10px] text-[#8D9AB3]">Verified receipts</div>
              <div className="text-base font-bold font-mono tabular-nums text-[#34D399]">
                {receiptsOverTime.totalVerifiedReceipts}
              </div>
            </div>
            <div className="bg-[#101A2B] border border-[#1E2A40] rounded-lg px-3 py-2">
              <div className="text-[10px] text-[#8D9AB3]">Active Directors</div>
              <div className="text-base font-bold font-mono tabular-nums text-[#22D3EE]">
                {series.length}
              </div>
            </div>
            <div className="bg-[#101A2B] border border-[#1E2A40] rounded-lg px-3 py-2">
              <div className="text-[10px] text-[#8D9AB3]">Excluded unreceipted</div>
              <div className="text-base font-bold font-mono tabular-nums text-[#8D9AB3]">
                {receiptsOverTime.unreceiptedAttemptCount}
              </div>
            </div>
          </div>

          {receiptsOverTime.totalVerifiedReceipts === 0 || days.length === 0 ? (
            <div className="flex-1 bg-[#101A2B] border border-[#1E2A40] rounded-lg p-5 flex flex-col justify-center gap-2">
              <p className="text-xs font-medium text-[#E8EEF8]">
                0 confirmed platform receipts in the evidence ledger.
              </p>
              <p className="text-[11px] text-[#8D9AB3] leading-relaxed">
                This line chart only plots uploads backed by a durable{" "}
                <code className="font-mono text-[#22D3EE]">platform_publish</code> event or{" "}
                <code className="font-mono text-[#22D3EE]">publishing_receipts</code> row carrying a{" "}
                <code className="font-mono">platformPostId</code>,{" "}
                <code className="font-mono">platformUrl</code>, and{" "}
                <code className="font-mono">providerResponseSha256</code>.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="bg-[#101A2B] border border-[#1E2A40] rounded-lg p-3">
                <svg
                  viewBox={`0 0 ${chartW} ${chartH}`}
                  className="w-full h-auto overflow-visible"
                  role="img"
                  aria-label="Publishing receipts over time by Director"
                >
                  {/* Y gridlines + labels */}
                  {yTicks.map((val) => {
                    const y = yForValue(val);
                    return (
                      <g key={val}>
                        <line
                          x1={padL}
                          x2={chartW - padR}
                          y1={y}
                          y2={y}
                          stroke="#1E2A40"
                          strokeDasharray={val === 0 ? undefined : "3 3"}
                        />
                        <text
                          x={padL - 8}
                          y={y + 4}
                          textAnchor="end"
                          fill="#8D9AB3"
                          fontSize="10"
                          fontFamily="JetBrains Mono, monospace"
                        >
                          {val}
                        </text>
                      </g>
                    );
                  })}

                  {/* X day labels */}
                  {days.map((day, idx) => {
                    const step = Math.max(1, Math.ceil(days.length / 7));
                    if (idx % step !== 0 && idx !== days.length - 1) return null;
                    return (
                      <text
                        key={day}
                        x={xForIndex(idx)}
                        y={chartH - 6}
                        textAnchor="middle"
                        fill="#8D9AB3"
                        fontSize="10"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        {formatShortDay(day)}
                      </text>
                    );
                  })}

                  {/* Hover vertical hairline */}
                  {hoveredDayIndex !== null && hoveredDayIndex < days.length && (
                    <line
                      x1={xForIndex(hoveredDayIndex)}
                      x2={xForIndex(hoveredDayIndex)}
                      y1={padT}
                      y2={padT + plotH}
                      stroke="#4F8CFF"
                      strokeOpacity="0.45"
                    />
                  )}

                  {/* Lines + points per Director */}
                  {series.map((s, sIdx) => {
                    const stroke = SERIES_PALETTE[sIdx % SERIES_PALETTE.length];
                    const coords = s.points.map((pt, idx) => ({
                      x: xForIndex(idx),
                      y: yForValue(receiptMode === "daily" ? pt.count : pt.cumulative),
                      val: receiptMode === "daily" ? pt.count : pt.cumulative,
                    }));
                    const pointsAttr = coords.map((c) => `${c.x},${c.y}`).join(" ");
                    return (
                      <g key={s.directorId}>
                        {coords.length > 1 && (
                          <polyline
                            fill="none"
                            stroke={stroke}
                            strokeWidth="2.2"
                            strokeLinejoin="round"
                            strokeLinecap="round"
                            points={pointsAttr}
                          />
                        )}
                        {coords.map((c, idx) => (
                          <circle
                            key={`${s.directorId}-${idx}`}
                            cx={c.x}
                            cy={c.y}
                            r={hoveredDayIndex === idx ? 4.5 : 3}
                            fill={stroke}
                            stroke="#0D1420"
                            strokeWidth="1.5"
                            className="cursor-pointer"
                            onMouseEnter={() => setHoveredDayIndex(idx)}
                            onMouseLeave={() => setHoveredDayIndex(null)}
                          />
                        ))}
                      </g>
                    );
                  })}
                </svg>

                {hoveredDayIndex !== null && days[hoveredDayIndex] && (
                  <div className="mt-2 pt-2 border-t border-[#1E2A40] flex flex-wrap items-center gap-3 text-[11px] font-mono">
                    <span className="text-[#E8EEF8] font-semibold">{days[hoveredDayIndex]}</span>
                    {series.map((s, sIdx) => {
                      const pt = s.points[hoveredDayIndex];
                      const val = receiptMode === "daily" ? pt?.count ?? 0 : pt?.cumulative ?? 0;
                      return (
                        <span key={s.directorId} className="inline-flex items-center gap-1.5 text-[#8D9AB3]">
                          <span
                            className="w-2 h-2 rounded-full"
                            style={{ backgroundColor: SERIES_PALETTE[sIdx % SERIES_PALETTE.length] }}
                          />
                          {s.displayLabel}: <strong className="text-[#E8EEF8]">{val}</strong>
                        </span>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-[11px]">
                {series.map((s, idx) => (
                  <span key={s.directorId} className="inline-flex items-center gap-1.5 text-[#E8EEF8]">
                    <span
                      className="w-2.5 h-2.5 rounded-full"
                      style={{ backgroundColor: SERIES_PALETTE[idx % SERIES_PALETTE.length] }}
                    />
                    <span>{s.displayLabel}</span>
                    <span className="font-mono text-[#8D9AB3] tabular-nums">({s.totalReceipts})</span>
                  </span>
                ))}
              </div>
            </div>
          )}
        </article>
      </section>

      {/* Row 2: Chart 3 (Approval Queue) & Chart 4 (Quota and Cost) */}
      <section aria-label="Approval Queue and Quota Cost Charts" className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {/* CHART 3: Approval Queue (Age + 5-hour window status) */}
        <article className="bg-[#0D1420] border border-[#1E2A40] rounded-xl p-5 flex flex-col gap-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold font-display text-[#E8EEF8]">
                3. Approval Queue &amp; 5-Hour Owner Window
              </h2>
              <p className="text-[11px] text-[#8D9AB3] mt-0.5">
                Pending Owner decisions showing exact request age and deadline progress against the 5-hour HERMES window.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate("approvals")}
              className="px-2.5 py-1 rounded-md border border-[#2C3D5E] hover:border-[#4F8CFF] text-[11px] font-medium text-[#E8EEF8] cursor-pointer"
            >
              Open Approval Center
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            <div className="bg-[#101A2B] border border-[#1E2A40] rounded-lg px-3 py-2">
              <div className="text-[10px] text-[#8D9AB3]">Waiting for Owner</div>
              <div className="text-base font-bold font-mono tabular-nums text-[#FBBF24]">
                {approvalQueue.summary.waitingCount}
              </div>
            </div>
            <div className="bg-[#101A2B] border border-[#1E2A40] rounded-lg px-3 py-2">
              <div className="text-[10px] text-[#8D9AB3]">Within 5h window</div>
              <div className="text-base font-bold font-mono tabular-nums text-[#22D3EE]">
                {approvalQueue.summary.withinWindowCount}
              </div>
            </div>
            <div className="bg-[#101A2B] border border-[#1E2A40] rounded-lg px-3 py-2">
              <div className="text-[10px] text-[#8D9AB3]">5h elapsed (HERMES)</div>
              <div
                className={`text-base font-bold font-mono tabular-nums ${
                  approvalQueue.summary.windowExpiredCount > 0 ? "text-[#F87171]" : "text-[#8D9AB3]"
                }`}
              >
                {approvalQueue.summary.windowExpiredCount}
              </div>
            </div>
            <div className="bg-[#101A2B] border border-[#1E2A40] rounded-lg px-3 py-2">
              <div className="text-[10px] text-[#8D9AB3]">Oldest waiting age</div>
              <div className="text-base font-bold font-mono tabular-nums text-[#E8EEF8]">
                {formatDurationMs(approvalQueue.summary.oldestWaitingAgeMs)}
              </div>
            </div>
          </div>

          {analytics.sourceAvailability?.approvals === "unavailable" ? (
            <div className="bg-[#101A2B] border border-[#FBBF24]/30 rounded-lg p-4 text-xs text-[#FBBF24]">
              `forge_publishing_approvals` table is unavailable in this storage backend. Connect PostgreSQL 15+ to inspect the 5-hour approval queue.
            </div>
          ) : waitingItems.length === 0 ? (
            <div className="flex-1 bg-[#101A2B] border border-[#1E2A40] rounded-lg p-5 text-xs text-[#8D9AB3] space-y-1">
              <p className="text-[#E8EEF8] font-medium">No approval items waiting for Owner decision.</p>
              <p>
                {approvalQueue.summary.decidedCount > 0
                  ? `${approvalQueue.summary.decidedCount} historical approval decision(s) recorded in the ledger.`
                  : "When a Director submits an episode for live publishing, it appears here with its age and 5-hour countdown."}
              </p>
            </div>
          ) : (
            <div className="space-y-2.5 max-h-[300px] overflow-y-auto pr-1">
              {waitingItems.map((item) => {
                const live = computeLiveApprovalWindow(item, nowMs);
                const barColor =
                  live.status === "window_expired"
                    ? "#F87171"
                    : live.status === "within_5h_window"
                    ? "#22D3EE"
                    : "#FBBF24";
                return (
                  <div
                    key={item.approvalId}
                    className="bg-[#101A2B] border border-[#1E2A40] rounded-lg p-3 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <span className="font-semibold text-[#E8EEF8]">{item.displayLabel}</span>
                        <span className="ml-2 text-[10px] font-mono text-[#64748B]">
                          {item.destinations.join(", ")} · {item.artifactSha256Prefix ?? "no-hash"}
                        </span>
                      </div>
                      <span className="text-[11px] font-mono tabular-nums text-[#E8EEF8]">
                        Age: <strong>{formatDurationMs(live.ageMs)}</strong>
                      </span>
                    </div>

                    <div className="h-2 w-full rounded bg-[#070B12] overflow-hidden">
                      <div
                        style={{
                          width: `${Math.max(live.progressPct, live.status === "pending_notification" ? 8 : 4)}%`,
                          backgroundColor: barColor,
                        }}
                        className="h-full transition-all"
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <span
                        className={
                          live.status === "window_expired"
                            ? "text-[#F87171] font-medium"
                            : live.status === "within_5h_window"
                            ? "text-[#22D3EE]"
                            : "text-[#FBBF24]"
                        }
                      >
                        {live.label}
                      </span>
                      <span className="font-mono text-[10px] text-[#8D9AB3]">
                        {item.status}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </article>

        {/* CHART 4: Quota & Cost (Shared YouTube API Pool + Free-Tier Provider Usage) */}
        <article className="bg-[#0D1420] border border-[#1E2A40] rounded-xl p-5 flex flex-col gap-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold font-display text-[#E8EEF8]">
                4. Shared YouTube Quota, Free-Tier Usage &amp; Cost
              </h2>
              <p className="text-[11px] text-[#8D9AB3] mt-0.5">
                Per-Director YouTube API pool share (starvation guard), free-tier provider counts, and measured costs.
              </p>
            </div>
            {youtubePool.starvationRiskCount > 0 && (
              <StatusBadge
                label={`${youtubePool.starvationRiskCount} starvation risk`}
                tone="bad"
              />
            )}
          </div>

          {/* Shared YouTube Quota Sub-chart */}
          <div className="bg-[#101A2B] border border-[#1E2A40] rounded-lg p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-[#E8EEF8]">Shared YouTube API Quota Pool</span>
              <span className="font-mono tabular-nums text-[11px] text-[#8D9AB3]">
                {youtubePool.totalUsedUnits.toLocaleString()} used ·{" "}
                {youtubePool.totalReservedUnits.toLocaleString()} reserved
                {youtubePool.configuredLimitUnits !== null
                  ? ` / ${youtubePool.configuredLimitUnits.toLocaleString()} limit`
                  : " (no DB cap row)"}
              </span>
            </div>

            {youtubePool.directors.length === 0 ? (
              <p className="text-[11px] text-[#8D9AB3]">
                No YouTube quota rows or YouTube quota ledger events recorded yet.
              </p>
            ) : (
              <div className="space-y-2">
                {youtubePool.directors.map((d) => {
                  const total = d.usedUnits + d.reservedUnits;
                  return (
                    <div key={d.directorId} className="space-y-1">
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-[#E8EEF8] font-medium truncate">{d.displayLabel}</span>
                          {d.starvationRisk && (
                            <span className="text-[10px] font-semibold text-[#F87171]">
                              · High pool share ({d.shareOfPoolPct}%)
                            </span>
                          )}
                          {d.inCooldown && (
                            <span className="text-[10px] text-[#FBBF24]">
                              · Cooldown ({d.cooldownCode ?? "active"})
                            </span>
                          )}
                        </div>
                        <span className="font-mono tabular-nums text-[#8D9AB3] shrink-0">
                          {total.toLocaleString()} u ({d.shareOfPoolPct}% pool)
                        </span>
                      </div>
                      <div className="h-2.5 w-full rounded bg-[#070B12] overflow-hidden flex">
                        <div
                          style={{
                            width: `${Math.min(100, d.limitUtilizationPct ?? d.shareOfPoolPct)}%`,
                            backgroundColor: d.starvationRisk ? "#F87171" : "#4F8CFF",
                          }}
                          className="h-full"
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Free-Tier Provider Usage & Telemetry Cost */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="bg-[#101A2B] border border-[#1E2A40] rounded-lg p-3.5 space-y-2">
              <div className="text-xs font-semibold text-[#E8EEF8]">Free-Tier Provider Usage</div>
              {freeTier.providers.length === 0 ? (
                <p className="text-[11px] text-[#8D9AB3]">
                  No free-tier provider reservations or usage recorded yet.
                </p>
              ) : (
                <div className="space-y-2">
                  {freeTier.providers.slice(0, 6).map((p) => {
                    const total = p.totalUsed + p.totalReserved;
                    const barPct =
                      p.totalLimit !== null && p.totalLimit > 0
                        ? Math.min(100, (total / p.totalLimit) * 100)
                        : (total / maxFreeTierUsed) * 100;
                    return (
                      <div key={p.provider} className="space-y-1">
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="text-[#E8EEF8] font-mono truncate">{p.provider}</span>
                          <span className="font-mono tabular-nums text-[#8D9AB3]">
                            {total}
                            {p.totalLimit !== null ? ` / ${p.totalLimit}` : " req"}
                          </span>
                        </div>
                        <div className="h-1.5 w-full rounded bg-[#070B12] overflow-hidden">
                          <div
                            style={{ width: `${Math.max(4, barPct)}%` }}
                            className={`h-full ${p.cooldownCount > 0 ? "bg-[#FBBF24]" : "bg-[#22D3EE]"}`}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="bg-[#101A2B] border border-[#1E2A40] rounded-lg p-3.5 space-y-2">
              <div className="text-xs font-semibold text-[#E8EEF8]">Measured Render &amp; Cost Telemetry</div>
              {costRows.length === 0 ? (
                <p className="text-[11px] text-[#8D9AB3]">
                  No measured cost telemetry recorded yet (`production_cost_telemetry` is empty).
                </p>
              ) : (
                <div className="space-y-1.5 max-h-[160px] overflow-y-auto">
                  {costRows.slice(0, 6).map((c) => (
                    <div
                      key={c.directorId}
                      className="flex items-center justify-between gap-2 text-[11px] border-b border-[#1E2A40] last:border-b-0 pb-1 last:pb-0"
                    >
                      <div className="min-w-0">
                        <div className="text-[#E8EEF8] truncate">{c.displayLabel}</div>
                        <div className="text-[10px] font-mono text-[#8D9AB3] tabular-nums">
                          {c.runsCount} run(s) · {c.vcpuMinutes.toFixed(1)} vCPUm · {formatBytes(c.bandwidthBytes)}
                        </div>
                      </div>
                      <div className="text-right font-mono tabular-nums shrink-0">
                        <div className="text-[#34D399]">
                          {formatMinorCurrency(c.recordedCostMinor, c.currency)}
                        </div>
                        <div className="text-[10px] text-[#8D9AB3]">{c.costBasis}</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </article>
      </section>

      {/* Companion Matrix: Director × Platform Publishing Status */}
      <section aria-label="Director Platform Publishing Status Matrix" className="bg-[#0D1420] border border-[#1E2A40] rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold font-display text-[#E8EEF8]">
              Director × Platform Publishing Status
            </h2>
            <p className="text-[11px] text-[#8D9AB3] mt-0.5">
              Live connection &amp; private-first authorization states across 6 canonical destinations (YouTube Shorts shares the Director&apos;s YouTube OAuth connection without duplicating secrets).
            </p>
            {platformMatrix.destinationCapacity && (
              <p className="text-[11px] font-mono tabular-nums text-[#22D3EE] mt-1">
                {platformMatrix.destinationCapacity.registeredDirectors} Directors ×{" "}
                {platformMatrix.destinationCapacity.destinationsPerDirector} destinations ={" "}
                {platformMatrix.destinationCapacity.configuredCapacitySlots} configured capacity (
                {platformMatrix.destinationCapacity.theoreticalMaxSlots} max at 50) ·{" "}
                {platformMatrix.destinationCapacity.configuredSlots} configured ·{" "}
                {platformMatrix.destinationCapacity.connectedSlots} verified connected ·{" "}
                {platformMatrix.destinationCapacity.liveEnabledSlots} live
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => setShowAllMatrixRows((v) => !v)}
            className="px-2.5 py-1 rounded-md border border-[#2C3D5E] hover:border-[#4F8CFF] text-[11px] text-[#8D9AB3] hover:text-[#E8EEF8] cursor-pointer"
          >
            {showAllMatrixRows
              ? "Active / Configured"
              : `Show all (${platformMatrix.rows.length})`}
          </button>
        </div>

        {/* 5-state legend aligned with Owner matrix standard */}
        <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-[11px] text-[#8D9AB3]">
          {(Object.entries(MATRIX_STATE_STYLE) as [MatrixCellState, (typeof MATRIX_STATE_STYLE)[MatrixCellState]][]).map(
            ([key, meta]) => (
              <span key={key} className="inline-flex items-center gap-1.5">
                <span className={`w-2.5 h-2.5 rounded-xs ${meta.swatchClass}`} aria-hidden="true" />
                <span>{meta.label}</span>
              </span>
            )
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] border-separate border-spacing-1 text-xs">
            <thead>
              <tr className="text-[#8D9AB3] text-[11px]">
                <th className="text-left font-medium py-1 px-2">Director</th>
                {platformMatrix.platforms.map((platform) => {
                  const labels: Record<string, string> = {
                    instagram: "Instagram",
                    facebook: "Facebook",
                    bilibili: "Bilibili",
                    youtube: "YouTube",
                    youtube_shorts: "YT Shorts",
                    snapchat: "Snapchat",
                  };
                  return (
                    <th key={platform} className="text-center font-medium py-1 px-1">
                      {labels[platform] ?? platform}
                    </th>
                  );
                })}
                <th className="text-right font-medium py-1 px-2">Published</th>
              </tr>
            </thead>
            <tbody>
              {visibleMatrixRows.length === 0 ? (
                <tr>
                  <td colSpan={platformMatrix.platforms.length + 2} className="py-4 px-2 text-center text-[#8D9AB3]">
                    No Directors registered in this workspace yet.
                  </td>
                </tr>
              ) : (
                visibleMatrixRows.map((row) => (
                  <tr key={row.directorId}>
                    <td className="py-1.5 px-2 text-[#E8EEF8] font-medium whitespace-nowrap">
                      <span>{row.displayLabel}</span>
                      <span className="ml-1.5 text-[10px] font-mono text-[#64748B]">
                        {row.directorId}
                      </span>
                    </td>
                    {platformMatrix.platforms.map((platform) => {
                      const cell = row.platforms[platform] ?? {
                        state: "not_configured" as MatrixCellState,
                        handle: null,
                      };
                      const style = MATRIX_STATE_STYLE[cell.state] ?? MATRIX_STATE_STYLE.not_configured;
                      const oauthNote = cell.sharesOAuthWith
                        ? ` · shares ${cell.sharesOAuthWith} OAuth`
                        : "";
                      return (
                        <td key={platform} className="p-0.5">
                          <div
                            title={`${row.displayLabel} · ${platform}: ${style.label}${oauthNote}${
                              cell.handle ? ` (${cell.handle})` : ""
                            }`}
                            aria-label={`${row.displayLabel} ${platform} ${style.label}`}
                            className={`h-7 rounded border flex items-center justify-center text-[10px] font-medium px-1.5 ${style.cellClass}`}
                          >
                            {style.short}
                          </div>
                        </td>
                      );
                    })}
                    <td className="py-1.5 px-2 text-right font-mono tabular-nums text-[11px] text-[#8D9AB3] whitespace-nowrap">
                      {row.publishedCount > 0 ? (
                        <span className="text-[#34D399] font-semibold">{row.publishedCount}</span>
                      ) : (
                        "none yet"
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
