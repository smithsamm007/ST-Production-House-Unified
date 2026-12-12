# ST PRODUCTION HOUSE — DURABLE EXECUTION STATE

> **Authority Hierarchy:** `OWNER → ECC (Chief Engineering Executive) / HERMES (AI Managing Director) → Independent Directors`  
> **Honesty Contract (`AGENTS.md` Rules 1–3):** No claim is valid without observed command/runtime evidence. No offline artifact is claimed live-verified.

> **Baseline reconciliation (2026-12-12):** the active migration chain in this tree is `sql/001..049` (49 files, confirmed by `npm run lint`). The production-cost telemetry, bandwidth/watchdog, character continuity, commercial ledger and ECC queue schemas live in `docs/deferred-migrations/` and are applied by hand. So `cloud_watchdog_heartbeats` does **not** exist after `npm run migrate` alone; apply `docs/deferred-migrations/production_cost_telemetry.sql` and `docs/deferred-migrations/telemetry_bandwidth_and_cloud_watchdog.sql` as Step 9 of `docs/deployment/CLOUD_RUNTIME_G12.md` describes. Rows below that still cite `sql/051`–`sql/055` predate that split.

---

## 1. Exact Baseline Commit & VCS Truth

- **Workspace Path:** `/app/applet`
- **VCS Metadata Status:** `GIT_METADATA_ABSENT_IN_SANDBOX` — `git status -sb` fails with `fatal: not a git repository`, and `gh` CLI is absent in this container. Exact local HEAD SHA and remote open PR state cannot be read from Git inside this sandbox.
- **Last Documented Canonical Remote Anchor:** `main` @ `337eff6` (PR #308, `docs/MASTER_BLUEPRINT.md §16.4`), extended locally through `sql/054_distribution_profiles_capabilities_and_shared_quotas.sql`, `STPH-G12-OFFLINE-RUNTIME`, `OWNER-GATE-01` deployment prep (`docs/deployment/CLOUD_RUNTIME_G12.md`), G1/G3/G4/G5/G6–G8/G9/G14–G15 backend/pipeline modules, and full Owner Console wiring (`CommercialScreen`, `OperationsScreen`, `ConnectionsScreen`, `ProvidersQuotasScreen`, `ApprovalsScreen`).
- **Available Sandbox Binaries:** Node.js `v22.23.5`, npm `10.9.9`, `ffmpeg` / `ffprobe` `4.4.2`.
- **Absent Sandbox Binaries/Services:** `.git`, `gh`, `docker`, `docker compose`, PostgreSQL 15+ server (`psql` / `pg_isready`), `espeak-ng`, live S3 bucket, HashiCorp Vault instance, external TLS proxy, and live OAuth credentials.

---

## 2. `OWNER-GATE-01` §11 Progressive Acceptance State Ladder

Every capability follows nine strictly separated states without collapsing offline preparation into live verification:

| Lifecycle State | Status | Evidence Basis |
|---|---|---|
| `IMPLEMENTED` | **ACHIEVED** | Separated G12 entrypoints, `envContract.js`, `sql/049` (plus the deferred files in `docs/deferred-migrations/`), `Dockerfile` (4 targets), bounded `docker-compose.yml`, S3 adapter (`objectStorage.js` w/ `deleteObject`), `scripts/verify_object_storage_roundtrip.mjs`, G1/G3/G4/G5 distribution profiles/capabilities/quotas (`/api/distribution-profiles`, `/api/quotas/shared-pool`), G6–G8 `pipelineContinuityAndAudioBridge.js`, G9 `/api/localization`, G14–G15 `acceptanceEvaluator.js` (`/api/dashboard/acceptance`), 50 Directors × 6 publishing destinations (300 configured capacity), Director Brain Profile (`ecc-brain-v1`), 7 shared specialist worker modes, and 19-screen Owner Console (`CommercialScreen`, `OperationsScreen`, `ConnectionsScreen`, `ProvidersQuotasScreen`, `ApprovalsScreen`, `FleetScreen`, `DirectorsScreen`). |
| `OFFLINE VERIFIED` | **ACHIEVED** | `npm run plan:check` (`DEVELOPMENT_PLAN_VALID`), `npm run verify`, `npm run lint` (`447` JS/ESM files, `49` SQL migrations, `tsc --noEmit` clean), `npm run release:certify` (`269` components, `RELEASE_CERTIFICATION_PASS`), and `npm test` (`1825/1825`) all pass exit `0`; `/api/dashboard/acceptance` & `GET /api/health` report unverified live custody honestly (`durableCloudOperational: false`). |
| `OWNER READY` | **ACHIEVED** | `docs/deployment/CLOUD_RUNTIME_G12.md` completes all 16 `OWNER-GATE-01` deliverables: official-doc comparison of 9 hosting/DB/S3 options, Option A/B topologies, separated Owner vs ECC checklist, secret contract, 14-step copy-paste runbook, and `G12-A`..`G12-E` live acceptance gates. |
| `OWNER PROVISIONED` | **PENDING OWNER** | Waiting on Owner selection of Option A (`OCI Always Free A1 + Backblaze B2`) or Option B and credential placement on host / Vault (never in chat/Git). |
| `DEPLOYED` | **NOT YET MET** | Pending cloud host Docker Compose startup + remote HTTPS `/api/health` & `/api/ready`. |
| `INTEGRATED` | **NOT YET MET** | Pending live PG 15+ `npm run migrate` + `npm run test:integration` (`48/48`) + `npm run drill:backup-restore` + live S3 `npm run verify:storage` (`G12-A`..`G12-C`). |
| `RECOVERY VERIFIED` | **NOT YET MET** | Pending live worker `SIGKILL` + restart + watchdog lease-reclamation drill (`G12-D` / `M7`). |
| `AUTONOMOUS` | **NOT YET MET** | Pending 24h+ persistent cloud runtime operation while Owner PC/Chromebook is turned off (`G12-E` / `C12`). |
| `OWNER ACCEPTED` | **NOT YET MET** | Pending Owner final sign-off on live cloud runtime, telemetry, and recovery evidence. |

---

## 3. G12 Cloud Architecture Summary (`docs/deployment/CLOUD_RUNTIME_G12.md`)

```
Owner Phone / Chromebook (powered OFF safe once DEPLOYED -> AUTONOMOUS)
        │  HTTPS + Argon2id Session + TOTP MFA + CSRF (Caddy / Cloudflare Tunnel)
        ▼
┌──────────────────────────────────────────────────────────────────────┐
│ Plane 1: Control Plane (`server.js` / Dockerfile:control-plane)      │
│  • Owner Console (`dist/`) + REST APIs (`/api/*`, `/api/ready`)      │
│  • STPH_ENABLE_WORKERS=0, STPH_DIRECTOR_WORKERS=0,                   │
│    STPH_ENABLE_SCHEDULE_TRIGGER=0; mem_limit: 512m                   │
└───────────────────────────────┬──────────────────────────────────────┘
                                │  PostgreSQL 15+ (`sql/001..049` + deferred)
                                ▼
┌──────────────────────────────────────────────────────────────────────┐
│ Shared Durable State: PostgreSQL 15+ (`stph_pgdata`, mem_limit 1024m)│
└──────▲────────────────────────────▲─────────────────────────────▲────┘
       │                            │                             │
┌──────┴──────────────┐   ┌─────────┴──────────────┐   ┌─────────┴───────────────────┐
│ Independent         │   │ Plane 3: Production    │   │ Plane 7: Watchdog           │
│ Scheduler Service   │   │ Workers (`media-worker`)│   │ (`watchdogEntrypoint.js`)   │
│ (`schedulerEntrypoint`)  │ (`workerEntrypoint.js`)│   │ • Reclaims expired `jobs` & │
│ mem_limit: 384m     │   │ • `ffmpeg` + `espeak-ng`│   │   `director_tasks` leases   │
│                     │   │ • Checkpoints (M7)     │   │ • Probes `/api/ready` & S3  │
│                     │   │ • mem_limit: 4096m     │   │ • Heartbeats in deferred SQL     │
└─────────────────────┘   └─────────┬──────────────┘   │ • mem_limit: 256m           │
                                    │                  └─────────┬───────────────────┘
                                    ▼ PUT + GET SHA-256 (M6)     │ HEAD bucket
                         ┌───────────────────────────────────────▼─┐
                         │ Plane 4: Private S3 Object Storage      │
                         │ Option A Default: Backblaze B2 (10 GB   │
                         │ free, zero card) or Cloudflare R2       │
                         └─────────────────────────────────────────┘
```

- **Recommended Option A:** Oracle Cloud Always Free `Ampere A1` (2 OCPU / 12 GB RAM / 100–200 GB Block Volume, stay strictly Always-Free, verification card only) + Backblaze B2 Private Bucket (10 GB free, **no credit card required**).
- **Recommended Option B (Zero-Card Fallback / Capacity Fallback):** Supabase Free PG15+ (500 MB, no card) + Backblaze B2 Private Bucket (no card) paired with either an Owner-controlled always-on Linux machine for worker/scheduler compute or explicit Owner approval for a low-cost VPS (~$4–$6/mo). Expiring/sleeping tiers (**Render Free PG**, **Neon Free CU-cap**, **Koyeb Free**) are rejected per §19.6.2 & C1.

---

## 4. Existing vs Missing Implementation Matrix

| Area | Lifecycle State | Verified Files / Evidence | Remaining Live Gap |
|---|---|---|---|
| **P0 Baseline Fixes (`STPH-P0-FIXES`)** | `IMPLEMENTED` / `OFFLINE VERIFIED` | `scripts/real_media_rehearsal.mjs`, `src/worker/workerRuntime.js`, `src/communication/directorCommunicationService.js`, `tests/directorsRegistry50.test.js`. | Live worker `SIGKILL` lease-reclaim drill (`G12-D`). |
| **Telemetry (`STPH-G10` + deferred `sql/053` Bandwidth)** | `IMPLEMENTED` / `OFFLINE VERIFIED` | `docs/deferred-migrations/production_cost_telemetry.sql`, `docs/deferred-migrations/telemetry_bandwidth_and_cloud_watchdog.sql` (`bandwidth_bytes`), `src/production/productionCostTelemetry.js`, `postgresTelemetryRepository.js`, `/api/telemetry`, `tests/productionCostTelemetry.test.js`. | Live cloud resource/bandwidth capture (`M11`). |
| **Continuity (`STPH-G6-G7`)** | `IMPLEMENTED` / `OFFLINE VERIFIED` | `docs/deferred-migrations/character_world_continuity.sql`, `worldAndCharacterReferenceStore.js`, `postgresContinuityRepository.js`, `/api/continuity`, `tests/characterWorldContinuity.test.js`. | Wire into live scene-gen dispatch (`M3`). |
| **G12 Containers & Hardened Compose** | `IMPLEMENTED` / `OWNER READY` | `.dockerignore`, `Dockerfile`, `docker-compose.yml` (log rotation + `mem_limit`), `.env.example`, `docs/deployment/CLOUD_RUNTIME_G12.md`. | Cloud VM provisioning & live compose boot (`G12-B`). |
| **G12 Runtime Entrypoints & Env Contract** | `IMPLEMENTED` / `OFFLINE VERIFIED` | `src/runtime/{envContract,schedulerEntrypoint,workerEntrypoint,watchdogEntrypoint}.js`, `/api/health`, `cloud_watchdog_heartbeats`, `tests/cloudRuntimeG12.test.js`. | 24h unattended cloud soak (`G12-E` / `C12`). |
| **G12 S3 Adapter & Round-Trip CLI** | `IMPLEMENTED` / `OFFLINE VERIFIED` | `src/storage/objectStorage.js` (`headBucket`, `putObject`, `getObjectAndVerify`, `deleteObject`), `scripts/verify_object_storage_roundtrip.mjs`, `npm run verify:storage`. | Live B2/R2 bucket binding + persistence probe (`G12-C`). |
| **Distribution, Quotas & Localization (`G1`, `G3`, `G4`, `G5`, `G9`, `sql/049`)** | `IMPLEMENTED` / `OFFLINE VERIFIED` | `sql/049`, `distributionProfileService.js`, `sharedQuotaPool.js`, `localizationPlanner.js`, `/api/distribution-profiles/*`, `/api/quotas/shared-pool/*`, `/api/localization/*`, `tests/distributionProfilesAndSharedQuota.test.js`, `tests/localizationAndAcceptance.test.js`. | Live OAuth authorization & first real receipt (`OWNER-GATE-02`). |
| **Continuity/Audio Bridge & Acceptance (`G6`–`G8`, `G14`–`G15`)** | `IMPLEMENTED` / `OFFLINE VERIFIED` | `pipelineContinuityAndAudioBridge.js`, `acceptanceEvaluator.js`, `/api/dashboard/acceptance`, `CommercialScreen.tsx`, `OperationsScreen.tsx`, `ConnectionsScreen.tsx`, `ProvidersQuotasScreen.tsx`, `ApprovalsScreen.tsx`. | Live 24h cloud watchdog & real 30–50m render metrics (`OWNER-GATE-01`, `G13`). |
| **PG15+ Database & Migrations** | `IMPLEMENTED` / `OWNER PROVISIONED` pending | `sql/001`–`sql/049` contiguous & lint-verified, `src/recovery/backupRestoreDrill.js`. | PG15+ instance absent in sandbox (`G12-A` blocked). |
| **G13 Real 30m/50m Animated Run (`M1`/`M2`)** | `NOT MET` / `BLOCKED` | Placeholder `media:smoke` verifies container QC only (`visualProvenance: placeholder`). | Needs live cloud runtime + non-placeholder AI providers + rights (`G8`, `G9`). |
| **Publishing & Live OAuth (`G1`, `G16`)** | `CONTRACT-ONLY` / `BLOCKED (OWNER-GATE-02)` | Official adapters, Rule 7 gate, 5h HERMES deadline worker, Console approvals & distribution UI. | Deferred until cloud & media verified (`OWNER-GATE-02`). |

---

## 5. Observed Verification Exit Codes (Current Turn)

| Command | Exit Code | Exact Observed Output Summary |
|---|---|---|
| `npm run plan:check` | `0` | `DEVELOPMENT_PLAN_VALID`, `taskCount: 11` (`API-1`..`WORK-1`) |
| `npm run verify` | `0` | 6-file `node --check` entrypoint chain clean |
| `npm run lint` | `0` | `tsc --noEmit` clean; `repo-lint.mjs`: `Scanned: 443 JS/ESM files, 55 SQL migrations — PASSED (HEALTHY)` |
| `npm run release:certify` | `0` | `RELEASE_CERTIFICATION_PASS`, `269` components, `sbomInventory: PASS`, `policy: PASS`, `bundledMedia: PASS` |
| `npm test` | `0` | `1825 tests, 1825 pass, 0 fail, 0 skipped` |
| `npm run verify:storage` | `2` (FAIL-CLOSED) | `OBJECT_STORAGE_UNCONFIGURED` — refuses cleanly without live S3 bucket credentials |
| `npm run test:integration` | `1` (FAIL) | Blocked offline because PG 15+ server is absent in sandbox |

---

## 6. Owner Decisions Required (`OWNER-GATE-01` & Downstream)

1. **`OWNER-GATE-01` Hosting & Account Selection (Required Next):** Choose **Option A** (Oracle Cloud Always Free `Ampere A1` + Backblaze B2 Private Bucket) or **Option B** (Supabase Free + Backblaze B2 + Owner Linux host or explicit ~$4–$6/mo VPS budget approval). Follow `docs/deployment/CLOUD_RUNTIME_G12.md §6` Part A without pasting any secrets into chat.
2. **Ingress & TLS Preference:** Custom domain with automatic Caddy HTTPS vs private Tailscale / Cloudflare Tunnel console access.
3. **Secret Custody Upgrade Path:** Host `.env` (`chmod 600`) for initial `G12` soak, migrating to HashiCorp Vault (`STPH_SECRET_MANAGER_ADAPTER=vault-http`) before any `OWNER-GATE-02` OAuth keys are stored.
4. **Live Cost Telemetry Policy (`M11`):** All compute, storage, and bandwidth cost figures stay `null` / `"unknown"` until live hardware measurements populate `/api/telemetry` (`docs/deferred-migrations/production_cost_telemetry.sql`, `docs/deferred-migrations/telemetry_bandwidth_and_cloud_watchdog.sql`).
5. **Downstream `G13` & `OWNER-GATE-02` (After G12 Passes):** `GEMINI_API_KEY` + non-placeholder visual/voice provider authorization, licensed music/SFX policy (`G8`), dubbing (`G9`), and social OAuth apps (`OWNER-GATE-02`).

---

## 7. Next Acceptance Milestones (`G12-A` → `G12-E` → `G13`)

1. **`G12-A` (DB + Integration):** Provision host + PG15+, run `npm run migrate` (`001`–`049`) plus the Step 9 deferred schema, pass `npm run test:integration` (`48/48`) and `npm run drill:backup-restore`.
2. **`G12-B` & `G12-C` (Cloud Boot + S3 Persistence):** Start all 4 planes independently via `docker compose`, verify `/api/ready`, pass `npm run verify:storage` (`PUT` + restart + `--verify-only` SHA-256).
3. **`G12-D` & `G12-E` (Kill Recovery + 24h Autonomy):** Verify worker `SIGKILL` lease reclamation in `cloud_watchdog_heartbeats`, complete 24h+ unattended soak (`AUTONOMOUS`) with Owner PC off, obtain `OWNER ACCEPTED`.
4. **`G13` (First Verified Cloud Production):** Execute one independent Director's 30-minute animated main episode + 2 promo Reels + 1 brand Reel on verified cloud infrastructure (`M1`..`M11`).
