# ST Production House — `OWNER-GATE-01`: Cloud Infrastructure Provisioning & Deployment Guide (G12)

> **Executive Authority:** `Owner (Shubham Tayal) → ECC (Chief Engineering Executive) → FORGE / Coding Agents` (Operational coordination: `HERMES`)  
> **Honesty Contract (`AGENTS.md` Rules 1–3):** No offline artifact or dry run may be reported as live cloud proof.  
> **Current Highest Earned Lifecycle State:** `IMPLEMENTED` + `OFFLINE VERIFIED` + `OWNER READY` (Owner selected **Option A: OCI Always Free Ampere A1 + Backblaze B2 Private Bucket**; `OWNER PROVISIONED` through `OWNER ACCEPTED` remain **NOT YET MET** until the Owner provisions the OCI VM and B2 bucket).

---

## 1. Acceptance State Ladder (`OWNER-GATE-01` §11)

ST Production House strictly separates nine progressive lifecycle states. No gate may skip an earlier state or collapse offline readiness into live proof:

| State Label | Meaning | Current Status |
|---|---|---|
| `IMPLEMENTED` | Code, active migrations (`sql/001..050`) + deferred telemetry/watchdog SQL (`docs/deferred-migrations/`), separated entrypoints, Docker/Compose topology (including `--profile vault`), S3 adapter, and G12 verifier CLI exist in the repo. | **ACHIEVED** |
| `OFFLINE VERIFIED` | Offline lint, TypeScript check, certifier, unit tests, `env:check`, and placeholder media smoke pass in the workspace. | **ACHIEVED** |
| `OWNER READY` | Cloud architectures compared against official docs, **Option A** selected, Owner vs ECC checklist & 14-step copy-paste runbook prepared. | **ACHIEVED** |
| `OWNER PROVISIONED` | Owner has created the OCI Ampere A1 host + private Backblaze B2 bucket and placed credentials securely on the host or Vault (never in Git/chat). | **PENDING OWNER** |
| `DEPLOYED` | Containers built and running on persistent cloud infrastructure; `/api/health` and `/api/ready` pass remotely over HTTPS. | **NOT YET MET** |
| `INTEGRATED` | Live PostgreSQL 15+ (`npm run migrate` 001–050 + `npm run test:integration`), backup/restore drill, and `npm run verify:storage` S3 SHA-256 round-trip pass on cloud. | **NOT YET MET** |
| `RECOVERY VERIFIED` | Live worker `SIGKILL` + restart drill passes without lost jobs, corrupted checkpoints, or duplicate logical Reels; recorded in `cloud_watchdog_heartbeats`. | **NOT YET MET** |
| `AUTONOMOUS` | Persistent `control-plane`, `scheduler`, `media-worker`, and `watchdog` operate cleanly across 24+ hours while the Owner's PC/Chromebook is turned off. | **NOT YET MET** |
| `OWNER ACCEPTED` | Owner signs off after inspecting live endpoints, evidence records, bandwidth/cost telemetry, and disaster recovery verification. | **NOT YET MET** |

---

## 2. G12 Baseline Audit (Implemented vs Live Gaps)

### What Is Present and Offline-Verified
- **Separated Process Entrypoints:**
  - Control Plane (`server.js` / `Dockerfile` target `control-plane`): Owner Console (`dist/`) + REST API (`/api/*`, `/api/health`, `/api/ready`), with `STPH_ENABLE_WORKERS=0`, `STPH_DIRECTOR_WORKERS=0`, `STPH_ENABLE_SCHEDULE_TRIGGER=0`.
  - Independent Scheduler (`src/runtime/schedulerEntrypoint.js`, `npm run start:scheduler`): Director schedules, 5-hour HERMES approval deadline gate, notification outbox, daily reports.
  - Independent Media Worker (`src/runtime/workerEntrypoint.js`, `npm run start:worker`, `Dockerfile` target `media-worker`): installs `ffmpeg` (`ffprobe` included) + `espeak-ng`, runs `ProductionWorkerLoop` + `DirectorWorkerRuntime`, writes checkpoints (M7) and uploads artifacts via S3 adapter (M6).
  - Independent Watchdog & Reconciler (`src/runtime/watchdogEntrypoint.js`, `npm run start:watchdog`): reclaims expired `jobs` & `director_tasks` leases on PostgreSQL clock time, probes `/api/ready` and S3 `headBucket()`, and inserts durable heartbeats into `cloud_watchdog_heartbeats` once the two deferred telemetry/watchdog migrations (`docs/deferred-migrations/production_cost_telemetry.sql` + `telemetry_bandwidth_and_cloud_watchdog.sql`) are promoted; before promotion, cycles continue emitting structured stdout heartbeats and reporting `WATCHDOG_HEARTBEAT_PERSIST_FAILED` honestly.
- **Environment Fail-Closed Contract (`src/runtime/envContract.js`, `npm run env:check`):**
  - Refuses `STPH_DEMO_STORAGE=1` under `NODE_ENV=production`.
  - Requires PostgreSQL configuration for `migrate`, `scheduler`, `worker`, `watchdog`, and strict `control-plane`.
  - Enforces HTTPS on S3, Vault, and remote control-plane URLs (R3), allowing explicit loopback or single-label internal Compose service DNS only when `STPH_ALLOW_INTERNAL_HTTP=1`.
- **Zero-Dependency S3 Storage Adapter (`src/storage/objectStorage.js` + `scripts/verify_object_storage_roundtrip.mjs`):**
  - AWS SigV4 signing using `node:crypto` & `fetch` (Backblaze B2, Cloudflare R2, MinIO).
  - Computes and verifies SHA-256 on upload and download (`putObject`, `getObjectAndVerify`), counts transfer bandwidth bytes, exposes `headBucket()` and `deleteObject()`, and supports restart persistence probes (`npm run verify:storage`).
- **Bandwidth Telemetry & Watchdog Schema (`docs/deferred-migrations/production_cost_telemetry.sql` + `telemetry_bandwidth_and_cloud_watchdog.sql`):**
  - Deferred unnumbered schemas ready to promote sequentially after `sql/050` (for `production_cost_telemetry.bandwidth_bytes` and `cloud_watchdog_heartbeats`) during Stage 3 / G12 DB persistence activation.
- **Container & Compose Hardening (`Dockerfile`, `.dockerignore`, `docker-compose.yml`):**
  - 4 purpose-built targets, bounded `json-file` logging (`max-size: 10m`, `max-file: 5`), configurable `mem_limit` ceilings, `127.0.0.1` default host port binding (`STPH_BIND_HOST` for the control plane and local-s3 MinIO; Vault stays loopback-only), internal healthchecks, `migrate` dependency ordering, optional `vault` profile (`hashicorp/vault:1.18`), and optional `local-s3` MinIO profile.

