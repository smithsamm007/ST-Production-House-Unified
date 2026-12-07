import React, { useMemo, useState } from "react";
import type {
  ProviderView,
  SharedQuotaPoolDto,
  SharedQuotaReservationDto,
} from "../types/ownerApi";
import type { DataSourceStatus } from "../types/dataState";
import { MetricCard, StatusBadge, StatusTone } from "../components/StatusBadge";
import { DataSourceNotice, ScreenHeader } from "../components/DataSourceBadge";

interface ProvidersQuotasScreenProps {
  providers: ProviderView[];
  status: DataSourceStatus;
  sharedPools: SharedQuotaPoolDto[];
  sharedReservations: SharedQuotaReservationDto[];
  sharedQuotasStatus: DataSourceStatus;
  selectedAgentId: string;
  onRefresh: () => void;
  onSavePool: (payload: Record<string, unknown>) => Promise<void>;
  onReserveQuota: (payload: Record<string, unknown>) => Promise<void>;
  onCommitReservation: (reservationId: string) => Promise<void>;
  onReleaseReservation: (reservationId: string) => Promise<void>;
  busy: boolean;
}

const QUOTA_PLATFORMS = [
  "instagram",
  "facebook",
  "bilibili",
  "youtube",
  "youtube_shorts",
  "snapchat",
];

function toneForReservation(status: string): StatusTone {
  if (status === "committed") return "ok";
  if (status === "released") return "info";
  return "warn";
}

/**
 * Provider catalog metadata from GET /api/providers/catalog alongside
 * G4 Shared Platform Quota Pools & Fair-Share Reservations (/api/quotas/shared-pool).
 *
 * Unmeasured provider health/latency metrics are never invented or displayed.
 */
