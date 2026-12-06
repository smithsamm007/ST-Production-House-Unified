# ST PRODUCTION HOUSE — DURABLE EXECUTION STATE

> **Authority Hierarchy:** `OWNER → ECC (Chief Engineering Executive) / HERMES (AI Managing Director) → Independent Directors`  
> **Honesty Contract (`AGENTS.md` Rules 1–3):** No claim is valid without observed command/runtime evidence. No offline artifact is claimed live-verified.

---

## 1. Exact Baseline Commit & VCS Truth

- **Workspace Path:** `/app/applet`
- **VCS Metadata Status:** `GIT_METADATA_ABSENT_IN_SANDBOX` — `git status -sb` fails with `fatal: not a git repository`, and `gh` CLI is absent in this container. Exact local HEAD SHA and remote open PR state cannot be read from Git inside this sandbox.
- **Last Documented Canonical Remote Anchor:** `main` @ `337eff6` (PR #308, `docs/MASTER_BLUEPRINT.md §16.4`), extended locally by uncommitted/untracked repository work through `sql/053_telemetry_bandwidth_and_cloud_watchdog.sql`.
- **Available Sandbox Binaries:** Node.js `v22.23.5`, npm `10.9.9`, `ffmpeg` / `ffprobe` `4.4.2`.
- **Absent Sandbox Binaries/Services:** `.git`, `gh`, `docker`, `docker-compose`, PostgreSQL 15+ server (`psql` / `pg_isready`), `espeak-ng`, live S3 bucket, HashiCorp Vault instance, and live OAuth credentials.

---

## 2. G12 Cloud Architecture & Dependency Diagram

```
Owner Browser / Phone / Chromebook
        │  HTTPS + Argon2id Session + TOTP MFA + CSRF
        ▼
┌──────────────────────────────────────────────────────────────────────┐
│ Plane 1: Control Plane (`server.js` / Dockerfile target:control-plane)│
│  • Owner Console (`dist/`) + REST APIs (`/api/*`, `/api/health`,      │
│    `/api/ready`, `/api/telemetry`, `/api/continuity`, `/api/ecc`,     │
│    `/api/commercial`, `/api/fleet`, `/api/publishing-approvals`)      │
│  • STPH_ENABLE_WORKERS=0, STPH_DIRECTOR_WORKERS=0,                   │
│    STPH_ENABLE_SCHEDULE_TRIGGER=0 (offloaded to Planes 1b/3/7)       │
└───────────────────────────────┬──────────────────────────────────────┘
                                │  PostgreSQL 15+ (`sql/001..053`)
                                ▼
┌──────────────────────────────────────────────────────────────────────┐
│ Shared Durable State: PostgreSQL 15+                                 │
│  • Migrations 001..053 (Fenced leases, DLQ, RLS, Audit, Continuity,  │
│    Telemetry w/ bandwidth_bytes, cloud_watchdog_heartbeats)          │
└──────▲────────────────────────────▲─────────────────────────────▲────┘
       │                            │                             │
┌──────┴──────────────┐   ┌─────────┴──────────────┐   ┌─────────┴───────────────────┐
│ Independent         │   │ Plane 3: Production    │   │ Plane 7: Watchdog           │
│ Scheduler Service   │   │ Workers (`media-worker`)│   │ (`watchdogEntrypoint.js`)   │
│ (`schedulerEntrypoint`)  │ (`workerEntrypoint.js`)│   │ • Reclaims expired `jobs` & │
│ • Director schedules│   │ • `ProductionWorkerLoop`│   │   `director_tasks` leases   │
│ • 5h Approval gate  │   │ • `DirectorWorkerRuntime`│  │ • Probes `/api/ready` & S3  │
│ • Daily reports     │   │ • `ffmpeg` + `espeak-ng`│   │ • Detects stalled/DLQ jobs  │
│ • Outbox notify     │   │ • Checkpoints (M7)     │   │ • Persists heartbeats (053) │
└─────────────────────┘   └─────────┬──────────────┘   └─────────┬───────────────────┘
                                    │                             │
                                    ▼ PUT + GET SHA-256 (M6)      │ HEAD bucket
                         ┌────────────────────────────────────────▼┐
                         │ Plane 4: S3-Compatible Object Storage   │
                         │ (`src/storage/objectStorage.js`:        │
                         │ Cloudflare R2 / Backblaze B2 / MinIO)   │
                         └─────────────────────────────────────────┘
```

- **External Secret Custody (`STPH_SECRET_MANAGER_ADAPTER=vault-http`):** HashiCorp Vault KV v2 adapter persists `vault://` opaque locators only; PostgreSQL never holds raw secrets (Rules 4, 5, 17).
- **Planes 2, 5, 6:** Director workspaces (`sql/021`, `052`) are DB-backed; Publishing (Plane 5) and Live Analytics/Revenue (Plane 6) remain contract/storage-ready offline and fail closed without `OWNER-GATE-02` credentials.

---

## 3. Existing vs Missing Implementation Matrix

Labels: `IMPLEMENTED` | `TESTED (OFFLINE)` | `BLOCKED (OWNER)` | `NOT LIVE VERIFIED`

| Area | Status | Verified Files / Evidence | Remaining Gap / Blocker |
|---|---|---|---|
| **P0 Baseline Fixes (`STPH-P0-FIXES`)** | `IMPLEMENTED` / `TESTED (OFFLINE)` | Fixed `loudnorm` evidence string (`scripts/real_media_rehearsal.mjs`), automatic startup/periodic `recoverExpiredLeasesNow()` (`src/worker/workerRuntime.js`), `ownerId:agentId` isolation in non-PG fallback (`src/communication/directorCommunicationService.js`), dynamic SQL count in `tests/directorsRegistry50.test.js`. | Live PG15 worker kill/restart drill (`M7`) pending cloud deploy. |
| **Telemetry (`STPH-G10` + `sql/053` Bandwidth)** | `IMPLEMENTED` / `TESTED (OFFLINE)` | `sql/051`, `sql/053` (`bandwidth_bytes`), `src/production/productionCostTelemetry.js`, `postgresTelemetryRepository.js`, `/api/telemetry`, `tests/productionCostTelemetry.test.js`. Null values stay `"unknown"`. | Live 30m/50m cloud burn-in measurements (`M11`). |
| **Continuity (`STPH-G6-G7`)** | `IMPLEMENTED` / `TESTED (OFFLINE)` | `sql/052`, `worldAndCharacterReferenceStore.js`, `postgresContinuityRepository.js`, `/api/continuity`, `tests/characterWorldContinuity.test.js`. | Reference bindings not yet wired into live scene-gen dispatch (`visualExecutor.js` / `productionExecutorRunner.js`) — pending live provider run (`M3`). |
| **G12 Containers & Compose** | `IMPLEMENTED` (Static) | `.dockerignore`, `Dockerfile` (4 targets: `control-plane`, `scheduler`, `media-worker` w/ `ffmpeg`+`espeak-ng`, `watchdog`), `docker-compose.yml` (`postgres:15-alpine`, `migrate`, 4 app planes, optional `minio`), `.env.example`. | `docker`/`docker-compose` absent in sandbox; live container build & cloud deploy `BLOCKED (OWNER-GATE-01)`. |
| **G12 Runtime Entrypoints & Env Contract** | `IMPLEMENTED` / `TESTED (OFFLINE)` | `src/runtime/envContract.js`, `schedulerEntrypoint.js`, `workerEntrypoint.js`, `watchdogEntrypoint.js`, `package.json` scripts (`start:scheduler`, `start:worker`, `start:watchdog`, `env:check`), `/api/health` runtimePlane/objectStorage reporting, `sql/053` `cloud_watchdog_heartbeats`, `tests/cloudRuntimeG12.test.js`. | Multi-hour persistent cloud run (`A1`, `C12`) pending `OWNER-GATE-01`. |
| **G12 S3 Object Storage Adapter** | `IMPLEMENTED` / `TESTED (OFFLINE)` | `src/storage/objectStorage.js` (zero-dep SigV4, R3 HTTPS-only, M6 `putObject` + `getObjectAndVerify` SHA-256 tamper check, bandwidth byte accounting). | No live R2/B2/MinIO bucket bound (`OWNER-GATE-01`). |
| **PG15+ Database & Migrations** | `IMPLEMENTED` / `BLOCKED (OWNER)` | `sql/001`–`sql/053` contiguous & lint-verified (`npm run lint`), `src/recovery/backupRestoreDrill.js`. | Managed/persistent PG15+ instance absent in sandbox (`npm run test:integration` fails). |
| **G13 Real 30m/50m Animated Run (`M1`/`M2`)** | `NOT MET` / `BLOCKED (OWNER)` | Placeholder `media:smoke` passes container QC only (`visualProvenance: placeholder`). | Needs live cloud `media-worker` + PG15 + non-placeholder AI video/voice providers + music/SFX rights (`G8`) + dubbing (`G9`). |
| **Publishing & Live OAuth (`G1`, `G16`)** | `CONTRACT-ONLY` / `BLOCKED (OWNER)` | Official adapters, Rule 7 gate, 5h HERMES deadline worker. | Requires `OWNER-GATE-02` official OAuth apps & account connections. |

---

## 4. Canonical Task and PR State

- **VCS State:** Local workspace contains all `STPH-P0-FIXES`, `STPH-G10` (+ `sql/053` bandwidth), `STPH-G6-G7`, and `STPH-G12` offline runtime implementation changes; `.git` and `gh` CLI are missing in sandbox so remote branch/PR numbers cannot be queried directly from Git.
- **Roadmap Validation:** `npm run plan:check` reports `DEVELOPMENT_PLAN_VALID` (`11` tasks in `ROADMAP.md`: `API-1`, `EXEC-1`, `EXEC-2`, `HARDEN-1`, `MEDIA-1`, `MERGE-1`, `PLAN-1`, `PLAN-2`, `PUBLISH-1`, `REC-1`, `WORK-1`).
- **Completed Offline Tasks Log:** `STPH-PHASE1-TEST-FIX`, `STPH-G11`, `STPH-G2`, `STPH-P0-AUDIT`, `STPH-P0-FIXES`, `STPH-G10`, `STPH-G6-G7`, `STPH-G12-OFFLINE-RUNTIME`.
- **Open Owner-Blocked Gates:** `OWNER-GATE-01` (cloud compute + PG15+ + S3 + Vault), `OWNER-GATE-02` (social OAuth).

---

## 5. Tests & Exact Observed Exit Codes (Current Turn)

| Command | Exit Code | Exact Observed Output Summary |
|---|---|---|
| `npm run plan:check` | `0` | `DEVELOPMENT_PLAN_VALID`, `taskCount: 11` |
| `npm run verify` | `0` | 6-file `node --check` entrypoint syntax chain clean |
| `npm run lint` | `0` | `tsc --noEmit` clean; `repo-lint.mjs`: `Scanned: 423 JS/ESM files, 53 SQL migrations — PASSED (HEALTHY)` |
| `npm run release:certify` | `0` | `RELEASE_CERTIFICATION_PASS`, `269` components, `sbomInventory: PASS`, `policy: PASS`, `bundledMedia: PASS`, `bundledMediaFindings: []` |
| `npm test` | `0` | `1795 tests, 1795 pass, 0 fail, 0 skipped` (includes `tests/cloudRuntimeG12.test.js` & `tests/productionCostTelemetry.test.js` bandwidth tests) |
| `npm run media:smoke` | `0` | All stages pass (`1080x1920` `h264/aac` reels + `QC_DURATION_OUT_OF_RANGE` negative control); placeholder visuals & silent audio (`loudness: null`) |
| `npm run env:check -- control-plane` | `0` | Role env validator returns `{ ok: true, role: "control-plane", databaseConfigured: false, objectStorageConfigured: false }` |
| `npm run test:integration` | `1` (FAIL) | `48 tests: 5 pass, 34 fail, 9 skipped` — fails honestly because `POSTGRES_TEST_URL` / `DATABASE_URL` (PG15+) is unavailable |

---

## 6. PostgreSQL Integration Status

- **Live Status:** **NOT CONNECTED IN SANDBOX (`FAIL` exit 1 on `npm run test:integration`).**
- **Reason:** No local or remote PostgreSQL 15+ daemon is running inside `/app/applet`. All 34 integration failures report missing `POSTGRES_TEST_URL` / `DATABASE_URL` or connection refusal (`tests/postgresIntegration.integration.js`, `tests/applicationBoot.integration.js`, `tests/directorWorkerRuntime.integration.js`, etc.).
- **Schema Integrity:** All 53 migrations (`001`–`053`) pass sequential integrity & immutability validation in `repo-lint.mjs`. No existing migration `001`–`052` was altered (R1).

---

## 7. Cloud Deployment Readiness

- **Offline Package Status:** **DEPLOYABLE ARTIFACTS READY OFFLINE** (`Dockerfile`, `docker-compose.yml`, `.dockerignore`, `.env.example`, `src/runtime/{envContract,schedulerEntrypoint,workerEntrypoint,watchdogEntrypoint}.js`, `src/storage/objectStorage.js`, `docs/deployment/CLOUD_RUNTIME_G12.md`).
- **Live Cloud Readiness Status:** **`NOT LIVE VERIFIED` / `BLOCKED (OWNER-GATE-01)`.**
  - G12 is **NOT COMPLETE** until the multi-plane stack is actually deployed to persistent cloud infrastructure, connected to live PG15+ and S3 storage, and proven via M6 (real S3 SHA-256 round-trip), M7 (live worker kill/restart recovery without job loss/duplication), and C12 (24h unattended operation with Owner PC powered off).

---

## 8. Resource & Cost Constraints

- **Live Measurements:** Render wall-clock, vCPU-minutes, GPU-minutes, S3 storage/bandwidth egress, and USD cost-per-completed-minute in cloud infrastructure remain **`null` / `"unknown"`** until measured on live hardware via `/api/telemetry` (`sql/051` + `sql/053`).
- **Free-Tier Hosting Limits (`docs/deployment/CLOUD_RUNTIME_G12.md`):**
  - Serverless sleep-on-idle hosts cannot run Planes 1b/3/7 (`scheduler`, `media-worker`, `watchdog`).
  - Time-limited trial databases (e.g. 30–90 day expiring free PG) violate Blueprint §19.6.2 and must not be a sole dependency.
  - 1 GB RAM micro VMs are sufficient only for minimal control-plane/watchdog/scheduler trials, **not** concurrent 30–50m 1080p `libx264` + AI media generation renders (`media-worker` requires measured >= 2 vCPU / >= 4 GB RAM or ARM A1 capacity).
  - Object storage free tiers (Cloudflare R2: 10 GB/mo, 0 egress; Backblaze B2: 10 GB + 3× daily egress) require quota/bandwidth monitoring (`bandwidth_bytes`) and stop/wait enforcement before any paid overage (§8.3).

---

## 9. Owner Decisions Required

1. **`OWNER-GATE-01` & `OD-2` (Cloud Infrastructure Provisioning):** Select cloud host + persistent PostgreSQL 15+ service + S3-compatible bucket (R2 / B2 / MinIO) + HashiCorp Vault KV v2 instance (or authorize deployment on Owner VPS/cloud account).
2. **`GEMINI_API_KEY` & Free-Tier Visual/Voice Providers:** Supply active runtime credentials via Vault/host env for non-placeholder Director communication and scene generation (wiring G6-G7 continuity bindings into live scene dispatch).
3. **Licensed/Original Audio Policy (`G8`) & Dubbing (`G9`):** Approve documented-rights music/SFX source or original generation path per Rule 12.
4. **`OWNER-GATE-02` (Deferred Until Cloud + Media Verified):** Official platform OAuth apps & per-Director account connections (YouTube, Instagram, Facebook, Snapchat, Bilibili).

---

## 10. Next Acceptance Milestone

1. **Milestone 1 (Immediate upon PG15+ provisioning):** Boot `postgres` + run `npm run migrate` (`001`–`053`) + run `npm run test:integration` -> **100% pass (48/48, 0 fail)** + run `npm run drill:backup-restore` against live PG15+.
2. **Milestone 2 (G12 Live Proof):** Deploy `control-plane`, `scheduler`, `worker`, `watchdog` via `docker-compose.yml` -> pass live `/api/ready`, M6 S3 `putObject` + `getObjectAndVerify`, and M7 worker `SIGKILL`/restart recovery drill recorded in `cloud_watchdog_heartbeats`.
3. **Milestone 3 (G13 First Verified Cloud Production):** Execute one Director's real non-placeholder 30-minute animated main episode + 2 promo Reels + 1 brand Reel on persistent cloud infrastructure (`M1`, `M3`, `M4`, `M5`, `M6`, `M7`, `M11` complete evidence pack).
