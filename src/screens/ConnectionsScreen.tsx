import React, { useState } from "react";
import type { Agent } from "../types/models";
import type {
  ComplianceAuditDto,
  ConnectionView,
  DistributionAuditEventDto,
  DistributionProfileDto,
  PlatformCapabilityDto,
} from "../types/ownerApi";
import type { DataSourceStatus } from "../types/dataState";
import { StatusBadge, StatusTone } from "../components/StatusBadge";
import { DataSourceNotice, ScreenHeader } from "../components/DataSourceBadge";

interface ConnectionsScreenProps {
  agents: Agent[];
  connections: ConnectionView[];
  distributionProfiles: DistributionProfileDto[];
  capabilities: PlatformCapabilityDto[];
  complianceAudits: ComplianceAuditDto[];
  distributionAudit: DistributionAuditEventDto[];
  selectedAgentId: string;
  onSelectAgent: (agentId: string) => void;
  status: DataSourceStatus;
  distributionStatus: DataSourceStatus;
  onRefresh: () => void;
  onUpsertProfile: (payload: Record<string, unknown>) => Promise<void>;
  onTransitionProfile: (
    directorId: string,
    platform: string,
    payload: Record<string, unknown>
  ) => Promise<void>;
  onUpsertCapability: (payload: Record<string, unknown>) => Promise<void>;
  onUpsertComplianceAudit: (payload: Record<string, unknown>) => Promise<void>;
  backendGap: string;
  busy: boolean;
}

const PLATFORMS = [
  "instagram",
  "facebook",
  "bilibili",
  "youtube",
  "youtube_shorts",
  "snapchat",
];

const DEFAULT_FORMATS_BY_PLATFORM: Record<string, string[]> = {
  instagram: ["reels", "vertical"],
  facebook: ["reels", "longform", "vertical"],
  bilibili: ["longform", "shorts", "vertical"],
  youtube: ["longform"],
  youtube_shorts: ["shorts", "vertical"],
  snapchat: ["spotlight", "shorts", "vertical"],
};

function toneFor(status: string): StatusTone {
  if (
    status === "connected" ||
    status === "active" ||
    status === "live_enabled" ||
    status === "verified" ||
    status === "approved"
  ) {
    return "ok";
  }
  if (status === "suspended" || status === "rejected" || status === "unsupported") {
    return "bad";
  }
  return "warn";
}

/**
 * Per-Director OAuth connections (GET /api/connections/directors/:agentId) plus
 * governed G1/G3/G5 Distribution Profiles, Platform Capabilities Matrix, and
 * Compliance Audits (/api/distribution-profiles/*).
 */
