import React, { useState } from "react";
import type { Agent } from "../types/models";
import type {
  CommercialLedgerEntryDto,
  CommercialProgramDto,
  CommercialSummaryDto,
} from "../types/ownerApi";
import type { DataSourceStatus } from "../types/dataState";
import { MetricCard, StatusBadge, StatusTone } from "../components/StatusBadge";
import { DataSourceNotice, ScreenHeader } from "../components/DataSourceBadge";

interface CommercialScreenProps {
  agents: Agent[];
  selectedAgentId: string;
  onSelectAgent: (agentId: string) => void;
  programs: CommercialProgramDto[];
  ledgerEntries: CommercialLedgerEntryDto[];
  summary: CommercialSummaryDto | null;
  status: DataSourceStatus;
  onRefresh: () => void;
  onCreateProgram: (payload: Record<string, unknown>) => Promise<void>;
  onTransitionProgram: (programId: string, payload: Record<string, unknown>) => Promise<void>;
  onRecordEntry: (payload: Record<string, unknown>) => Promise<void>;
  busy: boolean;
}

const STREAM_TYPES = [
  "platform_monetisation",
  "affiliate_marketing",
  "brand_collaboration",
  "brand_sponsorship",
  "ip_licensing",
];

const ENTRY_CLASSES = [
  "estimated_revenue",
  "potential_revenue",
  "contracted_revenue",
  "earned_revenue",
  "verified_platform_revenue",
  "affiliate_commission",
  "received_payment",
  "operating_cost",
  "provider_cost",
];

function toneForProgram(status: string): StatusTone {
  if (status === "ACTIVE" || status === "OWNER_APPROVED" || status === "COMPLETED") return "ok";
  if (status === "REJECTED") return "bad";
  return "warn";
}

