# Export Preparation Changes (`CHANGES.md`)

> **Important Workspace & Readiness Note:**
> - `app/**` does **not** exist on `main` (it was deleted in commit `d1ab23c` when migrating the web console to React and Vite); all edits, verification, and checksums apply to `/app/applet`. A missing `.git` directory in an exported workspace is expected; compare this export against `main` (`f91a94b` or successor repair PR).
> - This document records workspace-level fixes and export preparation only. **Nothing in this workspace claims live social publishing, connected external accounts, or production readiness.**

---

## 1. Summary of Implemented Fixes

1. **`pol-default-publishing` & Live-Publishing Safeguards (Fail-Closed Default):**
   - `permitsLivePublishing` defaults to `false` everywhere (`src/publishing/publishingApprovalRepository.js`, `src/publishing/demoPublishingApprovalRepository.js`, `src/api/publishingApprovalRouter.js`, `src/catalog/server.js`).
   - `src/catalog/server.js` (`submitReleaseToApprovalQueue`) reads `pol-default-publishing` via `getPolicy(...)` without auto-creating or auto-reactivating it, attaching `delegatedPolicyId` only when the policy is active, unexpired, and explicitly has `permitsLivePublishing === true`.
   - `DemoPublishingApprovalRepository.ensureDefaultPolicy()` creates `pol-default-publishing` only with `permitsLivePublishing: false` if missing, and never reactivates an inactive or revoked policy.
   - Both `PostgresPublishingApprovalRepository.registerPolicy()` and `DemoPublishingApprovalRepository.registerPolicy()` require `explicitOwnerAction === true` when `permitsLivePublishing === true` (`OWNER_EXPLICIT_ACTION_REQUIRED`, HTTP `403`) and require both `explicitOwnerAction === true` and `reactivate === true` to reactivate a revoked or inactive policy (`POLICY_REACTIVATION_FORBIDDEN`, HTTP `403`).
   - `POST /api/publishing-approvals/policies` sets `explicitOwnerAction: true`, defaults `permitsLivePublishing` to `false` (`body.permitsLivePublishing === true`), and passes `reactivate: body.reactivate === true`.

2. **5-Hour Timeout Transition (`ESCALATED_PAUSED` Non-Terminal State):**
   - Added `APPROVAL_STATUS.ESCALATED_PAUSED = "ESCALATED_PAUSED"` (explicitly excluded from `TERMINAL`) in `src/publishing/publishingApprovalRepository.js` and added `"ESCALATED_PAUSED"` to `WAITING_APPROVAL_STATUSES` in `src/analytics/evidenceDashboardAnalytics.js`.
   - When the 5-hour Owner window elapses without an active delegated policy permitting execution, `evaluateDelegatedPublishingDecision`, `HermesPublishingTimeoutEngine`, `PostgresPublishingApprovalRepository.finalizeHermesDecision`, `DemoPublishingApprovalRepository.finalizeHermesDecision`, and `PublishingApprovalDeadlineWorker` transition the request to decision `"ESCALATE_PAUSE"` / status `"ESCALATED_PAUSED"` (`publishingAuthorized: false`), keeping the request open for a subsequent explicit Owner decision (`OWNER_APPROVED`, terminal `OWNER_REJECTED`, or `CHANGES_REQUESTED`).
   - Only an explicit Owner rejection (`OWNER_REJECTED`) or HERMES rejection with an active delegated policy whose mandatory checks failed (`HERMES_REJECTED`) is terminal.

3. **Canonical Destination Deduplication (`youtube_shorts` vs Legacy `shorts`):**
   - Removed `'shorts'` from canonical destination lists (`DISTRIBUTION_DESTINATIONS` in `src/publishing/distributionProfileService.js` now directly aliases `PUBLISHING_DESTINATIONS` with 6 destinations: `instagram`, `facebook`, `bilibili`, `youtube`, `youtube_shorts`, `snapchat`).
   - Normalized `'shorts'` -> `'youtube_shorts'` in `PostgresDistributionProfileRepository` (`listProfiles`, `transitionProfile`, `applyCredentialLifecycle` via `normalizePlatformKey`), plus lookup fallback merging legacy `'shorts'` rows into `'youtube_shorts'`.
   - Consolidated SQL migrations (`sql/048_*`, `sql/049_*`) define CHECK constraints solely for the 6 canonical destinations without `'shorts'` and backfill any legacy `'shorts'` rows in `director_distribution_profiles` to `'youtube_shorts'`.