export const ConnectionsScreen: React.FC<ConnectionsScreenProps> = ({
  agents,
  connections,
  distributionProfiles,
  capabilities,
  complianceAudits,
  distributionAudit,
  selectedAgentId,
  onSelectAgent,
  status,
  distributionStatus,
  onRefresh,
  onUpsertProfile,
  onTransitionProfile,
  onUpsertCapability,
  onUpsertComplianceAudit,
  backendGap,
  busy,
}) => {
  const connected = status.state === "live" || status.state === "stale";
  const distConnected = distributionStatus.state === "live" || distributionStatus.state === "stale";

  const [platform, setPlatform] = useState("youtube");
  const [accountRef, setAccountRef] = useState("");
  const [language, setLanguage] = useState("en");
  const [region, setRegion] = useState("global");
  const [receiptIdByProfile, setReceiptIdByProfile] = useState<Record<string, string>>({});

  const [capPlatform, setCapPlatform] = useState("youtube");
  const [capFeature, setCapFeature] = useState("longform_upload");
  const [capState, setCapState] = useState("verified");
  const [capEvidenceId, setCapEvidenceId] = useState("ev-verified-001");

  const [auditPlatform, setAuditPlatform] = useState("youtube");
  const [auditKind, setAuditKind] = useState("official_api_only");
  const [auditStatus, setAuditStatus] = useState("approved");
  const [auditEvidenceRef, setAuditEvidenceRef] = useState("policy-doc-official-api");

  return (
    <div className="space-y-6">
      <ScreenHeader
        title="Platform Connections &amp; Distribution Governance (Rules 16 &amp; 17)"
        subtitle="Each Director owns 6 publishing destination slots (50 × 6 = 300 configured capacity) with isolated OAuth locators. YouTube Shorts reuses the Director's YouTube OAuth connection without duplicating secrets."
        status={status}
        onRefresh={onRefresh}
      />

      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2 text-xs font-semibold text-[#8D9AB3]">
          <span>Select Director ({agents.length} registered · {agents.length * PLATFORMS.length} destination slots capacity)</span>
          <select
            aria-label="Select Director dropdown"
            value={selectedAgentId}
            onChange={(e) => onSelectAgent(e.target.value)}
            className="px-2.5 py-1 rounded bg-[#0D1420] border border-[#1E2A40] text-xs font-mono text-[#E8EEF8]"
          >
            {agents.map((agent) => (
              <option key={agent.id} value={agent.id}>
                {agent.id}
              </option>
            ))}
          </select>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-5 lg:grid-cols-8 gap-2 max-h-40 overflow-y-auto pr-1">
          {agents.map((agent) => {
            const selected = agent.id === selectedAgentId;
            return (
              <button
                key={agent.id}
                type="button"
                onClick={() => onSelectAgent(agent.id)}
                className={`px-3 py-2 rounded-lg border text-left transition-colors cursor-pointer ${
                  selected
                    ? "bg-[#4F8CFF]/15 border-[#4F8CFF]"
                    : "bg-[#0D1420] border-[#1E2A40] hover:border-[#2C3D5E]"
                }`}
              >
                <div
                  className={`text-xs font-semibold font-mono truncate ${
                    selected ? "text-[#22D3EE]" : "text-[#E8EEF8]"
                  }`}
                >
                  {agent.id}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* OAuth & Secret Slots */}
      {!connected ? (
        <DataSourceNotice
          status={status}
          title={`OAuth connections for ${selectedAgentId}`}
          onRetry={onRefresh}
        />
      ) : connections.length === 0 ? (
        <div className="bg-[#0D1420] border border-[#1E2A40] rounded-xl p-6 text-center space-y-1.5">
          <p className="text-sm text-[#E8EEF8]">
            No OAuth secret slot is bound for Director {selectedAgentId}.
          </p>
          <p className="text-xs text-[#8D9AB3]">{backendGap}</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {connections.map((connection) => (
            <div
              key={connection.id}
              className="bg-[#0D1420] border border-[#1E2A40] rounded-xl p-4 space-y-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="text-sm font-bold text-[#E8EEF8]">
                    {connection.label ?? connection.providerKey}
                  </h2>
                  <p className="text-xs text-[#22D3EE] mt-0.5 tabular-nums">
                    Director {connection.agentId} · {connection.kind || "kind not set"}
                  </p>
                </div>
                <StatusBadge label={connection.status} tone={toneFor(connection.status)} />
              </div>

              <div className="bg-[#101A2B] border border-[#1E2A40] rounded-lg px-3 py-2 space-y-0.5">
                <div className="text-[11px] font-semibold text-[#8D9AB3]">Provider key</div>
                <div className="text-xs font-mono text-[#34D399] break-all">
                  {connection.providerKey}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 text-[11px] text-[#8D9AB3] tabular-nums">
                <span>Connection id: {connection.id.slice(0, 8)}…</span>
                <span>Last verified: {connection.lastVerifiedAt ?? "never"}</span>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* G1 / G5 Director Distribution Profiles */}
      {!distConnected ? (
        <DataSourceNotice
          status={distributionStatus}
          title={`distribution profiles for ${selectedAgentId}`}
          onRetry={onRefresh}
        />
      ) : (
        <div className="space-y-5">
          <section className="bg-[#0D1420] border border-[#1E2A40] rounded-xl p-5 space-y-4">
            <div>
              <h2 className="text-sm font-bold font-display text-[#E8EEF8]">
                Director Distribution Profiles (6 Destination Slots · 6-State Machine)
              </h2>
              <p className="text-xs text-[#8D9AB3] mt-0.5">
                Profiles track per-Director isolation, allowed formats, disclosure defaults, and
                fail-closed live enablement gated on a verified platform receipt.
              </p>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void onUpsertProfile({
                  directorId: selectedAgentId,
                  platform,
                  destination: platform,
                  accountRef: accountRef.trim() || undefined,
                  language: language.trim() || "en",
                  region: region.trim() || "global",
                  allowedFormats: DEFAULT_FORMATS_BY_PLATFORM[platform] ?? ["vertical"],
                });
                setAccountRef("");
              }}
              className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 bg-[#101A2B] border border-[#1E2A40] rounded-lg p-3.5"
            >
              <select
                value={platform}
                onChange={(e) => setPlatform(e.target.value)}
                className="px-2.5 py-1.5 rounded bg-[#070B12] border border-[#1E2A40] text-xs text-[#E8EEF8]"
              >
                {PLATFORMS.map((p) => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </select>
              <input
                type="text"
                value={accountRef}
                onChange={(e) => setAccountRef(e.target.value)}
                placeholder="Public channel handle (no secrets)"
                className="px-2.5 py-1.5 rounded bg-[#070B12] border border-[#1E2A40] text-xs text-[#E8EEF8]"
              />
              <input
                type="text"
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                placeholder="Language (e.g. en, hi)"
                className="px-2.5 py-1.5 rounded bg-[#070B12] border border-[#1E2A40] text-xs font-mono text-[#E8EEF8]"
              />
              <input
                type="text"
                value={region}
                onChange={(e) => setRegion(e.target.value)}
                placeholder="Region (e.g. global)"
                className="px-2.5 py-1.5 rounded bg-[#070B12] border border-[#1E2A40] text-xs font-mono text-[#E8EEF8]"
              />
              <button
                type="submit"
                disabled={busy}
                className="px-3 py-1.5 rounded bg-[#4F8CFF]/20 border border-[#4F8CFF]/50 text-xs font-semibold text-[#22D3EE] cursor-pointer disabled:opacity-50"
              >
                Save Distribution Profile
              </button>
            </form>

            {platform === "youtube_shorts" && (
              <p className="text-[11px] text-[#22D3EE]">
                YouTube Shorts is tracked as an independent destination slot while sharing this Director&apos;s own `youtube` OAuth connection without duplicating secrets.
              </p>
            )}

            {distributionProfiles.length === 0 ? (
              <p className="text-xs text-[#8D9AB3]">
                No distribution profiles configured for Director {selectedAgentId}.
              </p>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
                {distributionProfiles.map((prof) => {
                  const rowKey = `${prof.directorId}:${prof.platform}`;
                  const receiptVal = receiptIdByProfile[rowKey] ?? "";
                  return (
                    <div
                      key={rowKey}
                      className="bg-[#101A2B] border border-[#1E2A40] rounded-lg p-3.5 space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-xs font-bold text-[#E8EEF8] uppercase">
                            {prof.platform} · {prof.accountRef ?? "handle unset"}
                          </div>
                          <div className="text-[11px] font-mono text-[#8D9AB3]">
                            {prof.language}/{prof.region} · v{prof.charterVersion} · formats:{" "}
                            {prof.allowedFormats.join(", ")}
                            {prof.sharesOAuthWith ? ` · OAuth: ${prof.sharesOAuthWith}` : ""}
                          </div>
                        </div>
                        <StatusBadge label={prof.status} tone={toneFor(prof.status)} />
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        {prof.status === "credentials_pending" && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void onTransitionProfile(prof.directorId, prof.platform, {
                                targetStatus: "access_unverified",
                                reason: "OAuth slot bound pending receipt",
                              })
                            }
                            className="px-2.5 py-1 rounded border border-[#22D3EE]/40 text-[11px] text-[#22D3EE] cursor-pointer"
                          >
                            → access_unverified
                          </button>
                        )}
                        {(prof.status === "access_unverified" || prof.status === "suspended") && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void onTransitionProfile(prof.directorId, prof.platform, {
                                targetStatus: "approved_private_only",
                                reason: "Owner approved private rehearsal",
                                ownerApproved: true,
                              })
                            }
                            className="px-2.5 py-1 rounded border border-[#34D399]/40 text-[11px] text-[#34D399] cursor-pointer"
                          >
                            → approved_private_only
                          </button>
                        )}
                        {prof.status === "approved_private_only" && (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <input
                              type="text"
                              value={receiptVal}
                              onChange={(e) =>
                                setReceiptIdByProfile((prev) => ({
                                  ...prev,
                                  [rowKey]: e.target.value,
                                }))
                              }
                              placeholder="Verified receipt ID"
                              className="px-2 py-1 rounded bg-[#070B12] border border-[#1E2A40] text-[11px] font-mono text-[#E8EEF8]"
                            />
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                void onTransitionProfile(prof.directorId, prof.platform, {
                                  targetStatus: "live_enabled",
                                  reason: "Live upload enabled after verified receipt",
                                  receiptId: receiptVal.trim() || undefined,
                                  ownerApproved: true,
                                })
                              }
                              className="px-2.5 py-1 rounded border border-[#34D399]/50 text-[11px] text-[#34D399] cursor-pointer"
                            >
                              → live_enabled
                            </button>
                          </div>
                        )}
                        {prof.status !== "suspended" && prof.status !== "not_configured" && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void onTransitionProfile(prof.directorId, prof.platform, {
                                targetStatus: "suspended",
                                reason: "Suspended by Owner",
                              })
                            }
                            className="px-2.5 py-1 rounded border border-[#F87171]/40 text-[11px] text-[#F87171] cursor-pointer"
                          >
                            Suspend
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* G3 Platform Capabilities & Compliance Audits */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
            <section className="bg-[#0D1420] border border-[#1E2A40] rounded-xl p-5 space-y-3.5">
              <h2 className="text-sm font-bold font-display text-[#E8EEF8]">
                Platform Capability Matrix (G3 — Evidence-Gated)
              </h2>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void onUpsertCapability({
                    directorId: selectedAgentId,
                    platform: capPlatform,
                    feature: capFeature.trim(),
                    supportState: capState,
                    evidenceReceiptId: capState === "verified" ? capEvidenceId.trim() : undefined,
                  });
                }}
                className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 bg-[#101A2B] border border-[#1E2A40] rounded-lg p-3"
              >
                <select
                  value={capPlatform}
                  onChange={(e) => setCapPlatform(e.target.value)}
                  className="px-2.5 py-1.5 rounded bg-[#070B12] border border-[#1E2A40] text-xs text-[#E8EEF8]"
                >
                  {PLATFORMS.map((p) => (
                    <option key={p} value={p}>{p}</option>
                  ))}
                </select>
                <input
                  type="text"
                  required
                  value={capFeature}
                  onChange={(e) => setCapFeature(e.target.value)}
                  placeholder="Capability feature key"
                  className="px-2.5 py-1.5 rounded bg-[#070B12] border border-[#1E2A40] text-xs font-mono text-[#E8EEF8]"
                />
                <select
                  value={capState}
                  onChange={(e) => setCapState(e.target.value)}
                  className="px-2.5 py-1.5 rounded bg-[#070B12] border border-[#1E2A40] text-xs text-[#E8EEF8]"
                >
                  <option value="unknown">unknown</option>
                  <option value="documented_untested">documented_untested</option>
                  <option value="verified">verified</option>
                  <option value="unsupported">unsupported</option>
                </select>
                <input
                  type="text"
                  value={capEvidenceId}
                  onChange={(e) => setCapEvidenceId(e.target.value)}
                  placeholder="Evidence receipt id (req if verified)"
                  className="px-2.5 py-1.5 rounded bg-[#070B12] border border-[#1E2A40] text-xs font-mono text-[#E8EEF8]"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="sm:col-span-2 px-3 py-1.5 rounded bg-[#4F8CFF]/20 border border-[#4F8CFF]/50 text-xs font-semibold text-[#22D3EE] cursor-pointer"
                >
                  Save Capability Check
                </button>
              </form>

              <div className="space-y-2 max-h-56 overflow-y-auto">
                {capabilities.map((c) => (
                  <div
                    key={c.id ?? `${c.platform}-${c.feature}`}
                    className="flex items-center justify-between gap-2 bg-[#101A2B] border border-[#1E2A40] rounded px-3 py-2 text-xs"
                  >
                    <span className="font-mono text-[#E8EEF8]">
                      {c.platform} · {c.feature}
                    </span>
                    <StatusBadge label={c.supportState} tone={toneFor(c.supportState)} />
                  </div>
                ))}
              </div>
            </section>

            <section className="bg-[#0D1420] border border-[#1E2A40] rounded-xl p-5 space-y-3.5">
              <h2 className="text-sm font-bold font-display text-[#E8EEF8]">
                Platform Compliance Audits (§10.4.6)
              </h2>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void onUpsertComplianceAudit({
                    directorId: selectedAgentId,
                    platform: auditPlatform,
                    auditKind: auditKind.trim(),
                    status: auditStatus,
                    evidenceRef: auditStatus === "approved" ? auditEvidenceRef.trim() : undefined,
                  });
                }}
                className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 bg-[#101A2B] border border-[#1E2A40] rounded-lg p-3"
              >
                <select
                  value={auditPlatform}
                  onChange={(e) => setAuditPlatform(e.target.value)}
                  className="px-2.5 py-1.5 rounded bg-[#070B12] border border-[#1E2A40] text-xs text-[#E8EEF8]"
                >
                  {PLATFORMS.map((p) => (
                    <option key={p} value={p}>{p}</option>
                  ))}
                </select>
                <input
                  type="text"
                  required
                  value={auditKind}
                  onChange={(e) => setAuditKind(e.target.value)}
                  placeholder="Audit kind (e.g. official_api_only)"
                  className="px-2.5 py-1.5 rounded bg-[#070B12] border border-[#1E2A40] text-xs font-mono text-[#E8EEF8]"
                />
                <select
                  value={auditStatus}
                  onChange={(e) => setAuditStatus(e.target.value)}
                  className="px-2.5 py-1.5 rounded bg-[#070B12] border border-[#1E2A40] text-xs text-[#E8EEF8]"
                >
                  <option value="unknown">unknown</option>
                  <option value="pending_review">pending_review</option>
                  <option value="approved">approved</option>
                  <option value="rejected">rejected</option>
                </select>
                <input
                  type="text"
                  value={auditEvidenceRef}
                  onChange={(e) => setAuditEvidenceRef(e.target.value)}
                  placeholder="Evidence reference (req if approved)"
                  className="px-2.5 py-1.5 rounded bg-[#070B12] border border-[#1E2A40] text-xs font-mono text-[#E8EEF8]"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="sm:col-span-2 px-3 py-1.5 rounded bg-[#4F8CFF]/20 border border-[#4F8CFF]/50 text-xs font-semibold text-[#22D3EE] cursor-pointer"
                >
                  Record Compliance Audit
                </button>
              </form>

              <div className="space-y-2 max-h-56 overflow-y-auto">
                {complianceAudits.map((a) => (
                  <div
                    key={a.id ?? `${a.platform}-${a.auditKind}`}
                    className="flex items-center justify-between gap-2 bg-[#101A2B] border border-[#1E2A40] rounded px-3 py-2 text-xs"
                  >
                    <span className="font-mono text-[#E8EEF8]">
                      {a.platform} · {a.auditKind}
                    </span>
                    <StatusBadge label={a.status} tone={toneFor(a.status)} />
                  </div>
                ))}
              </div>
            </section>
          </div>

          {distributionAudit.length > 0 && (
            <section className="bg-[#0D1420] border border-[#1E2A40] rounded-xl p-4 space-y-2">
              <h3 className="text-xs font-bold uppercase text-[#8D9AB3]">
                Distribution Transition Audit Log ({distributionAudit.length})
              </h3>
              <div className="space-y-1.5 max-h-48 overflow-y-auto">
                {distributionAudit.map((ev, idx) => (
                  <div
                    key={ev.id ?? `${ev.platform}-${idx}`}
                    className="bg-[#101A2B] border border-[#1E2A40] rounded px-3 py-1.5 text-[11px] font-mono text-[#8D9AB3] flex flex-wrap justify-between gap-2"
                  >
                    <span className="text-[#E8EEF8]">
                      {ev.platform}: {ev.fromStatus ?? "none"} → {ev.toStatus}
                    </span>
                    <span>
                      {ev.actorRole} · {ev.reason}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
};