### Honest Live Gaps Blocking Completion
- Sandbox lacks `.git`, `gh`, `docker`, `docker compose`, PostgreSQL 15+ server, `espeak-ng`, live S3 bucket, HashiCorp Vault, and external HTTPS ingress.
- `npm run test:integration` fails (`49 tests: 6 pass, 34 fail, 9 skipped`) because no PG15+ instance is provisioned.
- Live cloud CPU/RAM burn-in, network bandwidth telemetry (`production_cost_telemetry`), M6 real S3 round-trip, M7 live worker kill/restart recovery, and 24-hour unattended uptime (`C12`) have **never executed** yet.

---

## 3. Free-First Cloud Provider Comparison (Grounded in Official Documentation)

Every free-first cloud option below was evaluated against ST's concrete runtime needs: **24/7 continuous scheduler/worker/watchdog processes, PostgreSQL 15+ without deletion cliffs, private S3 storage, and zero unintended charges**.

### Summary Comparison Matrix

| Provider & Tier | Credit Card Required? | Sleep / Auto-Pause / Expiry | Real Fit for 30–50m Background Workers | Free Storage / Egress Limits | Verdict for ST |
|---|---|---|---|---|---|
| **Oracle Cloud (OCI) Always Free (`Ampere A1` + Block Storage)** (`oracle.com/cloud/free`) | **Yes** (valid Visa/MC credit/debit verification; prepaid rejected; ~$100 temp hold reversed) | **No sleep**, but strict Always-Free-only instances face **7-day idle reclamation** (<15–20% 95th-p CPU/RAM/net) | **Strongest single-host fit:** 1,500 OCPU-hrs + 9,000 GB-hrs/mo (2 OCPU / 12 GB RAM 24/7) | 200 GB Block Storage; **10 TB/mo egress** | **RECOMMENDED OPTION A** (if card verification passes & A1 capacity available) |
| **Oracle Cloud Always Free `E2.1.Micro`** | Same as above | Same idle-reclamation policy on Always-Free tenancy | **Too small:** 1 OCPU / **1 GB RAM** (`control-plane`/API test only; FFmpeg 30–50m encodes risk OOM) | Shares 200 GB Block / 10 TB egress pool | Control-plane only; **not sufficient** for `media-worker` |
| **Backblaze B2 Free Tier** (`backblaze.com/cloud-storage/pricing`) | **No** (card NOT required for private buckets!) | Always-on managed S3 API; zero instance sleep | N/A (Object storage — Plane 4) | **10 GB permanent free storage**; free egress up to **3× avg storage/mo** (1 GB/day floor); free Class A/B/C S3 calls | **BEST ZERO-CARD OBJECT STORE** (matches private-bucket security) |
| **Cloudflare R2 Free Tier** (`developers.cloudflare.com/r2/pricing`) | **Yes** (card/PayPal required on file) | Always-on managed S3 API; zero sleep | N/A (Object storage — Plane 4) | **10 GB-month storage**, **ZERO egress fees**, 1M Class A + 10M Class B ops/mo | **BEST ZERO-EGRESS OBJECT STORE** (if card-on-file acceptable) |
| **Neon Free PostgreSQL** (`neon.tech/pricing`) | **No** | Scales to zero after **5 min inactivity**; **100 CU-hrs/mo compute cap** | **Mismatch for 24/7 polling workers:** scheduler/watchdog polls every 15–30s prevent sleep and exhaust 100 CU-hrs/mo (~180+ CU-hrs/mo needed → suspended mid-month!) | **1 GB/project** (20 GB total), **5 GB egress/mo**, 6h restore | **DO NOT USE with continuous 24/7 polling workers** unless polling intervals are disabled/throttled |
| **Supabase Free PostgreSQL** (`supabase.com/pricing`) | **No** | Pauses after **7 days of zero activity** (stays awake if daily activity occurs) | Viable as PG15+ **control-plane DB** (no hourly CU suspension), but **500 MB DB cap** fills fast if telemetry/snapshots aren't pruned; provides **no worker compute** | **500 MB DB storage**, **5 GB + 5 GB cached egress/mo** | Viable **zero-card DB** in **Option B** (strict 500 MB retention discipline required) |
| **Render Free (Web + Free PG)** (`render.com/pricing`) | Usually no for hobby web, card needed for paid workers/disks | Web sleeps after **15 min idle**; **Free PG permanently EXPIRES & DELETES after 30 days** (+14d grace) | **Violates §19.6.2:** background workers **not free** ($7+/mo); ephemeral disk; PG expires in 30 days | 512 MB RAM / 0.1 CPU web; **1 GB PG deleted after 30 days** | **REJECTED** (expiry cliff + no free background workers) |
| **Koyeb Free** (`koyeb.com/pricing`) | Cardless hobby limit (verify if abuse triggers verification) | Web sleeps after **1 hr inactivity**; free PG sleeps after 5 min | **Explicitly disallows free background workers** | 512 MB RAM / 0.1 vCPU / 2 GB ephemeral disk | **REJECTED** for 24/7 `media-worker` / `scheduler` |
| **Google Cloud Run Always Free** (`cloud.google.com/run/pricing`) | **Yes** (mandatory GCP billing account + credit card) | Scales to zero between requests (min-instances billed!) | Request-bound container (`control-plane` HTTP only); unsuitable for unattended long renders & polling daemons | 180k–240k vCPU-s, 360k–450k GiB-s, **only 1 GB/mo NA egress** | Unsuitable alone (1 GB egress cliff + card + request-bound model) |
| **Low-Cost Single Linux VPS (~$4–$6/mo, e.g., Hetzner / DigitalOcean / Lightsail)** | **Yes (Paid)** | **Never sleeps, never auto-reclaimed** | 2 vCPU / 4 GB RAM runs PG15 + all 4 app planes cleanly | 40–80 GB NVMe + 1–20 TB egress | **Honest Paid Fallback** ONLY if Owner explicitly approves ~$5/mo after free options prove unavailable |

### 11-Point Breakdown of Core Candidates