function formatMinor(minor: number | undefined, currency: string): string {
  const value = typeof minor === "number" ? minor / 100 : 0;
  return `${currency} ${value.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export const CommercialScreen: React.FC<CommercialScreenProps> = ({
  agents,
  selectedAgentId,
  onSelectAgent,
  programs,
  ledgerEntries,
  summary,
  status,
  onRefresh,
  onCreateProgram,
  onTransitionProgram,
  onRecordEntry,
  busy,
}) => {
  const connected = status.state === "live" || status.state === "stale";

  const [streamType, setStreamType] = useState("platform_monetisation");
  const [progTitle, setProgTitle] = useState("");
  const [counterpartyName, setCounterpartyName] = useState("");
  const [disclosureText, setDisclosureText] = useState("");
  const [promoteMainVideo, setPromoteMainVideo] = useState(false);
  const [rightsVerified, setRightsVerified] = useState(false);

  const [entryClass, setEntryClass] = useState("received_payment");
  const [currency, setCurrency] = useState("USD");
  const [amountMinor, setAmountMinor] = useState(10000);
  const [occurredOn, setOccurredOn] = useState(() => new Date().toISOString().slice(0, 10));
  const [sourceReference, setSourceReference] = useState("");
  const [ownerApprovalRef, setOwnerApprovalRef] = useState("");
  const [disclosureVerified, setDisclosureVerified] = useState(false);

  const currencyRows = summary?.currencies ? Object.values(summary.currencies) : [];

  return (
    <div className="space-y-6">
      <ScreenHeader
        title="Commercial Programs &amp; 9-Class Financial Ledger (G2)"
        subtitle="Separates estimated/potential revenue from verified earnings and received cash. Main-video promotion stays disabled unless explicitly opted in (Rule 9)."
        status={status}
        onRefresh={onRefresh}
      />

      {!connected ? (
        <DataSourceNotice status={status} title="commercial ledger" onRetry={onRefresh} />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-[#8D9AB3]">Active Director Scope:</span>
            <select
              value={selectedAgentId}
              onChange={(e) => onSelectAgent(e.target.value)}
              className="px-2.5 py-1.5 rounded bg-[#0D1420] border border-[#1E2A40] text-xs font-mono text-[#E8EEF8]"
            >
              {agents.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.id}
                </option>
              ))}
            </select>
          </div>

          {/* Multi-currency summary cards */}
          <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <MetricCard label="Commercial Programs" value={programs.length} tone="info" />
            <MetricCard label="Ledger Entries" value={ledgerEntries.length} tone="info" />
            {currencyRows.slice(0, 2).map((row) => {
              const verifiedRevenue =
                (row.actualVerified?.earnedRevenueMinor ?? 0) +
                (row.actualVerified?.verifiedPlatformRevenueMinor ?? 0) +
                (row.actualVerified?.affiliateCommissionMinor ?? 0);
              return (
                <MetricCard
                  key={row.currency}
                  label={`Received (${row.currency})`}
                  value={formatMinor(row.actualVerified?.receivedPaymentMinor, row.currency)}
                  subtext={`Verified: ${formatMinor(verifiedRevenue, row.currency)} · Costs: ${formatMinor(row.actualVerified?.totalCostsMinor, row.currency)}`}
                  tone="ok"
                />
              );
            })}
          </section>

          {/* Currency Breakdown Table */}
          {currencyRows.length > 0 && (
            <section className="bg-[#0D1420] border border-[#1E2A40] rounded-xl p-5 space-y-3">
              <h2 className="text-sm font-bold font-display text-[#E8EEF8]">
                Verified P&amp;L vs Estimated Figures by Currency
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {currencyRows.map((row) => {
                  const verifiedRevenue =
                    (row.actualVerified?.earnedRevenueMinor ?? 0) +
                    (row.actualVerified?.verifiedPlatformRevenueMinor ?? 0) +
                    (row.actualVerified?.affiliateCommissionMinor ?? 0);
                  return (
                    <div key={row.currency} className="bg-[#101A2B] border border-[#1E2A40] rounded-lg p-3.5 space-y-2 text-xs">
                      <div className="flex items-center justify-between font-bold text-[#22D3EE]">
                        <span>{row.currency}</span>
                        <span className="font-mono text-[#34D399] tabular-nums">
                          Cash Received: {formatMinor(row.actualVerified?.receivedPaymentMinor, row.currency)}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-1.5 text-[11px] font-mono tabular-nums text-[#8D9AB3]">
                        <div>Verified earned: {formatMinor(verifiedRevenue, row.currency)}</div>
                        <div>Est / Potential (excl. P&amp;L): {formatMinor(row.nonActualExcludedFromPnl?.totalNonActualMinor, row.currency)}</div>
                        <div>Total costs: {formatMinor(row.actualVerified?.totalCostsMinor, row.currency)}</div>
                        <div>Cash P&amp;L: {formatMinor(row.actualVerified?.cashProfitLossMinor, row.currency)}</div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Create Program & Record Ledger Entry */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
            <section className="bg-[#0D1420] border border-[#1E2A40] rounded-xl p-5 space-y-3.5">
              <h2 className="text-sm font-bold font-display text-[#E8EEF8]">
                Intake Commercial Program ({selectedAgentId})
              </h2>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void onCreateProgram({
                    directorId: selectedAgentId,
                    idempotencyKey: `prog-${selectedAgentId}-${Date.now()}`,
                    streamType,
                    title: progTitle.trim(),
                    counterpartyName: counterpartyName.trim() || undefined,
                    disclosureText: disclosureText.trim() || undefined,
                    promoteMainVideo,
                    rightsVerified,
                  });
                  setProgTitle("");
                }}
                className="space-y-3 bg-[#101A2B] border border-[#1E2A40] rounded-lg p-3.5"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <select
                    value={streamType}
                    onChange={(e) => setStreamType(e.target.value)}
                    className="px-2.5 py-1.5 rounded bg-[#070B12] border border-[#1E2A40] text-xs text-[#E8EEF8]"
                  >
                    {STREAM_TYPES.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                  <input
                    type="text"
                    required
                    value={progTitle}
                    onChange={(e) => setProgTitle(e.target.value)}
                    placeholder="Program title"
                    className="px-2.5 py-1.5 rounded bg-[#070B12] border border-[#1E2A40] text-xs text-[#E8EEF8]"
                  />
                  <input
                    type="text"
                    value={counterpartyName}
                    onChange={(e) => setCounterpartyName(e.target.value)}
                    placeholder="Sponsor / counterparty (optional)"
                    className="px-2.5 py-1.5 rounded bg-[#070B12] border border-[#1E2A40] text-xs text-[#E8EEF8]"
                  />
                  <input
                    type="text"
                    value={disclosureText}
                    onChange={(e) => setDisclosureText(e.target.value)}
                    placeholder="Disclosure statement (req for affiliate/sponsor)"
                    className="px-2.5 py-1.5 rounded bg-[#070B12] border border-[#1E2A40] text-xs text-[#E8EEF8]"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-4 text-xs text-[#8D9AB3]">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={promoteMainVideo}
                      onChange={(e) => setPromoteMainVideo(e.target.checked)}
                    />
                    Opt-in Main Video Promo (Rule 9)
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={rightsVerified}
                      onChange={(e) => setRightsVerified(e.target.checked)}
                    />
                    Rights Verified (Rule 12)
                  </label>
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-1.5 rounded bg-[#4F8CFF]/20 border border-[#4F8CFF]/50 text-xs font-semibold text-[#22D3EE] hover:bg-[#4F8CFF]/30 cursor-pointer"
                >
                  Create Proposed Program
                </button>
              </form>

              <div className="space-y-2 max-h-72 overflow-y-auto">
                {programs.length === 0 ? (
                  <p className="text-xs text-[#8D9AB3]">No commercial programs recorded.</p>
                ) : (
                  programs.map((prog) => (
                    <div key={prog.id} className="bg-[#101A2B] border border-[#1E2A40] rounded-lg p-3 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-xs font-bold text-[#E8EEF8]">{prog.title}</div>
                          <div className="text-[11px] font-mono text-[#8D9AB3]">
                            {prog.directorId} · {prog.streamType}
                          </div>
                        </div>
                        <StatusBadge label={prog.status} tone={toneForProgram(prog.status)} />
                      </div>
                      {prog.status === "PROPOSED" && (
                        <div className="flex gap-2">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void onTransitionProgram(prog.id, {
                                targetStatus: "OWNER_APPROVED",
                                ownerApprovalRef: `owner-console-${Date.now()}`,
                                rightsVerified: prog.rightsVerified || true,
                              })
                            }
                            className="px-2.5 py-1 rounded border border-[#34D399]/40 text-[11px] text-[#34D399] cursor-pointer"
                          >
                            Owner Approve
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void onTransitionProgram(prog.id, { targetStatus: "REJECTED" })
                            }
                            className="px-2.5 py-1 rounded border border-[#F87171]/40 text-[11px] text-[#F87171] cursor-pointer"
                          >
                            Reject
                          </button>
                        </div>
                      )}
                      {prog.status === "OWNER_APPROVED" && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void onTransitionProgram(prog.id, {
                              targetStatus: "ACTIVE",
                              ownerApprovalRef: prog.ownerApprovalRef ?? `owner-console-${Date.now()}`,
                            })
                          }
                          className="px-2.5 py-1 rounded border border-[#22D3EE]/40 text-[11px] text-[#22D3EE] cursor-pointer"
                        >
                          Activate Program
                        </button>
                      )}
                    </div>
                  ))
                )}
              </div>
            </section>

            {/* 9-Class Append-Only Ledger Entry Form */}
            <section className="bg-[#0D1420] border border-[#1E2A40] rounded-xl p-5 space-y-3.5">
              <h2 className="text-sm font-bold font-display text-[#E8EEF8]">
                Record Append-Only Ledger Entry ({selectedAgentId})
              </h2>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void onRecordEntry({
                    directorId: selectedAgentId,
                    idempotencyKey: `ledger-${selectedAgentId}-${Date.now()}`,
                    entryClass,
                    currency: currency.trim().toUpperCase(),
                    amountMinor: Number(amountMinor),
                    occurredOn,
                    sourceReference: sourceReference.trim(),
                    ownerApprovalRef: ownerApprovalRef.trim() || undefined,
                    disclosureVerified,
                  });
                  setSourceReference("");
                }}
                className="space-y-3 bg-[#101A2B] border border-[#1E2A40] rounded-lg p-3.5"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <select
                    value={entryClass}
                    onChange={(e) => setEntryClass(e.target.value)}
                    className="px-2.5 py-1.5 rounded bg-[#070B12] border border-[#1E2A40] text-xs text-[#E8EEF8]"
                  >
                    {ENTRY_CLASSES.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                  <input
                    type="text"
                    maxLength={3}
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value.toUpperCase())}
                    placeholder="Currency (e.g. USD)"
                    className="px-2.5 py-1.5 rounded bg-[#070B12] border border-[#1E2A40] text-xs font-mono text-[#E8EEF8]"
                  />
                  <input
                    type="number"
                    min={1}
                    value={amountMinor}
                    onChange={(e) => setAmountMinor(Number(e.target.value))}
                    placeholder="Amount (minor units, e.g. cents)"
                    className="px-2.5 py-1.5 rounded bg-[#070B12] border border-[#1E2A40] text-xs tabular-nums text-[#E8EEF8]"
                  />
                  <input
                    type="date"
                    value={occurredOn}
                    onChange={(e) => setOccurredOn(e.target.value)}
                    className="px-2.5 py-1.5 rounded bg-[#070B12] border border-[#1E2A40] text-xs font-mono text-[#E8EEF8]"
                  />
                  <input
                    type="text"
                    required
                    value={sourceReference}
                    onChange={(e) => setSourceReference(e.target.value)}
                    placeholder="Invoice / Payout / Receipt Reference"
                    className="px-2.5 py-1.5 rounded bg-[#070B12] border border-[#1E2A40] text-xs text-[#E8EEF8]"
                  />
                  <input
                    type="text"
                    value={ownerApprovalRef}
                    onChange={(e) => setOwnerApprovalRef(e.target.value)}
                    placeholder="Owner Approval Ref (for contracted)"
                    className="px-2.5 py-1.5 rounded bg-[#070B12] border border-[#1E2A40] text-xs text-[#E8EEF8]"
                  />
                </div>
                <label className="inline-flex items-center gap-1.5 text-xs text-[#8D9AB3] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={disclosureVerified}
                    onChange={(e) => setDisclosureVerified(e.target.checked)}
                  />
                  Disclosure Verified
                </label>
                <div>
                  <button
                    type="submit"
                    disabled={busy}
                    className="px-4 py-1.5 rounded bg-[#4F8CFF]/20 border border-[#4F8CFF]/50 text-xs font-semibold text-[#22D3EE] hover:bg-[#4F8CFF]/30 cursor-pointer"
                  >
                    Record Ledger Entry
                  </button>
                </div>
              </form>

              <div className="space-y-1.5 max-h-72 overflow-y-auto">
                {ledgerEntries.length === 0 ? (
                  <p className="text-xs text-[#8D9AB3]">No financial ledger entries recorded.</p>
                ) : (
                  ledgerEntries.map((entry) => (
                    <div key={entry.id} className="flex items-center justify-between gap-2 bg-[#101A2B] border border-[#1E2A40] rounded px-3 py-2 text-xs font-mono tabular-nums">
                      <div className="min-w-0 truncate">
                        <span className="text-[#22D3EE]">{entry.entryClass}</span> · {entry.directorId} · {entry.sourceReference}
                      </div>
                      <span className="text-[#E8EEF8] shrink-0">
                        {formatMinor(entry.amountMinor, entry.currency)} ({entry.occurredOn})
                      </span>
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>
        </>
      )}
    </div>
  );
};
