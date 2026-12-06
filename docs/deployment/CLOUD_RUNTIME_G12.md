# ST Production House — G12 Deployable Persistent Cloud Runtime

> **Honesty & Status Notice:** This document describes the deployable multi-plane container architecture, S3-compatible object storage adapter, independent scheduler/worker/watchdog entrypoints, backup/restore procedures, and free-first hosting evaluation implemented in the repository (`Dockerfile`, `docker-compose.yml`, `src/runtime/*`, `src/storage/objectStorage.js`, `sql/053`).
> **Live cloud deployment, managed PostgreSQL 15+ provisioning, live S3 object storage binding, and 24-hour unattended kill/restart drills remain `NOT LIVE VERIFIED` / `BLOCKED (OWNER-GATE-01)` until the Owner provisions infrastructure.**

---

## 1. Separated Cloud Topology (Blueprint §8.1 & §19.7)

```
Owner Browser / Chromebook / Mobile
        │  HTTPS + Argon2id Session + TOTP MFA + CSRF
        ▼
┌─────────────────────────────────────────────────────────────┐
│  Control Plane Service (`server.js` / Dockerfile:control-plane) │
│  • Owner Console (`dist/`) + REST APIs (`/api/*`)           │
│  • Policy, Approvals, Evidence Ledger, Quotas, Audit        │
│  • STPH_ENABLE_WORKERS=0, STPH_ENABLE_SCHEDULE_TRIGGER=0    │
└───────────────────────────┬─────────────────────────────────┘
                            │
                            ▼
┌─────────────────────────────────────────────────────────────┐
│  PostgreSQL 15+ (`sql/001..053` via `npm run migrate`)      │
│  • Durable state, fenced leases, DLQ, RLS, audit, telemetry │
└──────▲───────────────────────────▲──────────────────────▲───┘
       │                           │                      │
┌──────┴────────────┐   ┌──────────┴──────────┐   ┌──────┴────────────────────┐
│ Scheduler Service │   │ Media Worker Service│   │ Watchdog & Reconciler     │
│ `schedulerEntrypoint` │ `workerEntrypoint`  │   │ `watchdogEntrypoint`      │
│ • Director cron   │   │ • ProductionWorker  │   │ • Reclaims expired jobs   │
│ • 5h Approval gate│   │ • DirectorWorker    │   │   & director_tasks leases │
│ • Daily reports   │   │ • ffmpeg + espeak-ng│   │ • Probes /api/ready & S3  │
│ • Outbox notify   │   │ • Checkpoints (M7)  │   │ • Persists heartbeats 053 │
└───────────────────┘   └──────────┬──────────┘   └──────┬────────────────────┘
                                   │                     │ HEAD bucket
                                   ▼ PUT + GET SHA-256 (M6)
                        ┌──────────────────────┐
                        │ Object Storage (S3)  │
                        │ R2 / B2 / MinIO      │
                        └──────────────────────┘
```

### Why Planes Are Separated
1. **Owner device independence (§19.7):** Control plane, scheduler, workers, and watchdog run persistently in cloud containers — never tied to the Owner's Chromebook or browser session.
2. **Compute & binary isolation:** `control-plane`, `scheduler`, and `watchdog` stay small Node 22 containers without media codecs. Only `media-worker` installs `ffmpeg` (includes `ffprobe`) and `espeak-ng` and mounts writable scratch disk (`/var/lib/stph/media`) plus S3 upload/verification.
3. **Failure & restart safety:** Killing a worker mid-render never corrupts jobs or drops episodes; the Watchdog (`watchdogEntrypoint.js`) plus worker boot recovery automatically reclaim expired leases on PostgreSQL clock time (`now()`/`clock_timestamp()`).

---

## 2. Startup Ordering & Health Verification

1. **PostgreSQL 15+** starts and passes `pg_isready` (`postgres` service in `docker-compose.yml`).
2. **One-shot Migrations (`migrate`):** executes `npm run migrate` (applies `sql/001`..`sql/053`, transactional checksum validation). Must exit `0` before API/scheduler/worker start.
3. **Control Plane (`control-plane`):** starts `node server.js` with `STPH_STRICT_POSTGRES=1`; readiness verified via `GET /api/ready` (`200 {"status":"ready"}`, `SELECT 1`) and `GET /api/health`.
4. **Watchdog (`watchdog`), Scheduler (`scheduler`), and Workers (`worker`):** start only after DB migration succeeds (`service_completed_successfully`) and control plane is healthy (`control-plane`).
5. **Graceful shutdown:** Workers drain in-flight stages or release leases on `SIGTERM`/`SIGINT` (`DirectorWorkerRuntime.stop`, `ProductionWorkerLoop.stop`); scheduler and watchdog stop timers and close PostgreSQL pools cleanly.

Validate any plane's environment contract offline before launch:
```bash
npm run env:check -- control-plane
npm run env:check -- scheduler
npm run env:check -- worker
npm run env:check -- watchdog
```

---

## 3. Free-First Hosting Evaluation Matrix (Blueprint §8.3 & §19.6.1)

Every service candidate below records **actual constraints** relevant to ST's architecture. **Unknown live costs remain `"unknown"` until measured under M11.**

| Component / Tier | Compute & Sleep Behavior | Storage / Bandwidth Limits | Compatibility with ST 7-Plane Architecture | Ceiling / Expiry Risk |
|---|---|---|---|---|
| **Serverless HTTP hosts (e.g., Vercel / Cloud Run scale-to-zero)** | Request-bound; **sleeps / scales to zero** when idle; max request timeout kills 30–50m encodes | Ephemeral `/tmp` only; **no continuous cron/worker processes** unless separate worker VMs exist | Suitable **only** for `control-plane` HTTP API if external PG15 + external workers run elsewhere | **Unsuitable alone** for Planes 3, 5, 7 (workers/scheduler killed on scale-to-zero) |
| **Always-on Free Micro VPS (e.g., Oracle Cloud Always Free Ampere A1 / E2.1.Micro)** | Always-on (does not sleep); ARM A1 up to 4 OCPU / 24 GB RAM in free tier where capacity is available; E2.1.Micro has only 1 GB RAM | 200 GB block storage total; generous 10 TB/month outbound egress | **Strongest single-host Docker Compose fit** (`control-plane` + `scheduler` + `worker` + `watchdog`), **provided** ARM A1 capacity is granted & verified | Regional Always-Free A1 capacity shortages; E2.1.Micro (1 GB RAM) is **under-sized** for 30–50m libx264 FFmpeg encodes |
| **Managed PostgreSQL Free Tiers (e.g., Neon / Supabase / Render Free PG)** | Neon scales compute to zero after inactivity (cold-start latency); Render Free PG expires after **30–90 days** (`§19.6.2` violation risk!) | 0.5 GB DB storage (Neon/Supabase free), limited connections & transfer | Good for control-plane & PG15 schema validation **only if no expiry cliff** (prefer self-hosted PG15 on persistent disk or non-expiring tier) | **Time-limited trial databases are rejected** as a sole production dependency (§19.6.2); Neon idle wake-up affects worker polling |
| **Object Storage Free Tiers (Cloudflare R2 / Backblaze B2 S3)** | Always-on managed HTTP S3 endpoints | **R2:** 10 GB/mo storage, 0 egress fees (requires payment method on file). **B2:** 10 GB storage, daily free egress = 3× avg storage | Directly wired via `src/storage/objectStorage.js` (`STPH_OBJECT_STORAGE_*`), SHA-256 M6 round-trip verified | Storage & egress bandwidth tracked in `production_cost_telemetry.bandwidth_bytes` (`sql/053`); wait/stop when cap approached |
| **Container PaaS Free Hobby Tiers (e.g., Render Web Service Free)** | **Sleeps after 15 min inactivity**; background workers not included in free tier; no persistent disk | Outbound bandwidth caps; ephemeral container filesystem | Cannot host 24/7 `scheduler`/`watchdog`/`worker` without paid worker plan | Violates C1/C3/C4 (`OWNER` offline independence) |

### Honest Compute Gap for Real 30–50 Minute Animation (§19.7 Resource Envelope)
- **Control Plane + Scheduler + Watchdog minimum envelope (unmeasured live, architectural estimate target):** lightweight Node + PG15 workloads; actual cloud RAM/CPU figures will be populated from live telemetry (`cloud_watchdog_heartbeats` + OS metrics) once `OWNER-GATE-01` deploys.
- **Media Worker envelope:** 30–50 minute `libx264` 1080p encoding + future AI video/image generation cannot run reliably inside 512 MB–1 GB RAM micro containers without swap/OOM or multi-hour wall-clock stalls; `media-worker` must run on measured >= 2 vCPU / >= 4 GB RAM (or verified ARM A1) and record real `renderWallClockMs`, `vcpuMinutes`, `gpuMinutes`, `storageBytesWritten`, `bandwidthBytes`, and `costPerCompletedMinuteMinor` via `/api/telemetry`.

---

## 4. Backup, Restore & Secret Custody Procedures

1. **Automated Logical Backup & Clean-Schema Restore Verification (`npm run drill:backup-restore`):**
   - Runs `scripts/backup_restore_drill.mjs` / `src/recovery/backupRestoreDrill.js`: snapshots schema + data, restores into an isolated fresh schema via `sql/001..053`, runs post-restore migration check (`0` pending), and verifies table/row counts & zero residue.
   - Cloud operators schedule nightly `pg_dump --format=custom` to encrypted object storage (`owners/...` isolated prefix, never public bucket) and run weekly restore drills into a temporary schema.
2. **External Secret Custody (Rules 4, 5, 17):**
   - Production uses `STPH_SECRET_MANAGER_ADAPTER=vault-http` with HashiCorp Vault (`STPH_SECRET_MANAGER_VAULT_ADDRESS`, `_MOUNT`, `_TOKEN_FILE`), storing only `vault://...` locators in PostgreSQL.
   - `NODE_ENV=production` fails closed on `STPH_DEMO_STORAGE=1`, and warns loudly on non-durable `builtin-env` secret custody.
3. **Monitoring & Recovery Loop (Plane 7):**
   - `watchdogEntrypoint.js` sweeps expired `jobs` leases and `director_tasks` leases automatically on DB clock (`clock_timestamp()` / `now()`), probes `/api/ready` and S3 `headBucket()`, counts stalled & dead-letter jobs, and inserts durable rows into `cloud_watchdog_heartbeats`.
