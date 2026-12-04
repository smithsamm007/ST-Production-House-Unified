# ST PRODUCTION HOUSE — DURABLE EXECUTION STATE

> **Authority Hierarchy:** `OWNER → ECC (Chief Engineering Executive) / HERMES (AI Managing Director) → Independent Directors`  
> **FORGE Scope (Verified in `src/forge/`):** Durable engineering-task queue, lease fencing, One-PR slot (`sql/037`/`042`), boot reconciliation, owner delegation gate, and Director pool isolation. Engineering executive authority resides with **ECC** (`Execution & Completion Control`); FORGE executes engineering runtime orchestration without duplicating ECC authority.  
> **Honesty Contract (`AGENTS.md` Rules 1–3):** No claim is valid without observed command/runtime evidence.

---

## 1. Audited Repository Baseline (Phase 0)

- **Audit Timestamp:** 2026-12-04T08:45:00-08:00
- **Environment:** AI Studio workspace (`/app/applet`)
  - Runtime: Node.js `v22.23.5`, npm `10.9.9`, `ffmpeg`/`ffprobe` `4.4.2`
  - Missing in this sandbox: `.git` repository metadata, `gh` CLI, PostgreSQL server (`psql`/`pg_isready`), `espeak-ng`, `docker`, `cloudflared`
  - SQL Migrations on disk: `sql/001` through `sql/047_five_platform_support.sql` (47 migrations, all append-only per R1)
  - Verified local gates:
    - `npm run lint` (`tsc --noEmit && node .github/scripts/repo-lint.mjs`): PASS (`389 JS/ESM files, 47 SQL migrations`)
    - `npm run verify`: PASS (exit 0)
    - `npm run plan:check`: PASS (`DEVELOPMENT_PLAN_VALID`, 11 tasks)
    - `npm test`: PASS (`1707 passed, 0 failed, 0 skipped`)
- **Unreadable from this container (requires external GitHub/Codespace inspection):** Current git branch/SHA, open PRs, live CI workflow conclusions, remote deployment status, and live PostgreSQL 15 instance state. Recorded as `BLOCKED` on environment access rather than guessed.

---

## 2. Completion Matrix (Definition of Done)

Labels: `IMPLEMENTED` | `TESTED` | `INTEGRATED` | `LIVE VERIFIED` | `OWNER ACCEPTED` | `BLOCKED`

| # | Area | Status | Verified Evidence & Remaining Gap |
|---|---|---|---|
| 1 | **Engineering** | `TESTED` | `npm run lint`, `npm run verify`, `npm run plan:check`, `npm test` (1707/1707), `vite build` pass cleanly. Remaining: remote CI exact-head verification (`gh` absent here). |
| 2 | **Database** | `IMPLEMENTED` / `BLOCKED` | 47 append-only migrations (`001`–`047`) + rollback scripts (`sql/rollback/`) exist on disk. Live PG15 server absent in AI Studio sandbox (`test:integration` cannot execute here). |
| 3 | **Cloud Deployment** | `BLOCKED` | `server.js` + `src/catalog/server.js` Express runtime ready; production cloud hosting + PostgreSQL 15 + worker host not provisioned/verified while Owner PC is off. Needs Owner hosting decision. |
| 4 | **Workers** | `IMPLEMENTED` / `TESTED` | Durable queue, leases, retries, DLQ, worker runtime (`src/jobs/`, `src/workers/`, `src/worker/`, `sql/045`, `sql/046`) unit/contract tested. Live multi-hour cloud worker burn-in pending deployment. |
| 5 | **Directors & Isolation** | `IMPLEMENTED` / `TESTED` | 21 seeded agents (incl. NEWTON), 50-agent cap, RLS (`sql/038`–`040`), per-Director charters/memories/schedules (`sql/029`). Pilot live burn-in pending cloud PG15 + worker. |
| 6 | **Animation & Media** | `IMPLEMENTED` / `TESTED` | Real `nodeMediaTransport`, `ttsExecutor`, `visualExecutor`, `ffmpegAssemblyExecutor`, `motionInterpolationWorker`, `loudnessNormalization`, `episodeCompleteness`. `ffmpeg` 4.4.2 present; `espeak-ng` & remote visual providers absent here. |
| 7 | **Episode Duration (30–50m)** | `TESTED` | `targetDuration.js` & `episodeCompleteness` enforce 1800/2400/3000s window. Full JARVIS 30m animated episode still pending real cloud visual/audio assets & worker burn-in. |
| 8 | **Media QC** | `TESTED` | `ffprobe` inspection binding, 2-pass `loudnorm` (-2.5 dBTP headroom / <= -1.0 dBTP QC), A/V stream duration coverage gate implemented & tested. |
| 9 | **Promotional Package (1+2+1)** | `TESTED` | Canonical 1 long-form + 2 independent content Reels + 1 standalone brand Reel contract (`S-M23-01`, `S-M34-01`, `S-M37-01`) implemented & unit tested. |
| 10 | **Publishing** | `IMPLEMENTED` / `BLOCKED` | Official adapters (`youtube`, `meta`, `snapchat`, `bilibili`), 5-platform `sql/047` schema, destination router, 5h HERMES deadline worker (`sql/043`). Live OAuth credentials & `loadPublishingEvidence` full 11-check DB wiring pending. |
| 11 | **Analytics & Learning** | `IMPLEMENTED` / `BLOCKED` | `AnalyticsService`, `PostgresAnalyticsRepository`, `officialApiCollector.js` (YouTube/Meta verified; Snap/Bilibili fail closed), `/ops/analytics`. Missing Owner Console `AnalyticsScreen` UI, live API fetchers, & HERMES analytics learning loop. |
| 12 | **Commercial Operations** | `IMPLEMENTED` (Partial) / `BLOCKED` | `promotionPolicy.js`, `campaignIntake.js`, `campaignIntakeRegistry.js` implement affiliate security scanner, disclosures, Rule 8/9 checks. Missing monetization/brand outreach/sponsorships/licensing/P&L revenue modules + UI. |
| 13 | **Security & Governance** | `TESTED` | Argon2id, sessions, TOTP MFA, CSRF, lockouts, safe DTOs, Rule 15 agent-name scrubbing, opaque `vault://` secret locators. Owner Console React app still lacked live `/api/auth/*` login wiring (`STPH-EXEC-01`). |
| 14 | **Reliability & Backups** | `IMPLEMENTED` / `BLOCKED` | `scripts/backup_restore_drill.mjs`, `RUNBOOK.md`, `FORGE` reconciliation & lease recovery implemented. Requires managed PG15 + cloud runtime for 24h observation & DR proof. |
| 15 | **Owner Control** | `INTEGRATED` (Partial) | `CommunicationScreen`, `ApprovalsScreen` (D5 5h countdown + 11 checks), `FleetScreen`, `NotificationsScreen` wired to API. Remaining 10+ React screens still bound only to browser `localStorage` fixtures (`STPH-EXEC-01`). |