4. **Director Chat Secret Redaction & Rule 15 Codename Scrubbing Before Gemini:**
   - Expanded `redactSecrets()` in `src/communication/directorCommunicationService.js` to redact Google API keys (`AIza...`), query tokens (`?key=`, `api_key=`, `token=`), `Bearer` tokens, opaque secret locators (`vault://...`, `opaque://...`), and provider tokens (`ghp_`, `sk_live_`, `sk_test_`, `sk-`, `xoxb-`, etc.).
   - Added `sanitizeDirectorChatText()` and `sanitizeCharterContext()` using `ALL_50_INTERNAL_NAMES` (`src/fleet/directorBrainTemplate.js`) word-boundary regex scrubbing before outbound Gemini REST requests in both `DirectorCommunicationService._executeOwnerMessage` and `createGeminiDirectorProvider.generateReply` (`charter`, `systemInstruction`, `history`, and `message`, as well as inbound model reply cleanup).

5. **SQL Migration Consolidation (`048`–`055` -> `048`–`049`) + Rollbacks + Unnumbered Deferred Folder:**
   - Replaced redundant/interleaved migrations `048`–`055` with a minimal 2-migration sequence (`sql/048_six_destinations_and_director_brain.sql` and `sql/049_distribution_profiles_and_shared_quotas.sql`) with no constraint created-then-dropped and no seeds later overwritten, plus matching rollbacks in `sql/rollback/`.
   - Preserved deferred subsystem migrations in unnumbered `docs/deferred-migrations/` (`ecc_engineering_queue.sql`, `ecc_engineering_queue_rollback.sql`, `commercial_ledger.sql`, `commercial_ledger_rollback.sql`, `production_cost_telemetry.sql`, `character_world_continuity.sql`, `telemetry_bandwidth_and_cloud_watchdog.sql`, and `README.md`).

---

## 2. File Inventory

### Added Files
- `sql/048_six_destinations_and_director_brain.sql`
- `sql/rollback/048_six_destinations_and_director_brain_rollback.sql`
- `sql/049_distribution_profiles_and_shared_quotas.sql`
- `sql/rollback/049_distribution_profiles_and_shared_quotas_rollback.sql`
- `docs/deferred-migrations/README.md`
- `docs/deferred-migrations/ecc_engineering_queue.sql`
- `docs/deferred-migrations/ecc_engineering_queue_rollback.sql`
- `docs/deferred-migrations/commercial_ledger.sql`
- `docs/deferred-migrations/commercial_ledger_rollback.sql`
- `docs/deferred-migrations/production_cost_telemetry.sql`
- `docs/deferred-migrations/production_cost_telemetry_rollback.sql`
- `docs/deferred-migrations/character_world_continuity.sql`
- `docs/deferred-migrations/character_world_continuity_rollback.sql`
- `docs/deferred-migrations/telemetry_bandwidth_and_cloud_watchdog.sql`
- `docs/deferred-migrations/telemetry_bandwidth_and_cloud_watchdog_rollback.sql`
- `tests/exportHardeningAndFixes.test.js`
- `CHANGES.md`
- `MANIFEST.sha256`