1. **Oracle Cloud Always Free (Ampere A1 ARM64 Ubuntu 22.04/24.04)**
   1. *Role in ST:* Hosts PG15+ container + `control-plane` + `scheduler` + `media-worker` + `watchdog` (+ optional Caddy/Cloudflare TLS reverse proxy).
   2. *Official Free Quota:* Always-Free-only accounts get 1,500 OCPU-hours & 9,000 GB-hours/month (~2 OCPU / 12 GB RAM 24/7); 200 GB total boot/block volume; 10 TB/month outbound transfer.
   3. *Card/Billing Requirement:* Mandatory valid Visa/Mastercard credit or bank-issued debit card during signup (~$100 temporary verification hold refunded/released). Prepaid/virtual cards rejected. **Important:** Stay on **Always Free** (do NOT click "Upgrade to Paid" unless setting strict budget alerts).
   4. *Idle / Reclamation Risk:* Free Tier instances whose CPU, network, AND memory utilization all stay below 15–20% (95th percentile) over 7 consecutive days can be reclaimed as idle by Oracle. Running PG15 + Watchdog + periodic media work keeps memory/workload legitimate, and automated nightly backups + external S3 copies protect state if Oracle ever reclaims a node.
   5. *Regional Capacity Caveat:* Home region matters (`us-ashburn-1`, `us-phoenix-1`, `eu-frankfurt-1`, `ap-mumbai-1`, `ap-hyderabad-1`). `Ampere A1` frequently returns `Out of host capacity` in crowded regions — Owner should choose a home region carefully (home region cannot be changed later).
   6. *Upgrade / Overage Behavior:* Strict Always Free tier blocks creating paid resources automatically (`$0.00` guaranteed spend if kept Always Free).
   7. *Data Persistence:* Survives container restarts via persistent block volume (`stph_pgdata` Docker volume). Still back up nightly via `pg_dump` to external S3 (B2/R2) in case the VM itself is lost.
   8. *Cold Start / Sleep Behavior:* None (true always-on Linux VM).
   9. *Network / Egress Limits:* 10 TB/month free outbound data transfer across tenancy — orders of magnitude above ST's initial needs.
   10. *Operational Complexity:* Beginner-to-intermediate (create VCN firewall rules 22/80/443 + SSH into Ubuntu + run copy-paste Docker script).
   11. *Migration / Exit Path:* Pure standard `docker-compose.yml` + `pg_dump` + S3 bucket; zero vendor lock-in.