---

## 3. Active Backlog & Mission Execution Queue

| Task ID | Phase | Description | Status |
|---|---|---|---|
| `STPH-EXEC-01` | Phase 1 / Phase 3 | Wire Owner Console authentication (`/api/auth/login`, `/register`, `/logout`, `/me`, `/mfa/verify`, `/api/health`) and core control-plane screens (`Directors`, `Schedule`, `Production`, `Evidence`, `HERMES`) to real `/api/*` endpoints with honest online vs offline-preview status. | `IN PROGRESS` |
| `STPH-EXEC-02` | Phase 1 / Phase 7 | Complete server-side static React console serving (`dist/` when built with `public/` fallback preserving `staticDashboard.test.js`) and wire remaining console screens (`Connections`, `Memory`, `Providers`, `Jobs` via `/api/control`). | `PENDING` |
| `STPH-EXEC-03` | Phase 7 / Phase 8 | Wire full 11-check `loadPublishingEvidence` sources & destination-aware publish dispatch, build `AnalyticsScreen` (`/ops/analytics`), and implement HERMES analytics-driven creative feedback loop (offline contract + tests). | `PENDING` |
| `STPH-EXEC-04` | Phase 9 | Implement Commercial Operations ledger (`sql/048`, platform monetization, affiliate tracking, brand collaborations, sponsorships, IP licensing, P&L ledger strictly separating estimated vs contracted vs earned vs received). | `PENDING` |
| `OWNER-GATE-01` | Phase 2 | Provision managed cloud hosting + PostgreSQL 15+ + `ffmpeg`/`espeak-ng` worker host + Vault/KMS secret manager (requires Owner approval if any paid service). | `BLOCKED (OWNER)` |
| `OWNER-GATE-02` | Phase 7 | Supply free provider credentials (Gemini/TTS/Visual) & official OAuth apps/tokens (YouTube, Meta, Snapchat, Bilibili) per Rule 16. | `BLOCKED (OWNER)` |

---

## 4. Verification Log

### Baseline Audit (2026-12-04)
- `npm run lint`: PASS (`389 JS/ESM files, 47 SQL migrations`)
- `npm run verify`: PASS (`node --check` 6 files)
- `npm run plan:check`: PASS (`DEVELOPMENT_PLAN_VALID`, 11 tasks)
- `npm test`: PASS (`1707 passed, 0 failed, 0 skipped`, `87554 ms`)