### Modified Files
- `.github/workflows/ci.yml` (`push` events compare `${{ github.event.before }}..${{ github.sha }}` instead of `origin/main..github.sha`)
- `.github/scripts/territory-guard.mjs` (`parseApprovedDeletions` unwraps `{ schemaVersion, entries }` wrapper format)
- `automation/territory/approved-deletions.json` (documented deletion approval entries for `sql/050_seed_50_directors.sql` and `sql/rollback/050_seed_50_directors_rollback.sql` per `docs/TERRITORY_GUARD.md`)
- `ROADMAP.md` (re-baselined offline completion note; live gates remain open)
- `src/publishing/publishingApprovalRepository.js`
- `src/publishing/demoPublishingApprovalRepository.js`
- `src/publishing/hermesDelegatedPublishingDecision.js`
- `src/publishing/hermesPublishingTimeout.js`
- `src/publishing/publishingApprovalDeadlineWorker.js`
- `src/api/publishingApprovalRouter.js`
- `src/catalog/server.js`
- `src/analytics/evidenceDashboardAnalytics.js`
- `src/publishing/distributionProfileService.js`
- `src/publishing/postgresDistributionProfileRepository.js`
- `src/communication/directorCommunicationService.js`
- `tests/territoryGuard.test.js`
- `tests/studioProductionWorkflow.test.js`
- `tests/publishingApprovalPolicy.test.js`
- `tests/hermesPublishingTimeout.test.js`
- `tests/hermesPublishingApproval.integration.js`
- `tests/sixDestinationsAndDirectorBrain.test.js`
- `tests/directorsRegistry50.test.js`

### Consolidated / Moved / Intentionally Left Out of Active `sql/`
- Removed from active `sql/` and consolidated into `sql/048` & `sql/049`:
  - `sql/050_seed_50_directors.sql` (+ `sql/rollback/050_seed_50_directors_rollback.sql`) — Director seed (`agent-22..agent-44`) folded into `sql/048`. *(Note: on `main` commit `f91a94b`, restoring `050` or recording approved entries in `automation/territory/approved-deletions.json` must be reconciled via PR in Git.)*
  - `sql/054_distribution_profiles_capabilities_and_shared_quotas.sql` — folded cleanly into `sql/049` with `'shorts'` eliminated from initial CHECK constraints.
  - `sql/055_six_destination_slots_and_director_brain.sql` — destination widening, Director brain table, approval status expansion (`ESCALATED_PAUSED`/`ESCALATE_PAUSE`), and 50x6 unconfigured slots folded into `sql/048`.
- Deferred from active `sql/` and relocated unnumbered into `docs/deferred-migrations/` with matching rollback scripts for all five (not needed for the first JARVIS episode or 6-destination rollout; Owner assigns `sql/` numbers upon promotion):
  - `sql/048_ecc_engineering_queue.sql` (+ `sql/rollback/048_ecc_engineering_queue_rollback.sql`) -> `docs/deferred-migrations/ecc_engineering_queue.sql` (+ `ecc_engineering_queue_rollback.sql`)
  - `sql/049_commercial_ledger.sql` (+ `sql/rollback/049_commercial_ledger_rollback.sql`) -> `docs/deferred-migrations/commercial_ledger.sql` (+ `commercial_ledger_rollback.sql`)
  - `sql/051_production_cost_telemetry.sql` -> `docs/deferred-migrations/production_cost_telemetry.sql` (+ `production_cost_telemetry_rollback.sql`)
  - `sql/052_character_world_continuity.sql` -> `docs/deferred-migrations/character_world_continuity.sql` (+ `character_world_continuity_rollback.sql`)
  - `sql/053_telemetry_bandwidth_and_cloud_watchdog.sql` -> `docs/deferred-migrations/telemetry_bandwidth_and_cloud_watchdog.sql` (+ `telemetry_bandwidth_and_cloud_watchdog_rollback.sql`)
- Left untouched:
  - `sql/001` through `sql/047` (strictly immutable per contract rule R1).
  - `app/**` does not exist on `main` (deleted in commit `d1ab23c`).

---

## 3. Conflicting Existing Tests Updated

Several pre-existing tests conflicted directly with the requested behavior changes and were updated accordingly:

