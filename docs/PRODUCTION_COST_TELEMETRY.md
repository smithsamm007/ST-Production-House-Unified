# Production Render, Compute, Storage, Quota & Cost-per-Minute Telemetry (Gap G10 / Blueprint §19.3 & §19.8 M11)

## Purpose
Enforces Blueprint §19.3 ("Measurement duty") and §19.8 M11: every completed production records its measured render wall-clock duration, CPU/GPU compute consumption, storage bytes written/retained and object counts, provider quota units consumed per provider, and **actual recorded cost per completed minute**.

## Normative Honesty Laws
1. **Unmeasured = `"unknown"` (never `0`, never an estimate):** Any metric not directly measured stays `null` with `*Status: "unknown"`. Zero direct provider spend on a confirmed free tier must explicitly declare `costBasis: "free_tier_zero_direct"` (`recordedCostMinor = 0`).
2. **Cost per Completed Minute:** Computed exclusively as `recordedCostMinor / (completedVideoSeconds / 60)` when `costBasis` is `"actual_recorded_cost"` or `"free_tier_zero_direct"` and `completedVideoSeconds > 0`. Otherwise `costPerCompletedMinuteMinor` stays `null` (`costPerCompletedMinuteStatus: "unknown"`).
3. **Append-Only & Director-Isolated:** Backed by `sql/051_production_cost_telemetry.sql` (`BEFORE UPDATE OR DELETE` trigger prevents mutation, `UNIQUE (owner_id, idempotency_key)` guarantees idempotency, and PostgreSQL RLS restricts `st_dir_%` roles to their own `director_id`).
4. **Rules 15 & 17:** Free-text fields reject secrets, opaque locators, and internal Director agent names. HTTP serialization passes only the strict `SAFE_TELEMETRY_FIELDS` allowlist.

## API Routes (`/api/telemetry`, Owner-Authenticated + CSRF)
- `GET /api/telemetry?directorId=...&productionRunId=...&limit=...` — Lists append-only measured telemetry snapshots.
- `POST /api/telemetry` — Records an idempotent M11 snapshot with audit logging (`PRODUCTION_TELEMETRY_RECORDED`).
- `GET /api/telemetry/summary?directorId=...` — Computes Director-scoped resource envelope averages (average storage bytes & wall-clock seconds per completed minute) and per-currency cost-per-minute totals while counting runs with unknown metrics separately.
