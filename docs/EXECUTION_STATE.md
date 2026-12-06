# ST PRODUCTION HOUSE — DURABLE EXECUTION STATE

> **Authority Hierarchy:** `OWNER → ECC (Chief Engineering Executive) / HERMES (AI Managing Director) → Independent Directors`  
> **FORGE Scope (Verified in `src/forge/`):** Durable engineering-task queue, lease fencing, One-PR slot (`sql/037`/`042`), boot reconciliation, owner delegation gate, and Director pool isolation. Engineering executive authority resides with **ECC** (`Execution & Completion Control`); FORGE executes runtime orchestration.  
> **Honesty Contract (`AGENTS.md` Rules 1–3):** No claim is valid without observed command/runtime evidence.

---

## 1. Audited Repository Baseline & Sandbox Limits

- **Environment:** AI Studio workspace (`/app/applet`)
  - Runtime: Node.js `v22.23.5`, npm `10.9.9`, `ffmpeg`/`ffprobe` `4.4.2`
  - Unavailable in sandbox: `.git` repository metadata, `gh` CLI, PostgreSQL 15 server (`psql`/`pg_isready`), `espeak-ng`, `docker`, cloud hosting, and live social/provider OAuth credentials.
  - SQL Migrations on disk: `sql/001` through `sql/050_seed_50_directors.sql` (50 append-only migrations + rollbacks, per R1).
- **Unverified in sandbox (requires live PG15 + GitHub CI + cloud hosting):** `npm run test:integration` against live PostgreSQL 15, remote GitHub branch/PR status, and live external platform uploads/receipts (`A1–A8`, `G12–G16`).

---

## 2. Completion Matrix (Definition of Done)

Labels: `IMPLEMENTED` | `TESTED` | `INTEGRATED` | `LIVE VERIFIED` | `OWNER ACCEPTED` | `BLOCKED`

| # | Area | Status | Verified Evidence & Remaining Gap |
|---|---|---|---|
| 1 | **Engineering & HERMES→ECC Queue (G11)** | `IMPLEMENTED` / `TESTED` | `sql/048_ecc_engineering_queue.sql`, `src/forge/eccEngineeringQueue.js`, `src/forge/postgresEccQueueRepository.js`, `src/api/eccQueueRouter.js` (`/api/ecc`), `tests/eccEngineeringQueue.test.js`. Owner-reserved approvals & verified-evidence closure enforced. Live PG15 test pending. |
| 2 | **Database** | `IMPLEMENTED` / `BLOCKED` | 50 append-only migrations (`001`–`050`) + rollbacks + `applicationBoot.integration.js` updated to `050_seed_50_directors.sql`. Live PG15 server absent in sandbox. |
| 3 | **Cloud Deployment (G12)** | `BLOCKED (OWNER)` | Express runtime (`server.js`) & Vite build ready; managed cloud hosting, PG15, object storage, and 24/7 worker host require `OWNER-GATE-01`. |
| 4 | **Workers** | `IMPLEMENTED` / `TESTED` | Durable queue, leases, retries, DLQ, checkpointed `workerRuntime` (`sql/045`, `sql/046`) unit/contract tested. Multi-hour cloud burn-in pending deployment. |
| 5 | **Directors & Isolation** | `IMPLEMENTED` / `TESTED` | 50 unique seeded Directors (`sql/002`, `018`, `034`, `050`; niches left open for Owner), 50-Director cap, RLS (`sql/038`–`040`), per-Director charters/memories/schedules (`sql/029`), per-Director commercial/ledger isolation (`sql/049`). |
| 6 | **Animation, Audio & QC (M1–M5)** | `IMPLEMENTED` / `TESTED` / `BLOCKED` | `media:smoke` passes longform + 2 content Reels + 9:16 brand Reel + negative `QC_DURATION_OUT_OF_RANGE`. Full 30m/50m cloud burn-in (`G13`), music/SFX rights contract (`G8`), and dubbing (`G9`) remain open. |
| 7 | **Publishing & 5h Gate (G1, G16)** | `IMPLEMENTED` / `BLOCKED` | Official platform adapters (`youtube`, `meta`, `snapchat`, `bilibili`), `sql/047` 5-platform tables, 5h HERMES deadline worker (`sql/043`). Live OAuth credentials (`OWNER-GATE-02`) & full `loadPublishingEvidence` DB check sources pending. |
| 8 | **Analytics & Learning** | `IMPLEMENTED` / `BLOCKED` | `AnalyticsService`, `PostgresAnalyticsRepository`, `officialApiCollector.js`. Missing Owner Console `AnalyticsScreen`, live tokens, & HERMES analytics learning loop. |
| 9 | **Commercial Operations & 9-Class P&L (G2)** | `IMPLEMENTED` / `TESTED` | `sql/049_commercial_ledger.sql`, `src/commercial/commercialLedger.js`, `src/commercial/postgresCommercialRepository.js`, `src/api/commercialRouter.js` (`/api/commercial`), `tests/commercialLedger.test.js`. Strictly separates 9 §11.3 classes & excludes estimates from P&L. |
| 10 | **Owner Control Console** | `INTEGRATED` (Offline) | Canonical Day 2 React console (`src/api/ownerConsoleApi.js`, `src/store/useProductionStore.ts`), live `vite` build, `tests/ownerConsoleApiWiring.test.js` repaired & passing. |

---

## 3. Executed Backlog Log (This Cycle)

| Task ID | Description | Status |
|---|---|---|
| `STPH-PHASE1-TEST-FIX` | Repaired `tests/ownerConsoleApiWiring.test.js` for canonical Day 2 Owner Console API client/store wiring (`6/6` pass). | `DONE` |
| `STPH-G11` | Implemented HERMES → ECC durable engineering request queue (`sql/048`, domain validator, PG repo, `/api/ecc` router, unit/HTTP tests, `docs/ECC_ENGINEERING_QUEUE.md`). | `DONE (OFFLINE)` |
| `STPH-G2` | Implemented Commercial Operations & 9-Class Financial Ledger (`sql/049`, domain rules, PG repo, `/api/commercial` router, unit/HTTP tests, `docs/COMMERCIAL_OPERATIONS.md`). | `DONE (OFFLINE)` |
| `OWNER-GATE-01` | Managed cloud hosting + PostgreSQL 15+ + `espeak-ng` + object storage + Vault/KMS (requires Owner decision if any paid service). | `BLOCKED (OWNER)` |
| `OWNER-GATE-02` | Official provider & OAuth app credentials (YouTube, Meta, Snapchat, Bilibili) per Rule 16. | `BLOCKED (OWNER)` |