1. `tests/studioProductionWorkflow.test.js`: Previously expected simulated 5-hour expiry to attach `pol-default-publishing` automatically and terminate as `HERMES_REJECTED`. Updated to assert `delegatedPolicyId === null`, transition to non-terminal `ESCALATED_PAUSED` (`hermesDecision === "ESCALATE_PAUSE"`), and confirm the Owner can still explicitly `APPROVE` afterwards.
2. `tests/publishingApprovalPolicy.test.js`: Previously expected `"REJECT"` when `policy` was `null`, revoked, or version-mismatched after 5h. Updated to assert `"ESCALATE_PAUSE"` while keeping check-failure rejection tests (`"REJECT"`) intact.
3. `tests/hermesPublishingTimeout.test.js`: Previously expected `"REJECT"` / `"HERMES_DELEGATED_REJECTED"` when 5h elapsed without an active delegated policy. Updated to assert `"ESCALATE_PAUSE"` / `"ESCALATED_PAUSED"` and non-terminal late Owner approval.
4. `tests/hermesPublishingApproval.integration.js`: Updated `registerPolicy` setup to pass `{ permitsLivePublishing: true, explicitOwnerAction: true }` and updated Tests G & L (missing/revoked policy after 5h) from `HERMES_REJECTED` to `ESCALATED_PAUSED` (`escalatedPaused: 1`). *(Skipped in this sandbox because `POSTGRES_TEST_URL` / `DATABASE_URL` is unset.)*
5. `tests/sixDestinationsAndDirectorBrain.test.js`: Previously read `sql/055_six_destination_slots_and_director_brain.sql`. Updated to verify consolidated `sql/048_six_destinations_and_director_brain.sql` and `sql/049_distribution_profiles_and_shared_quotas.sql`.
6. `tests/directorsRegistry50.test.js`: Previously asserted `res.appliedCount >= 50`. Consolidated `sql/001`–`sql/049` contains `49` migrations, so the lower bound was updated to `>= 49` while preserving exact equality with the active `sql/` count.

---

## 4. Option A Cloud Deployment Readiness Hardening (Post-Merge Sync)

1. **`docker-compose.yml` & `.env.example`:**
   - Bound `control-plane` host port safely via `${STPH_BIND_HOST:-127.0.0.1}:${PORT:-3000}:3000` (and MinIO ports `9000`/`9001` to `127.0.0.1`) so TLS reverse proxies (Caddy, Cloudflare Tunnel, or Tailscale) front port `3000` instead of exposing raw HTTP on `0.0.0.0`.
   - Passed `BOOTSTRAP_OWNER_EMAIL`, `BOOTSTRAP_OWNER_PASSWORD`, `STPH_SECRET_MANAGER_VAULT_TOKEN`, `STPH_REQUIRE_SECRET_MANAGER`, `STPH_ALLOW_INTERNAL_HTTP`, `STPH_OBJECT_STORAGE_PREFIX`, and `STPH_OBJECT_STORAGE_FORCE_PATH_STYLE` cleanly into runtime containers.
   - Added optional persistent HashiCorp Vault service (`vault` using multi-arch `hashicorp/vault:1.18`, `profiles: ["vault"]`, `127.0.0.1:8200`, `stph_vault_data` volume, memory cap, and log rotation).
2. **Internal Compose Vault DNS Opt-In (`src/credentials/vaultSecretManagerAdapter.js`, `src/credentials/oauthSecretManagerAdapter.js`):**
   - Aligned Vault address validation with `envContract.js` R3 rules: single-label internal Compose DNS hosts (e.g. `vault:8200`) are accepted over HTTP strictly when `STPH_ALLOW_INTERNAL_HTTP=1`, while external/dotted HTTP hosts and un-opted configurations continue to fail closed.
3. **Runbook & State Alignment (`docs/deployment/CLOUD_RUNTIME_G12.md`, `docs/EXECUTION_STATE.md`):**
   - Fixed `cloud_watchdog_heartbeats` SQL queries (`instance_id`, `control_plane_ready`, `database_healthy`, `object_storage_status`, `reclaimed_job_leases`, `recovered_director_tasks`, `stalled_jobs_detected`, `dead_letter_jobs_detected`, `checked_at`) and updated migration references to active `sql/001`–`sql/049` + deferred telemetry/watchdog promotions.
   - Added regression coverage in `tests/cloudRuntimeG12.test.js`.