export const ProvidersQuotasScreen: React.FC<ProvidersQuotasScreenProps> = ({
  providers,
  status,
  sharedPools,
  sharedReservations,
  sharedQuotasStatus,
  selectedAgentId,
  onRefresh,
  onSavePool,
  onReserveQuota,
  onCommitReservation,
  onReleaseReservation,
  busy,
}) => {
  const connected = status.state === "live" || status.state === "stale";
  const quotaConnected =
    sharedQuotasStatus.state === "live" || sharedQuotasStatus.state === "stale";

  const [poolPlatform, setPoolPlatform] = useState("youtube");
  const [poolKey, setPoolKey] = useState("youtube-main-pool");
  const [dailyLimitUnits, setDailyLimitUnits] = useState(10000);
  const [reservedHeadroomUnits, setReservedHeadroomUnits] = useState(1000);
  const [perDirectorFairShareUnits, setPerDirectorFairShareUnits] = useState(3200);

  const [resPlatform, setResPlatform] = useState("youtube");
  const [resPoolKey, setResPoolKey] = useState("youtube-main-pool");
  const [resUnits, setResUnits] = useState(1600);
  const [resOpKey, setResOpKey] = useState("video.insert");

  const byCategory = useMemo(() => {
    const groups = new Map<string, ProviderView[]>();
    for (const provider of providers) {
      const key = provider.category || "uncategorised";
      const bucket = groups.get(key) ?? [];
      bucket.push(provider);
      groups.set(key, bucket);
    }
    return Array.from(groups.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [providers]);

  return (
    <div className="space-y-6">
      <ScreenHeader
        title="Providers &amp; Shared Platform Quotas (G4)"
        subtitle="Shared project quota pools prevent any single Director from starving others, alongside governed provider catalog metadata."
        status={status}
        onRefresh={onRefresh}
      />

      {/* G4 Shared Platform Quota Pools */}
      {!quotaConnected ? (
        <DataSourceNotice
          status={sharedQuotasStatus}
          title="shared quota pools"
          onRetry={onRefresh}
        />
      ) : (
        <section className="bg-[#0D1420] border border-[#1E2A40] rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold font-display text-[#E8EEF8]">
                Shared Platform Quota Pools &amp; Fair-Share Isolation (G4)
              </h2>
              <p className="text-xs text-[#8D9AB3]">
                Enforces daily allocatable ceilings and per-Director fair-share caps atomically.
                Exceeding either ceiling returns WAITING_FOR_QUOTA (429).
              </p>
            </div>
            <StatusBadge label={`${sharedPools.length} POOL(S)`} tone="info" />
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void onSavePool({
                  platform: poolPlatform,
                  poolKey: poolKey.trim(),
                  dailyLimitUnits: Number(dailyLimitUnits),
                  reservedHeadroomUnits: Number(reservedHeadroomUnits),
                  perDirectorFairShareUnits: Number(perDirectorFairShareUnits),
                });
              }}
              className="bg-[#101A2B] border border-[#1E2A40] rounded-lg p-3.5 space-y-2.5"
            >
              <div className="text-xs font-semibold text-[#22D3EE]">
                Configure Shared Quota Pool
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <select
                  value={poolPlatform}
                  onChange={(e) => setPoolPlatform(e.target.value)}
                  className="px-2.5 py-1.5 rounded bg-[#070B12] border border-[#1E2A40] text-xs text-[#E8EEF8]"
                >
                  {QUOTA_PLATFORMS.map((p) => (
                    <option key={p} value={p}>{p}</option>
                  ))}
                </select>
                <input
                  type="text"
                  required
                  value={poolKey}
                  onChange={(e) => setPoolKey(e.target.value)}
                  placeholder="Pool key"
                  className="px-2.5 py-1.5 rounded bg-[#070B12] border border-[#1E2A40] text-xs font-mono text-[#E8EEF8]"
                />
                <input
                  type="number"
                  min={1}
                  value={dailyLimitUnits}
                  onChange={(e) => setDailyLimitUnits(Number(e.target.value))}
                  placeholder="Daily limit units"
                  className="px-2.5 py-1.5 rounded bg-[#070B12] border border-[#1E2A40] text-xs tabular-nums text-[#E8EEF8]"
                />
                <input
                  type="number"
                  min={0}
                  value={reservedHeadroomUnits}
                  onChange={(e) => setReservedHeadroomUnits(Number(e.target.value))}
                  placeholder="Headroom units"
                  className="px-2.5 py-1.5 rounded bg-[#070B12] border border-[#1E2A40] text-xs tabular-nums text-[#E8EEF8]"
                />
                <input
                  type="number"
                  min={1}
                  value={perDirectorFairShareUnits}
                  onChange={(e) => setPerDirectorFairShareUnits(Number(e.target.value))}
                  placeholder="Per-Director fair share"
                  className="sm:col-span-2 px-2.5 py-1.5 rounded bg-[#070B12] border border-[#1E2A40] text-xs tabular-nums text-[#E8EEF8]"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="px-3.5 py-1.5 rounded bg-[#4F8CFF]/20 border border-[#4F8CFF]/50 text-xs font-semibold text-[#22D3EE] cursor-pointer disabled:opacity-50"
              >
                Save Quota Pool
              </button>
            </form>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void onReserveQuota({
                  platform: resPlatform,
                  poolKey: resPoolKey.trim(),
                  directorId: selectedAgentId,
                  operationKey: resOpKey.trim(),
                  units: Number(resUnits),
                  idempotencyKey: `qres-${selectedAgentId}-${Date.now()}`,
                });
              }}
              className="bg-[#101A2B] border border-[#1E2A40] rounded-lg p-3.5 space-y-2.5"
            >
              <div className="text-xs font-semibold text-[#34D399]">
                Reserve Quota Units ({selectedAgentId})
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <select
                  value={resPlatform}
                  onChange={(e) => setResPlatform(e.target.value)}
                  className="px-2.5 py-1.5 rounded bg-[#070B12] border border-[#1E2A40] text-xs text-[#E8EEF8]"
                >
                  {QUOTA_PLATFORMS.map((p) => (
                    <option key={p} value={p}>{p}</option>
                  ))}
                </select>
                <input
                  type="text"
                  required
                  value={resPoolKey}
                  onChange={(e) => setResPoolKey(e.target.value)}
                  placeholder="Target pool key"
                  className="px-2.5 py-1.5 rounded bg-[#070B12] border border-[#1E2A40] text-xs font-mono text-[#E8EEF8]"
                />
                <input
                  type="text"
                  required
                  value={resOpKey}
                  onChange={(e) => setResOpKey(e.target.value)}
                  placeholder="Operation key (e.g. video.insert)"
                  className="px-2.5 py-1.5 rounded bg-[#070B12] border border-[#1E2A40] text-xs font-mono text-[#E8EEF8]"
                />
                <input
                  type="number"
                  min={1}
                  value={resUnits}
                  onChange={(e) => setResUnits(Number(e.target.value))}
                  placeholder="Units"
                  className="px-2.5 py-1.5 rounded bg-[#070B12] border border-[#1E2A40] text-xs tabular-nums text-[#E8EEF8]"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="px-3.5 py-1.5 rounded bg-[#34D399]/15 border border-[#34D399]/50 text-xs font-semibold text-[#34D399] cursor-pointer disabled:opacity-50"
              >
                Reserve Atomic Quota
              </button>
            </form>
          </div>

          {sharedPools.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {sharedPools.map((pool) => (
                <div
                  key={pool.id ?? `${pool.platform}-${pool.poolKey}`}
                  className="bg-[#101A2B] border border-[#1E2A40] rounded-lg p-3.5 space-y-1.5 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-[#E8EEF8] uppercase">
                      {pool.platform} · {pool.poolKey}
                    </span>
                    <StatusBadge label={pool.status} tone={pool.status === "active" ? "ok" : "warn"} />
                  </div>
                  <div className="grid grid-cols-2 gap-1 font-mono text-[11px] tabular-nums text-[#8D9AB3]">
                    <div>Daily limit: {pool.dailyLimitUnits}</div>
                    <div>Allocatable: {pool.allocatableUnits}</div>
                    <div>Fair share: {pool.perDirectorFairShareUnits}/dir</div>
                    <div>Remaining: {pool.remainingUnits}</div>
                    <div>Used: {pool.usedUnits}</div>
                    <div>Reserved: {pool.reservedUnits}</div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {sharedReservations.length > 0 && (
            <div className="space-y-2 max-h-64 overflow-y-auto">
              <div className="text-[11px] font-bold uppercase text-[#8D9AB3]">
                Active &amp; Recent Reservations ({sharedReservations.length})
              </div>
              {sharedReservations.map((res) => (
                <div
                  key={res.id ?? res.idempotencyKey}
                  className="bg-[#101A2B] border border-[#1E2A40] rounded px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums"
                >
                  <div className="text-[#E8EEF8]">
                    {res.directorId} · {res.platform}/{res.poolKey} · {res.operationKey} ·{" "}
                    <span className="text-[#22D3EE]">{res.units}u</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusBadge label={res.status} tone={toneForReservation(res.status)} />
                    {res.status === "reserved" && res.id && (
                      <>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void onCommitReservation(res.id as string)}
                          className="px-2 py-0.5 rounded border border-[#34D399]/50 text-[11px] text-[#34D399] cursor-pointer"
                        >
                          Commit
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void onReleaseReservation(res.id as string)}
                          className="px-2 py-0.5 rounded border border-[#FBBF24]/50 text-[11px] text-[#FBBF24] cursor-pointer"
                        >
                          Release
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Provider Catalog */}
      {!connected ? (
        <DataSourceNotice status={status} title="provider catalog" onRetry={onRefresh} />
      ) : (
        <>
          <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <MetricCard label="Providers" value={providers.length} tone="info" />
            <MetricCard label="Categories" value={byCategory.length} tone="info" />
            <MetricCard
              label="API-key auth"
              value={providers.filter((provider) => provider.authType === "api_key").length}
              tone="ok"
            />
            <MetricCard
              label="OAuth auth"
              value={providers.filter((provider) => provider.authType === "oauth").length}
              tone="ok"
            />
          </section>

          {byCategory.map(([category, items]) => (
            <section key={category} className="space-y-3">
              <h2 className="text-xs font-bold tracking-wider uppercase text-[#22D3EE]">
                {category}
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {items.map((provider) => (
                  <div
                    key={provider.providerKey}
                    className="bg-[#0D1420] border border-[#1E2A40] rounded-xl p-4 space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="text-sm font-bold text-[#E8EEF8] truncate">
                          {provider.displayName}
                        </h3>
                        <p className="text-[11px] font-mono text-[#8D9AB3] truncate">
                          {provider.providerKey}
                        </p>
                      </div>
                      <StatusBadge label={provider.authType || "unknown"} tone="info" />
                    </div>

                    {provider.capabilities.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {provider.capabilities.map((capability) => (
                          <span
                            key={capability}
                            className="px-2 py-0.5 rounded border border-[#1E2A40] bg-[#101A2B] text-[11px] text-[#E8EEF8]"
                          >
                            {capability}
                          </span>
                        ))}
                      </div>
                    )}

                    <p className="text-[11px] text-[#8D9AB3] border-t border-[#1E2A40] pt-2">
                      Provider health and response timing are reported only when measured.
                    </p>
                  </div>
                ))}
              </div>
            </section>
          ))}

          <div className="bg-[#101A2B] border border-[#2C3D5E] rounded-xl p-4 space-y-1.5">
            <h2 className="text-sm font-bold text-[#34D399]">
              Rule 17: Opaque Secrets &amp; Safe Serialization
            </h2>
            <p className="text-xs text-[#8D9AB3] leading-relaxed">
              Real API keys and tokens never reach the database or this browser. Connections store only
              secret-manager locators, and the API serializes an explicit allowlist.
            </p>
          </div>
        </>
      )}
    </div>
  );
};