2. **Backblaze B2 Cloud Storage (Plane 4 — Recommended Default S3)**
   1. *Role in ST:* Durable cloud object store for episodes, vertical Reels, voice stems, reference images, and encrypted nightly `pg_dump` snapshots.
   2. *Official Free Quota:* **10 GB** permanent free storage; free egress up to **3× average monthly stored volume** (minimum 1 GB/day); free S3 API calls; unlimited free ingress.
   3. *Card/Billing Requirement:* **Zero credit card required** for **private buckets** (matches ST's fail-closed private storage design). Adding a payment method is required only if creating public buckets or raising caps above 10 GB.
   4. *Idle / Expiration Risk:* None — no inactivity deletion.
   5. *Regional / Endpoint Note:* Uses official S3-compatible endpoint (`https://s3.<region>.backblazeb2.com`), fully compatible with `src/storage/objectStorage.js` (`STPH_OBJECT_STORAGE_FORCE_PATH_STYLE=1`).
   6. *Upgrade / Overage Behavior:* Without a card, B2 enforces free-tier caps cleanly rather than charging unexpectedly; configurable daily caps & alerts in B2 UI.
   7. *Data Persistence:* Multi-region/erasure-coded object durability (`>99.999999999%` class).
   8. *Cold Start / Sleep Behavior:* None (always-available HTTPS API).
   9. *Bandwidth / Egress Accounting:* `src/storage/objectStorage.js` tracks `bytesUploaded` / `bytesDownloaded` for `production_cost_telemetry.bandwidth_bytes` (`docs/deferred-migrations/telemetry_bandwidth_and_cloud_watchdog.sql`). Keep downloadable artifacts conservative (<30 GB/mo egress when 10 GB is stored).
   10. *Operational Complexity:* Very low (create 1 private bucket + 1 restricted App Key in web console).
   11. *Migration / Exit Path:* Standard S3 key layout (`stph/owners/<ownerId>/directors/<directorId>/...`), portable to Cloudflare R2 or MinIO by swapping env vars.

3. **Cloudflare R2 Object Storage (Plane 4 — Alternative Zero-Egress S3)**
   1. *Role in ST:* Same S3 interface as B2, ideal when frequent artifact downloads/previews occur.
   2. *Official Free Quota:* 10 GB-month storage, 1M Class A writes, 10M Class B reads, **$0.00 egress fees forever**.
   3. *Card/Billing Requirement:* **Requires payment method on file** (Visa/MC/Amex/Discover/PayPal) to activate R2 in Cloudflare Dashboard.
   4. *Hard Billing Risk:* Exceeding 10 GB-month ($0.015/GB) or free operation counts bills the stored payment method automatically — no native hard auto-pause ceiling in Cloudflare R2, so ST must enforce storage quota checks in application code before writes.
   5. *Endpoint / Compatibility:* `https://<account_id>.r2.cloudflarestorage.com`, `STPH_OBJECT_STORAGE_REGION=auto`, fully supported by `src/storage/objectStorage.js`.

4. **Supabase Free PostgreSQL (Control-Plane Candidate for Zero-Card Option B)**
   1. *Role in ST:* Card-free managed PG 15+ database if OCI is unavailable or declined.
   2. *Official Free Quota:* **500 MB** database size, **5 GB** uncached + 5 GB cached egress/month.
   3. *Card/Billing Requirement:* **Zero credit card required**. Automatic soft spending cap prevents accidental billing.
   4. *Pause Risk:* Free project pauses after **7 consecutive days of inactivity** — an active scheduler/control-plane keeps it awake, so monitor pause behavior in Supabase Dashboard.
   5. *Storage Ceiling Risk:* 500 MB fills quickly if large JSON payloads, raw logs, or frequent `cloud_watchdog_heartbeats` accumulate indefinitely; requires periodic retention pruning (`DELETE FROM cloud_watchdog_heartbeats WHERE checked_at < now() - interval '30 days';`).
   6. *Connection Pooling Note:* Use Direct/Session pooler endpoint (port 5432 or Session Pooler) so PostgreSQL `SET LOCAL` / advisory-lock lease queries and `runMigrations()` behave deterministically (`PGSSLMODE=require`).

5. **Why Neon Free, Render Free, Koyeb Free & Cloud Run Alone Are Rejected for Persistent Cloud Runtime**
   - **Neon Free:** 100 CU-hours/month compute cap means a continuous 24/7 scheduler/watchdog heartbeat (`~720 hrs/mo` × `0.25 CU` = `180 CU-hrs/mo`) silently exhausts the monthly quota mid-month and halts production queues.
   - **Render Free PG:** **Deletes the entire database after 30 days (+14-day grace)** — explicitly forbidden by ST Master Blueprint §19.6.2.
   - **Render Web Free / Koyeb Free:** Sleep on idle and **forbid free background workers** — scheduler/workers cannot run when Owner's PC is off.
   - **Cloud Run Always Free:** Requires GCP billing/card, gives only **1 GB/mo outbound egress**, and scales request-bound containers to zero (unsuitable for long FFmpeg workers).

---

## 4. Recommended Architecture Options

### Option A (Primary Recommended — Persistent Free Cloud End-to-End, Card Verification Only)
- **Cloud Host (`Planes 1, 1b, 3, 7` + Local `PG15+`):** **Oracle Cloud Always Free Ampere A1 VM** (Ubuntu 24.04 ARM64, 2 OCPU / 12 GB RAM / 100–200 GB Block Volume, **stay strictly Always-Free — no Paid upgrade**) running Docker Compose (`postgres:15-alpine`, `control-plane`, `scheduler`, `worker`, `watchdog`) + Caddy automatic HTTPS reverse proxy.
- **Object Storage (`Plane 4`):** **Backblaze B2 Private Bucket** (10 GB free, **no credit card required**; switchable to Cloudflare R2 if Owner prefers $0 egress and approves R2 card-on-file).
- **Secrets Custody:** Local encrypted/permission-locked host secret store (`chmod 600 .env`) initially, or HashiCorp Vault container (`STPH_SECRET_MANAGER_ADAPTER=vault-http`) before `OWNER-GATE-02` OAuth keys are stored.

```
Owner Phone / Chromebook (can be powered OFF 24/7)
        │  HTTPS (Caddy TLS / Cloudflare Tunnel)
        ▼
┌─────────────────────────────────────────────────────────────────────────┐
│ OCI Always Free Ampere A1 VM (2 OCPU / 12 GB RAM / 100+ GB Block Disk)  │
│  ┌──────────────────────────┐    ┌───────────────────────────────────┐  │
│  │ Plane 1: control-plane   │    │ Shared DB: postgres:15-alpine     │  │
│  │ (Node 22, mem<=512m)     ├───►│ (stph_pgdata volume, mem<=1024m)  │  │
│  └──────────────────────────┘    └─────▲────────────▲──────────▲─────┘  │
│                                        │            │          │        │
│  ┌──────────────────────┐   ┌──────────┴────┐   ┌───┴──────────┴─────┐  │
│  │ Plane 1b: scheduler  │   │ Plane 3:      │   │ Plane 7: watchdog  │  │
│  │ (Node 22, mem<=384m) │   │ media-worker  │   │ (Node 22,mem<=256m)│  │
│  └──────────────────────┘   │ ffmpeg+espeak │   │ Lease & S3 monitor │  │
│                             │ mem<=4096m    │   └─────────┬──────────┘  │
│                             └───────┬───────┘             │             │
└─────────────────────────────────────┼─────────────────────┼─────────────┘
                                      │ HTTPS S3 SigV4      │ HEAD bucket
                                      ▼ PUT + GET SHA-256   ▼
                        ┌───────────────────────────────────────┐
                        │ Backblaze B2 (or Cloudflare R2)       │
                        │ Private Bucket (10 GB free)           │
                        │ • Rendered media + Nightly PG backups │
                        └───────────────────────────────────────┘
```

### Option B (Zero-Card Split Architecture / Capacity Fallback)
If Owner **declines credit-card verification** on OCI **or** OCI reports regional `Out of host capacity` for A1:
- **Zero-Card DB + Object Storage:** **Supabase Free PG15+** (500 MB, no card) + **Backblaze B2 Private Bucket** (10 GB, no card).
- **Compute Reality Warning:** No reputable cloud offers zero-card persistent 24/7 `ffmpeg` background workers for free. Therefore, under Option B:
  - Either use a **dedicated always-on Linux machine/homelab** controlled by the Owner running the `docker-compose.yml` worker/scheduler/watchdog planes connecting outbound over TLS (`DATABASE_URL` + `PGSSLMODE=require`), **OR**
  - Request explicit Owner approval for a single **low-cost non-expiring VPS (~$4–$6/mo, e.g., 2 vCPU / 4 GB RAM)** running the full `docker-compose.yml` stack.

---

## 5. Database, Backup, Storage & Process Design

### 5.1 Database & Backup Design (PG 15+)
- **Migrations:** `npm run migrate` executes active contiguous checksummed migrations `sql/001` through `sql/050` (50 files on current `main`). Rule R1 forbids editing existing migrations. When promoting `production_cost_telemetry` and `cloud_watchdog_heartbeats` from `docs/deferred-migrations/` in Stage 3, copy `production_cost_telemetry.sql` + `telemetry_bandwidth_and_cloud_watchdog.sql` sequentially (`051`, `052`) — `050` is the least-privilege app role (audit H8) with their matching rollbacks.
- **Pooling & SSL:** Default `PGMAXPOOL=10`, `PGSTATEMENTTIMEOUT=30000`, `PGIDLETIMEOUT=30000`. Use `PGSSLMODE=disable` *only* over Docker's private loopback `postgres` service network on single-VM Compose; use `PGSSLMODE=require` (`PGSSL_REJECT_UNAUTHORIZED=true`) whenever PostgreSQL crosses any host/cloud network boundary.
- **Automated Backups & Clean-Schema Restore Drill:**
  - Nightly cron on the host runs `docker compose exec -T postgres pg_dump -U stph -d stph --format=custom` piped to encrypted local/B2 object backup (`owners/system/backups/pg-YYYYMMDD.dump`) keeping the last 14 daily + 4 weekly backups.
  - Weekly staging/pre-deploy test runs `npm run drill:backup-restore` (`scripts/backup_restore_drill.mjs`) to verify clean-schema restore with `0` pending migrations and exact row equality.

### 5.2 Object Storage & Lifecycle Design (Plane 4)
- **Private-Only Policy:** Buckets MUST block all public access. Objects are accessed only via IAM/App Key SigV4 credentials in `src/storage/objectStorage.js`.
- **Key Layout:** `buildDirectorObjectKey` namespaces every artifact under `${STPH_OBJECT_STORAGE_PREFIX}/owners/${ownerId}/directors/${directorId}/releases/${releaseId}/${artifactKind}/${version}/${filename}`.
- **Tamper & Persistence Proof (M6):** Every upload computes SHA-256 (`putObject`), stores the digest, and `getObjectAndVerify` recomputes SHA-256 on download, throwing `OBJECT_STORAGE_HASH_MISMATCH` on corruption.
- **Free-Tier Quota Discipline:** Monitor `production_cost_telemetry.bandwidth_bytes` and bucket size. Archive/prune temporary intermediate chunk renders after final verified packaging; never store >8 GB total in a 10 GB free bucket without Owner expansion approval.

### 5.3 Independent Process Deployment Design (`docker-compose.yml`)
- **Process Separation:** `control-plane` disables embedded workers (`STPH_ENABLE_WORKERS=0`, `STPH_DIRECTOR_WORKERS=0`, `STPH_ENABLE_SCHEDULE_TRIGGER=0`) so heavy FFmpeg renders in `worker` cannot block API health or Owner auth. Host port exposure defaults to `127.0.0.1:3000` (`STPH_BIND_HOST`) so unencrypted HTTP is never exposed publicly even if host firewalls allow traffic. Local-s3 MinIO ports `9000`/`9001` use the same `STPH_BIND_HOST` default; the Vault profile remains loopback-only at `127.0.0.1:8200`.
- **Startup Dependency Chain:** `postgres` (`pg_isready` healthy) → `migrate` (`service_completed_successfully`) → `control-plane` (`/api/ready` HTTP 200 healthy) → `scheduler` & `watchdog` (and `worker` after `migrate`). Optional `--profile vault` starts persistent HashiCorp Vault (`hashicorp/vault:1.18`, bound on `127.0.0.1:8200` and reachable internally at `vault:8200` when `STPH_ALLOW_INTERNAL_HTTP=1`).
- **Resource & Log Bounds (`docker-compose.yml`):**
  - Every service enforces `json-file` log rotation (`max-size: 10m`, `max-file: 5`) to prevent disk exhaustion on small cloud volumes.
  - Default container memory limits: `postgres: 1024m`, `control-plane: 512m`, `scheduler: 384m`, `worker: 4096m`, `watchdog: 256m`, optional `vault: 256m`.
  - Restart policy: `restart: unless-stopped` on long-lived planes (`restart: "no"` on one-shot `migrate`).
- **Graceful Shutdown & Lease Recovery:** All loop processes handle `SIGTERM`/`SIGINT`, drain active ticks/stages cleanly, and close PostgreSQL pools. If a worker is killed ungracefully (`SIGKILL`), `watchdog` reclaims expired DB leases (`jobs` + `director_tasks`) and logs recovery metrics in stdout (`CLOUD_WATCHDOG_CYCLE`) and `cloud_watchdog_heartbeats` (once promoted).

---

## 6. Owner Provisioning Checklist (Separated Ownership)

> **Security Rule:** NEVER paste passwords, private keys, API keys, B2 application keys, or recovery tokens into chat, Git commits, or `.env.example`. Configure them directly on the cloud host / Vault terminal.

### Part A — Owner Action Required (Manual Account & Decisions)
- [x] **O1. Choose Hosting Path:** **Option A selected** (**OCI Always Free Ampere A1 + Backblaze B2 Private Bucket**).
- [ ] **O2. Create Backblaze B2 Private Bucket (Zero Card):**
  1. Sign up at Backblaze B2 (`backblaze.com`), enable 2FA on your account.
  2. Create a **Private** bucket (e.g., `stph-production-media-<unique>`), keep default encryption enabled, leave Object Lock off for probe/cleanup lifecycle compatibility.
  3. Under **App Keys → Add a New Application Key**, create a scoped key restricted strictly to **that single bucket** (`Read and Write`), and copy its `keyID`, `applicationKey`, and the bucket's **Endpoint** (`s3.<region>.backblazeb2.com`).
- [ ] **O3. Provision Compute VM (Option A — OCI Always Free):**
  1. Sign up at Oracle Cloud Free Tier (home region near your timezone, e.g., `ap-mumbai-1` / `us-ashburn-1` / `eu-frankfurt-1`; valid credit/debit card required for $0 verification only — **do not upgrade to Paid**).
  2. Create an Ubuntu 24.04 Minimal `VM.Standard.A1.Flex` instance (**2 OCPU, 12 GB RAM, 100 GB Boot Volume** — labeled *Always Free-eligible*). Download the SSH `.key` file to your PC.
  3. In OCI VCN **Default Security List → Ingress Rules**, allow TCP `22` (ideally from your IP only), `80`, and `443` (`0.0.0.0/0` only for 80/443 HTTPS web access — or keep `80`/`443` closed too if using Cloudflare Tunnel / Tailscale).
- [ ] **O4. Domain & TLS Decision:** Either point a domain `A` record to the VM's public IP (for automatic Caddy HTTPS) OR use Cloudflare Tunnel / Tailscale private access for Owner Console so port 80/443 need not be public at all.
- [ ] **O5. Create Your First Owner Login Secret Locally on VPS:** When running Step 5 below on the VPS, enter your Owner email and a strong 16+ char password directly in the SSH `.env` file (**never share in chat**), plus `GEMINI_API_KEY` if authorizing non-placeholder AI media/Director communication tests.

### Part B — ECC Engineering Implementation (Autonomous Once Host Access / Approval Granted)
- [x] **E1.** Separated entrypoints (`control-plane`, `scheduler`, `worker`, `watchdog`), `envContract.js`, deferred watchdog/telemetry SQL, `Dockerfile`, hardened `docker-compose.yml` (including `--profile vault` and `127.0.0.1` binding).
- [x] **E2.** Zero-dependency S3 adapter (`src/storage/objectStorage.js`) + non-destructive G12-C round-trip verifier (`scripts/verify_object_storage_roundtrip.mjs` / `npm run verify:storage`).
- [ ] **E3.** Execute Steps 6–14 on the provisioned host (with Owner executing/authorizing SSH access), capture G12-A..G12-E evidence hashes/logs, run 24-hour stability soak, and update `docs/EXECUTION_STATE.md`.

---

## 7. Secret-Name & Environment Variable Contract

| Variable Name | Used By Plane(s) | Custody Method | Purpose / Safe Example (No Real Secrets) |
|---|---|---|---|
| `NODE_ENV` | All | `.env` | Must be `production` (forces demo-storage refusal). |
| `HOST` / `PORT` / `STPH_BIND_HOST` | `control-plane`, `local-s3` MinIO | `.env` | `0.0.0.0` (container) / `3000` / `127.0.0.1` (host bind default for control plane and MinIO; Vault stays loopback-only). |
| `TRUST_PROXY_HOPS` | `control-plane` | `.env` | `1` behind Caddy/Cloudflare reverse proxy. |
| `STPH_STRICT_POSTGRES` | `control-plane` | Compose | `1` (fail closed without PG15+). |
| `PGUSER` / `PGDATABASE` / `PGPASSWORD` | `postgres`, `migrate`, app | Host `.env` (`0600`) | PostgreSQL credentials (`PGPASSWORD` generated via `openssl rand -hex 24`). |
| `DATABASE_URL` | `migrate`, `control-plane`, `scheduler`, `worker`, `watchdog` | Host `.env` / Vault | `postgres://stph:<PGPASSWORD>@postgres:5432/stph` (internal Compose) or TLS external DSN. |
| `PGSSLMODE` | All DB clients | `.env` | `disable` inside private Compose bridge; `require` for external/managed PG (e.g. Supabase). |
| `BOOTSTRAP_OWNER_EMAIL` / `BOOTSTRAP_OWNER_PASSWORD` | First boot only | Host `.env` (remove after Owner signs in & rotates) | Initial Owner account seed for Owner Console login + TOTP setup. |
| `SESSION_SECRET_REF` / `MFA_ENCRYPTION_KEY` | `control-plane` | Host `.env` / Vault | 32-byte hex keys (`openssl rand -hex 32`) or `vault://secret/...` locators. |
| `STPH_SECRET_MANAGER_ADAPTER` | `control-plane`, `worker` | `.env` | Leave unset until Vault is initialized (`--profile vault`), then `vault-http`. |
| `STPH_SECRET_MANAGER_VAULT_ADDRESS` / `_TOKEN` / `_ALLOW_INTERNAL_HTTP` | `control-plane`, `worker` | `.env` (`0600`) | `http://vault:8200` + `STPH_ALLOW_INTERNAL_HTTP=1` (Compose bridge) or HTTPS external Vault + Vault App/Root token. |
| `STPH_OBJECT_STORAGE_ENDPOINT` | `control-plane`, `worker`, `watchdog` | `.env` | `https://s3.us-west-004.backblazeb2.com` (HTTPS mandatory, R3). |
| `STPH_OBJECT_STORAGE_BUCKET` | `control-plane`, `worker`, `watchdog` | `.env` | Your private bucket name. |
| `STPH_OBJECT_STORAGE_REGION` | `control-plane`, `worker`, `watchdog` | `.env` | B2 region (e.g. `us-west-004`) or `auto` for R2. |
| `STPH_OBJECT_STORAGE_ACCESS_KEY_ID` | `control-plane`, `worker`, `watchdog` | Host `.env` / Vault | Scoped bucket Access Key ID. |
| `STPH_OBJECT_STORAGE_SECRET_ACCESS_KEY` | `control-plane`, `worker`, `watchdog` | Host `.env` / Vault | Scoped bucket Secret Access Key. |
| `STPH_OBJECT_STORAGE_FORCE_PATH_STYLE` | S3 adapter | `.env` | `1` (safe across B2, R2, and MinIO). |
| `STPH_REQUIRE_OBJECT_STORAGE` | `worker` | `.env` | `1` in live cloud so workers never silently drop to local-only disk. |
| `STPH_CONTROL_PLANE_HEALTH_URL` / `STPH_ALLOW_INTERNAL_HTTP` | `watchdog` | Compose | `http://control-plane:3000/api/ready` + `1` (Compose internal DNS only). |
| `ALLOW_LIVE_PUBLISHING` / `DEFAULT_PUBLISHING_MODE` | `control-plane`, `worker` | `.env` | Keep `false` and `private` until `OWNER-GATE-02`. |

---

## 8. Ordered Copy-Paste Setup & Deployment Commands (Steps 1–14)

> Commands are split cleanly between **`[OWNER PC]`** and **`[CLOUD VPS SSH]`**. Never commit `.env` to Git (`chmod 600 .env`).

### Step 1 — Local Repository Verification (`[OWNER PC]` or staging checkout)
```bash
git clone https://github.com/smithsamm007/ST-Production-House-Unified.git
cd ST-Production-House-Unified
npm run plan:check && npm run verify && npm run lint && npm test
```
*Expected output:* `DEVELOPMENT_PLAN_VALID`, clean `tsc --noEmit` + `repo-lint.mjs` (`PASSED (HEALTHY)`), all unit tests pass (`exit 0`).

### Step 2 — Prepare Ubuntu Cloud Host & Docker Engine (`[CLOUD VPS SSH]`)
Connect via SSH (`ssh -i /path/to/ssh-key.key ubuntu@<VM_PUBLIC_IP>`), open Ubuntu firewall (`iptables`/OCI security list already configured in O3), and install Docker Engine + Compose v2:
```bash
sudo apt-get update && sudo apt-get install -y ca-certificates curl git ufw openssl
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker "$USER"
newgrp docker
docker --version && docker compose version
```
*Expected output:* Docker Engine `24+` and Docker Compose `v2+` versions printed without errors.

### Step 3 — Clone Repository & Inspect Storage Envelope (`[CLOUD VPS SSH]`)
```bash
sudo mkdir -p /opt/stph && sudo chown "$USER:$USER" /opt/stph
git clone https://github.com/smithsamm007/ST-Production-House-Unified.git /opt/stph
cd /opt/stph
df -h /opt/stph
```
*Expected output:* Cloned repo at `/opt/stph` with `>= 40 GB` free disk space recommended.

### Step 4 — Verify Object Storage Provider Setup Readiness (`[CLOUD VPS SSH]`)
Ensure you already created your **Private** Backblaze B2 (or R2) bucket and scoped App Key in Checklist **O2** (zero buckets left public). Keep your bucket endpoint (`https://s3.<region>.backblazeb2.com`), bucket name, region, key ID, and secret key ready for Step 5.

### Step 5 — Generate Production Secrets & Write Host-Only `.env` (`[CLOUD VPS SSH]`)
Generate random cryptographic keys directly on the VPS (never hardcoded, never tracked by Git) and populate your real S3 + Owner bootstrap credentials interactively:
```bash
cd /opt/stph
cp .env.example .env
chmod 600 .env

# Generate high-entropy PG password & MFA encryption key locally on host:
PG_PW=$(openssl rand -hex 24)
MFA_KEY=$(openssl rand -hex 32)
sed -i "s|^PGPASSWORD=.*|PGPASSWORD=${PG_PW}|" .env
sed -i "s|^MFA_ENCRYPTION_KEY=.*|MFA_ENCRYPTION_KEY=${MFA_KEY}|" .env
sed -i "s|^PGUSER=.*|PGUSER=stph|" .env
sed -i "s|^PGDATABASE=.*|PGDATABASE=stph|" .env
sed -i "s|^PGSSLMODE=.*|PGSSLMODE=disable|" .env
sed -i "s|^STPH_REQUIRE_OBJECT_STORAGE=.*|STPH_REQUIRE_OBJECT_STORAGE=1|" .env
sed -i "s|^STPH_ENABLE_REAL_MEDIA=.*|STPH_ENABLE_REAL_MEDIA=1|" .env

# Now open .env in nano to fill in BOOTSTRAP_OWNER_EMAIL, BOOTSTRAP_OWNER_PASSWORD,
# and STPH_OBJECT_STORAGE_{ENDPOINT,BUCKET,REGION,ACCESS_KEY_ID,SECRET_ACCESS_KEY}:
nano .env
chmod 600 .env
```
Validate env contract offline before starting containers (secrets stay redacted):
```bash
# NEVER `source .env` (executes the file as shell). Validate inside Compose,
# where env is injected without shell evaluation:
docker compose run --rm --no-deps control-plane npm run env:check -- control-plane
npm run env:check -- control-plane
npm run env:check -- scheduler
npm run env:check -- worker
npm run env:check -- watchdog
```
*Expected output:* Every role returns `"ok": true, "databaseConfigured": true, "objectStorageConfigured": true` (note: if running via `postgres` service inside Compose and `DATABASE_URL` is left empty in `.env`, `docker-compose.yml` injects `postgres://...` automatically; wait until Step 6/9 to inspect DB inside Compose).

### Step 6 — Start PostgreSQL 15+, Run Migrations (`sql/001..050`), and Boot Control Plane (`[CLOUD VPS SSH]`)
```bash
cd /opt/stph
docker compose up -d --build postgres migrate control-plane
docker compose logs migrate
```
*Expected output:* `migrate` exits `0` with `{"code":"MIGRATIONS_COMPLETE","appliedCount":50}` (or higher after promoting deferred telemetry/watchdog migrations in Stage 3); `control-plane` shows `(healthy)` in `docker compose ps`. First install only: set the least-privilege app role password (`ALTER ROLE stph_app WITH LOGIN PASSWORD '<from password manager>';` via `docker compose exec postgres psql`) and put the same value in `STPH_APP_DB_PASSWORD` in `.env` before starting app planes — they no longer connect as the superuser (sql/050).

*(Optional — Secret Custody Vault Profile before OAuth enrollment)*:
```bash
docker compose --profile vault up -d vault
docker compose exec -T -e VAULT_ADDR=http://127.0.0.1:8200 vault vault operator init -key-shares=1 -key-threshold=1
# Store the printed unseal key(s) and root token OFFLINE in your password manager
# (NEVER in Git/chat/.env). Unseal (`vault operator unseal`), enable KV v2
# (`vault secrets enable -path=secret kv-v2`), then create a LEAST-PRIVILEGE
# policy + AppRole for the app (never run the app with the root token):
#   vault policy write stph-app - <<'EOF'
#   path "secret/data/stph/*" { capabilities = ["create","read","update","delete"] }
#   path "secret/metadata/stph/*" { capabilities = ["read","list","delete"] }
#   EOF
#   vault auth enable approle
#   vault write auth/approle/role/stph-app token_policies=stph-app token_ttl=1h token_max_ttl=24h
# Issue a short-TTL token from that role and put ONLY that scoped token in
# STPH_SECRET_MANAGER_VAULT_TOKEN (or a token file), with
# STPH_SECRET_MANAGER_ADAPTER=vault-http, STPH_SECRET_MANAGER_VAULT_ADDRESS=http://vault:8200,
# STPH_ALLOW_INTERNAL_HTTP=1 (loopback/internal only; use TLS otherwise).
# UNSEAL ON BOOT: Vault seals on every restart and the Compose healthcheck now
# reports sealed as UNHEALTHY. After any reboot: `vault operator unseal` with
# the offline key before starting control-plane/worker. No auto-unseal is
# configured; do not store the unseal key on the same host.
# BACKUP: back up the stph_vault_data volume AND the unseal key separately,
# both encrypted, off-host; rehearse restore+unseal on a scratch host.
# Lost volume or lost key = permanent loss of stored OAuth tokens.
```

### Step 7 — Start Independent Scheduler (`[CLOUD VPS SSH]`)
```bash
cd /opt/stph
docker compose up -d --build scheduler
docker compose logs --tail=30 scheduler
```
*Expected output:* Structured JSON log showing scheduler started (`cloud-scheduler-1`), polling intervals active, zero DB errors.

### Step 8 — Start Independent Media Worker & Watchdog (`[CLOUD VPS SSH]`)
```bash
cd /opt/stph
docker compose up -d --build worker watchdog
docker compose ps
```
*Expected output:* `postgres (healthy)`, `control-plane (healthy)`, `scheduler (Up)`, `worker (Up)`, `watchdog (Up)`, `migrate (Exited 0)`.

### Step 9 — Confirm Database Schema & Watchdog Cycles (`[CLOUD VPS SSH]`)
```bash
cd /opt/stph
docker compose exec -T control-plane npm run migrate:status
docker compose logs --tail=20 watchdog
```
And once Stage 3 promotes `production_cost_telemetry.sql` + `telemetry_bandwidth_and_cloud_watchdog.sql` from `docs/deferred-migrations/` into active `sql/`, verify persisted rows in `cloud_watchdog_heartbeats`:
```bash
docker compose exec -T postgres psql -U stph -d stph -c \
  "SELECT instance_id, control_plane_ready, database_healthy, object_storage_status, reclaimed_job_leases, stalled_jobs_detected, checked_at FROM cloud_watchdog_heartbeats ORDER BY checked_at DESC LIMIT 5;"
```
*Expected output:* 50 active applied migrations (`0` pending; 52 once telemetry/watchdog SQL are promoted), watchdog stdout `CLOUD_WATCHDOG_CYCLE` logs showing `databaseHealthy: true`, `controlPlaneReady: true`, `objectStorageStatus: "healthy"`, and (post-promotion) recent `cloud_watchdog_heartbeats` rows.

### Step 10 — Verify Health & Readiness Endpoints (`[CLOUD VPS SSH]` + HTTPS reverse proxy)
```bash
curl -fsS http://127.0.0.1:3000/api/ready
curl -fsS http://127.0.0.1:3000/api/health
```
Option 1 — Automatic HTTPS reverse proxy (Caddy) when pointing a domain DNS `A` record to the VM (`STPH_BIND_HOST=127.0.0.1` keeps port `3000` local-only):
```bash
sudo apt-get install -y caddy
# Edit /etc/caddy/Caddyfile with:
# your-domain.example {
#   reverse_proxy 127.0.0.1:3000
# }
sudo systemctl reload caddy
```
Option 2 — No public domain (keep ports 80/443 closed via Cloudflare Tunnel or Tailscale Serve pointing to `http://127.0.0.1:3000`).
*Expected output:* `{"status":"ready","postgres":true,...}` and `objectStorage.configured: true` (HTTP `200`). Never expose raw HTTP port `3000` publicly!

### Step 11 — Run Full Live PostgreSQL Integration Suite Against a THROWAWAY DB (never production: tests create/drop schemas and delete owner rows) (`[CLOUD VPS SSH]`)
```bash
cd /opt/stph
docker compose run --rm --no-deps \
  -e NODE_ENV=test \
  -e POSTGRES_TEST_URL="postgres://stph:${PGPASSWORD}@postgres:5432/stph_test_throwaway" # create this DB first; NEVER the production stph DB \
  control-plane npm run test:integration
```
*Expected output:* All 30 integration files (`49 tests` on baseline) pass with **`0` failures** against live PostgreSQL 15+. Also verify backup/restore drill against live PG15+:
```bash
docker compose run --rm --no-deps \
  -e POSTGRES_TEST_URL="postgres://stph:${PGPASSWORD}@postgres:5432/stph_test_throwaway" # create this DB first; NEVER the production stph DB \
  control-plane npm run drill:backup-restore
```

### Step 12 — Run S3 Object Storage Round-Trip & Restart Persistence Check (`G12-C` / `M6`, `[CLOUD VPS SSH]`)
```bash
cd /opt/stph
# 1) Put object, download it back, verify SHA-256 & record transfer bandwidth:
docker compose exec -T worker npm run verify:storage

# Copy the printed `key` and `sha256` values, restart worker container, then prove persistence:
docker compose restart worker
docker compose exec -T worker npm run verify:storage -- --verify-only --key="<PASTE_KEY>" --sha256="<PASTE_SHA256>"

# Optional after saving evidence: remove probe file
docker compose exec -T worker npm run verify:storage -- --cleanup --key="<PASTE_KEY>"
```
*Expected output:* `OBJECT_STORAGE_ROUNDTRIP_PASS` then `OBJECT_STORAGE_PERSISTENCE_VERIFIED` (`verified: true`, `sizeBytes > 0`, `transferMetrics.bytesUploaded > 0`).

### Step 13 — Run Live Worker Kill / Recovery Drill (`G12-D` / `M7`, `[CLOUD VPS SSH]`)
```bash
cd /opt/stph
# Ensure no non-test live jobs are running, enqueue or run an idempotent smoke job, then kill worker hard:
docker compose kill -s SIGKILL worker
# Wait ~35 seconds for watchdog cycle to sweep expired lease and restart worker cleanly:
sleep 35
docker compose up -d worker
docker compose logs --tail=40 watchdog worker
```
And (once `cloud_watchdog_heartbeats` is promoted in Stage 3):
```bash
docker compose exec -T postgres psql -U stph -d stph -c \
  "SELECT instance_id, reclaimed_job_leases, recovered_director_tasks, stalled_jobs_detected, dead_letter_jobs_detected, checked_at FROM cloud_watchdog_heartbeats ORDER BY checked_at DESC LIMIT 5;"
```
*Expected output:* `worker` resumes cleanly, expired lease reclaimed (`reclaimedJobLeases >= 1` / `reclaimed_job_leases >= 1` when an active leased test job existed), zero duplicate jobs or corrupted checkpoints.

### Step 14 — Rollback, Emergency Pause & Disaster Recovery (`[CLOUD VPS SSH]`)
- **Emergency Worker/Scheduler Pause (keeps Owner Console API online):**
  ```bash
  cd /opt/stph && docker compose stop worker scheduler
  ```
- **Nightly Encrypted Backup Command (add to `crontab -e`):**
  ```bash
  cd /opt/stph && docker compose exec -T postgres pg_dump -U stph -d stph --format=custom > "/opt/stph-backups/stph-$(date +%F).dump"
  ```
- **Code Rollback to Previous Known-Good Commit:**
  ```bash
  cd /opt/stph && docker compose stop worker scheduler control-plane watchdog
  git checkout <KNOWN_GOOD_COMMIT_SHA>
  docker compose up -d --build control-plane scheduler worker watchdog
  ```
- **Database Restore from `.dump` Snapshot (destructive to target DB — restore into fresh staging DB first or after stopping writers):**
  ```bash
  cd /opt/stph && docker compose stop worker scheduler control-plane watchdog
  cat /opt/stph-backups/stph-YYYY-MM-DD.dump | docker compose exec -T postgres pg_restore -U stph -d stph --clean --if-exists
  docker compose up -d control-plane scheduler worker watchdog
  ```

---

## 9. Live Verification Gates (`G12-A` through `G12-E`)

| Gate | Objective | Pass Criteria | Current Status |
|---|---|---|---|
| **G12-A (Provision & DB Integration)** | Provision cloud host + PG 15+, run active migrations (`001..050`) + `test:integration` + `drill:backup-restore`. | `0` failed integration tests; backup/restore drill passes with `0` pending migrations and `0` residue. | `NOT YET MET (OWNER-GATE-01)` |
| **G12-B (Multi-Plane Boot & Health)** | Boot `control-plane`, `scheduler`, `worker`, `watchdog` independently; remove plaintext bootstrap password after MFA login. | `GET /api/ready` HTTP `200`, `objectStorage.configured: true`, all 4 planes running under memory/log limits. | `NOT YET MET (OWNER-GATE-01)` |
| **G12-C (S3 Round-Trip & Persistence / M6)** | Upload probe to private bucket, compute SHA-256, restart worker, re-fetch and verify exact SHA-256 digest. | `OBJECT_STORAGE_ROUNDTRIP_PASS` + `OBJECT_STORAGE_PERSISTENCE_VERIFIED` (`verified: true`). | `NOT YET MET (OWNER-GATE-01)` |
| **G12-D (Worker Kill & Lease Recovery / M7)** | Send `SIGKILL` mid-lease to `worker`, verify `watchdog` lease reclamation and clean resume on restart without duplicate artifacts. | Expired lease reclaimed cleanly in PostgreSQL; checkpoint resumed; `0` duplicate logical outputs. | `NOT YET MET (OWNER-GATE-01)` |
| **G12-E (24h Unattended Soak / C12 & M11)** | Power off Owner's PC/Chromebook for 24h while scheduler ticks, watchdog heartbeats (promoted `cloud_watchdog_heartbeats`), and telemetry metrics continue recording. | Continuous `cloud_watchdog_heartbeats` entries across 24h+, zero OOM kills, zero manual restarts, real resource/bandwidth metrics recorded. | `NOT YET MET (OWNER-GATE-01)` |

---

## 10. Resource & Cost Telemetry, Security Checklist & Open Decisions

### Resource & Cost Telemetry Contract (`M11`)
- All cloud metrics (`render_wall_clock_ms`, `vcpu_minutes`, `gpu_minutes`, `storage_bytes_written`, `bandwidth_bytes`, `cost_per_completed_minute_minor`) stay **`null` / `"unknown"`** until live containers record actual execution telemetry via `/api/telemetry` (after promoting deferred `production_cost_telemetry.sql` + `telemetry_bandwidth_and_cloud_watchdog.sql`). Zero fabricated benchmark numbers are permitted (Rules 1–2).

### Security Review Checklist (Pre-Deploy Mandatory)
- [ ] `NODE_ENV=production` everywhere; `STPH_DEMO_STORAGE` unset/never `1`.
- [ ] `.env` permissions `0600` on VPS only, excluded by `.gitignore` & `.dockerignore`.
- [ ] Private S3 bucket with public access blocked (`PUT/GET` via SigV4 HTTPS only — R3).
- [ ] Public access routed strictly over HTTPS (`443` Caddy TLS or Cloudflare Tunnel/Tailscale); `STPH_BIND_HOST=127.0.0.1` keeps port `3000` & Vault `8200` off public interfaces, and raw PG `5432` stays unexposed.
- [ ] Remove `BOOTSTRAP_OWNER_PASSWORD` from `.env` immediately after first Owner sign-in, password check, and TOTP MFA enrollment.
- [ ] `ALLOW_LIVE_PUBLISHING=false` and `DEFAULT_PUBLISHING_MODE=private` maintained until explicit Owner authorization under `OWNER-GATE-02`.

### Remaining Open Option A & Downstream Decisions
1. **`OWNER-GATE-01` Hosting Choice:** **Option A confirmed** (**OCI Always Free Ampere A1 + Backblaze B2 Private Bucket**); falls back to Option B only if OCI card verification or A1 capacity blocks provisioning.
2. **Ingress Preference (`O4`):** Custom domain HTTPS (Caddy) vs private Tailscale/Cloudflare Tunnel access for Owner Console.
3. **Secret Custody Upgrade Path:** Host `.env` (`0600`) for initial G12 boot, enabling HashiCorp Vault (`--profile vault`, `vault-http`) before `OWNER-GATE-02` OAuth enrollment.
4. **Deferred Downstream Gates (`G13` / `OWNER-GATE-02`):** Promote deferred SQL (`docs/deferred-migrations/`), supply `GEMINI_API_KEY` + non-placeholder AI media/voice providers, establish licensed music/SFX policy (`G8`), multi-language dubbing (`G9`), and social OAuth apps (`OWNER-GATE-02`).
