# STPH JARVIS — Deploy, OAuth Prep & Daily Plan
## 22–27 December 2026

**Owner:** Shubham
**Director in scope:** JARVIS only (Slot 01) — Midnight Horror Studios
**Format locked:** Hindi / Hinglish horror-thriller-suspense, Indian Shinkai Horror Style, **3 episodes/week Mon/Wed/Fri, 15–30 min each (~20 min target) + 2 Shorts/Reels + 1 brand/affiliate Reel per episode**
**Hard rules for this window:**

1. **Zero-cost hard rule** — no paid AI model, cloud, GPU rental, subscription, or credits. Any step that asks for payment stops and is reported to the Owner.
2. **JARVIS only** — the other 49 Directors stay registered/reserved. No new accounts or production for them until JARVIS proves earning and the Owner says so.
3. **No publishing, no spending, no new signups in the Owner's name, no OAuth completion, no secrets in chat/code** without explicit Owner approval for that exact step.
4. **Wait for the 27 Dec 2026 Muse AI-video-limit probe** before Episode 1 proof production at full bar. The week 22–27 Dec is for building the complete AI Director + team, deploy preparation, and OAuth preparation — not for rushing a below-bar episode.
5. **Owner approval before publish, always.** Private upload → Owner review → publish with receipt. Nothing goes public on automation alone.

---

## 1. Where JARVIS actually stands (honest baseline, 21 Dec 2026 night)

Distinguish three states throughout this plan — never blur them:

| State | Meaning |
|---|---|
| **Local / demo** | Runs or is proven only on this machine / in a test. Not reachable 24×7. |
| **Configured** | Accounts exist, config/code is wired, tests pass — but not yet running live end-to-end. |
| **Live** | Running on cloud, reachable, producing/publishing real output with receipts. |

Current position:

- **Local / demo:** JARVIS pilot, Episode 1 production package (~20-min script, shot list, Shorts, brand Reel template), multi-model provider stack with quota/health failover and licence gates, HERMES expanded role + 4-hour rule, Director replica team encoding (19 departments + 9 worker roles, isolation) for all slots, Indian Shinkai Horror Style as single-source config.
- **Configured:** Google Flow (hero provider, proof clip PASS — lip sync/expression/emotion in Indian Shinkai Horror style confirmed by Owner), Firefly account, Kling account (test-only), Hugging Face `SamSmiith007` / Mid Night Studio (live-verified account), Neon Postgres Singapore (live-verified), Cloudflare account (R2 deliberately skipped), GitHub repo with 11 hardened workflow files landed (H3/H4 closed), branch protection / Actions read-only reported done by Owner.
- **Not live yet:** 0 live worker daemons (heartbeats stale — not faked), no cloud 24×7 runtime, no social OAuth connected to STPH, no episode published, revenue ₹0.
- **Readiness estimate (21 Dec):** JARVIS ~58–63%, complete House ~40–44%. These numbers only move when a gate below is verifiably closed — not when a document is written.

Provider reality check (drives the whole plan):

| Provider | State | Role allowed |
|---|---|---|
| Google Flow | 50 credits/day, 12 credits/clip ≈ 4 clips/day hero bank; 4s clips; free-tier watermark in India; commercial rights not explicit | **Hero proof / private bank only** until terms verified. Not yet cleared for monetized episodes. |
| Adobe Firefly | Account created, credits exhausted after one 8s clip; dialogue/lip sync unproven | Parked until credits reset; retest lip sync then. |
| Kling | 6 credits left, 60 credits/clip, ~2h wait, watermark, no commercial use | **Test-only.** Never in a monetized episode. |
| Dreamina | Unavailable in India | Excluded. |
| Muse video generation | Weekly limit exhausted; capacity expected to start freeing ~27 Dec | **27 Dec probe** is the decision point for true animated acting/lip sync at scale. |
| Open-source image-to-video (Wan 2.2 → LTX → HunyuanVideo 1.5 → CogVideoX1.5 → SVD/Wan2.1) | Configured locally, tests pass, never run on GPU/cloud | Fallback chain only; needs a free GPU route that respects zero-cost (see §2). Local 2D rig is **disabled/closed** — Owner rejected rig quality; do not reintroduce. |

---

## 2. Deploy architecture (zero-cost cloud)

Oracle Cloud signup failed and Cloudflare R2 was skipped by the Owner (card-for-overage). The replacement stack is:

```
                        ┌─────────────────────────────────────────┐
   Owner (Shubham) ───► │  Approval gates (publish, spend,        │
                        │  signup, OAuth, brand deals, activation)│
                        └──────────────┬──────────────────────────┘
                                       │ approve / reject
┌──────────────────┐   schedule    ┌───▼────────────────────────────┐
│ GitHub Actions   │──────────────►│  HERMES (operations)           │
│ (cron, CI,       │   dispatch    │  research, queue, captions,    │
│  AutoDev, QC)    │               │  comments, 4-hour rule scope   │
└──────────────────┘               └───┬────────────────────────────┘
                                       │ jobs
┌──────────────────┐               ┌───▼────────────────────────────┐
│ Cloudflare       │◄── webhooks ──│  JARVIS Director + team        │
│ Workers          │   / triggers  │  (HF Spaces CPU runtime)       │
│ (edge triggers,  │               │  script → image → animation →  │
│  status, relay)  │               │  voice → BGM/SFX → subtitles → │
└──────────────────┘               │  QC scorecard                  │
                                   └───┬──────────────┬─────────────┘
                                       │ state        │ assets
                              ┌────────▼───────┐  ┌───▼─────────────────┐
                              │ Neon Postgres  │  │ GitHub (code/config)│
                              │ (Singapore)    │  │ Google Drive (media)│
                              │ queue, metadata│  │ Local (working set) │
                              └────────────────┘  └─────────────────────┘
```

### 2.1 Component roles

**Hugging Face Spaces (CPU) — JARVIS runtime home**
- Account: `SamSmiith007`, Space: Mid Night Studio (live-verified).
- Role: always-on-ish host for the JARVIS Director service + team workers that are CPU-feasible: orchestration, script/QC logic, subtitle generation, metadata, status API, chat window per Director (JARVIS first).
- Limits to respect: free CPU Space can sleep/restart; no free GPU assumption. Heavy video generation does **not** run here — it is dispatched to provider APIs (Flow/Firefly/Muse probe) or queued. Design workers to be restart-safe: all durable state in Neon, all assets in Drive/GitHub, nothing important only on Space disk.
- Keep-alive: Cloudflare Worker ping on a schedule (see below) + health endpoint reporting real heartbeat. If the Space sleeps, the dashboard must say so honestly — never fake a heartbeat.

**GitHub Actions — scheduler + CI + batch jobs**
- Role: cron triggers (morning briefing data, queue sweeps, QC runs, Shorts-bank generation), CI on every PR, AutoDev hardened workflows (already landed), render/QC batch steps that fit free runner minutes.
- Limits: free minutes are finite — batch jobs must be short, cached, and quota-aware; no long renders on Actions. Actions stays read-only by default per Owner's Step 2 settings; any write token is a named Owner gate.
- Every scheduled job logs to Neon so a missed run is visible, not silent.

**Cloudflare Workers — edge triggers, relay, status**
- Role: lightweight always-on edge layer — webhook receiver (provider callbacks, future platform callbacks), cron ping to HF Space, public status/health relay, queue nudges. Free tier only.
- **R2 remains skipped.** No card on file, no overage risk. If a future step "needs R2", it stops and goes to the Owner instead.
- No secrets in Worker code; bindings/secrets only via the secure vault flow (§3).

**Neon Postgres (Singapore) — system of record**
- Role: job queue, episode/shot metadata, provider quota + health, QC scorecards, approval log, publish receipts, revenue log (currently ₹0), HERMES decision log (4-hour rule actions).
- Live-verified project exists. Connection string enters only via secure vault card — never pasted in chat, never committed.
- Design rule: if Neon is unreachable, workers pause and report; they do not invent state locally.

**Storage split (no R2, no paid bucket)**
- **GitHub:** code, config, prompts/style config, scripts (text), manifests. No large media in git.
- **Google Drive:** episode media masters, hero clip bank, Shorts/Reels exports, thumbnails. Folder convention per episode: `JARVIS/Ep<NN>-<slug>/{script,shots,audio,exports,shorts,brand-reel,qc}`.
- **Local (this machine):** working set, render intermediates, proof packages. Anything that must survive is copied to Drive + indexed in Neon; local-only = not backed up, and the plan treats it that way.
- Every asset gets a Neon row (path, checksum, provider, licence status, episode, shot) so licence gates (§6) are enforceable, not aspirational.

### 2.2 Data flow for one episode (target, once live)

1. HERMES research brief → JARVIS script (Hindi/Hinglish) → Owner script approval gate for Episode 1 / first main episode.
2. Shot list → image generation (style config injected) → animation dispatch: Flow hero shots (banked) + Muse video (post-27 Dec probe decision) + licence-cleared fallbacks only.
3. Hindi voice (narrator + distinct emotional character voices) → BGM (sparse: bansuri + tabla + low drone + distant temple bell + rain; no repetitive beat) → SFX → subtitles.
4. Assembly → QC scorecard (lip sync, voice emotion, BGM, sync, style, licence check per asset) → **self-check before Owner sees it** ("verify yourself first, then send me after resolving all issues").
5. Private upload → Owner approval → publish Mon/Wed/Fri slot → receipt + metrics logged in Neon → 2 Shorts + 1 brand Reel scheduled Tue/Thu/Sat production rhythm, Sun buffer.

### 2.3 What "deployed" must prove (no paper launches)

- HF Space responds on its health endpoint from outside, with a real timestamped heartbeat in Neon.
- A test job inserted in Neon is picked up, processed, and completed by the cloud worker — with logs — without this local machine being involved.
- GitHub Actions cron fires on schedule and writes its run record to Neon.
- Cloudflare Worker ping + webhook test round-trips and is logged.
- Kill/restart test: Space restarts, worker resumes from Neon state, no job lost or duplicated.
- Until all five pass, status stays **"configured, not live"** in every report.

---

## 3. Exact Owner gates

Nothing in the left column happens without the Owner's explicit approval for that step. HERMES's 4-hour rule covers only pre-approved reversible scope (schedule/captions/comments/research/queue/thumbnail-title/Shorts timing, logged + notified) — it never covers these gates.

| # | Gate | What the Owner does | What stays blocked until then |
|---|---|---|---|
| G1 | **Vault secret entry** | Enter Neon connection string + HF token via the secure vault card only (never chat, never code) | Cloud workers cannot connect to Neon/HF as services; deploy stays configured-not-live |
| G2 | **STPH owner account claim + MFA** | Claim the real owner account, enable MFA | No production credentials issued to any worker |
| G3 | **Social OAuth (each platform separately)** | Approve/complete YouTube, Instagram, Facebook OAuth connect (§4) | No automated upload, scheduling, comment, or analytics access on that platform |
| G4 | **Episode 1 script + final cut approval** | Review and approve script, then private-upload cut | No publish of Episode 1 (or any first main episode) |
| G5 | **Any spending** | Explicitly change the zero-cost rule for a named item | Everything paid stays off; a payment prompt = stop + report |
| G6 | **Any new signup in Owner's name** | Approve the named service first | No new accounts created by the agent |
| G7 | **Brand/affiliate deal acceptance** | Approve product, terms, disclosure wording | Brand Reel stays a template; nothing promoted |
| G8 | **Director activation (AI NEWS next)** | Approve after JARVIS proof/earning, 1–3 week gaps | Other 49 Directors remain reserved, no accounts/production |
| G9 | **Licence-risk acceptance** | Decide on Flow watermark/commercial-rights ambiguity (§6) | Flow clips stay proof/private-bank only, out of monetized episodes |
| G10 | **Deletions / destructive actions** | Approve the named deletion | Nothing deleted; recoverable trash preferred |
| G11 | **Firefly token hygiene (open)** | Confirm logout/login done to invalidate the `access_token` link pasted in chat on 21 Dec | Firefly treated as untrusted until confirmed; token never stored/used by agent |

Already-closed gates (for the record): GitHub Step 2 settings reported done by Owner 21 Dec (branch protection, AUTODEV_TOKEN deletion, Actions read-only — recorded on Owner confirmation, not independently readable via connector); 11 workflow files landed; Flow/Firefly/Kling/Neon/Cloudflare/HF signups done by Owner; R2 skip decided by Owner; rig route closed by Owner.

---

## 4. Social OAuth preparation checklist (prep only — no publish, no connect without G3)

Accounts that already exist (created by Owner 20 Dec 2026): YouTube channel `UC9xDQqcKk13_kS3oECHO_3Q` (Midnight Horror Studios), Instagram `@midnighthorrorstudios` (Creator), Facebook Page Midnight Horror Studios linked to Instagram (Page URL/username still to be provided). **None is OAuth-connected to STPH yet.** This week's job is to be ready to connect in one sitting when the Owner says go.

### 4.1 Common prep (all three platforms)

- [ ] Confirm the exact login identity for each account is the Owner's, with MFA enabled (authenticator app preferred over SMS).
- [ ] Confirm recovery email/phone are current and controlled by the Owner.
- [ ] Decide the single "STPH operator" identity model: Owner account owns everything; workers get scoped tokens only, never the Owner password.
- [ ] Prepare the vault entries (names only, values entered at connect time via secure card): `youtube_oauth`, `instagram_oauth`, `facebook_page_oauth`.
- [ ] Write the token-handling rules into config: refresh tokens in vault only, access tokens short-lived, revocation procedure documented, no token in logs/Neon plaintext/repo.
- [ ] Define least-privilege scopes per platform (below) — request upload/analytics/comment scopes only; never request broader account control.
- [ ] Prepare the publish safety defaults: uploads default to **private**, publish requires G4 approval record in Neon, every publish writes a receipt (platform, video/post ID, timestamp, approver).
- [ ] Prepare comment/moderation policy for HERMES (what it may reply/hide autonomously under the 4-hour rule vs. escalate).

### 4.2 YouTube (Midnight Horror Studios)

- [ ] Confirm channel is on a Google account the Owner controls; enable 2-Step Verification.
- [ ] Check channel status: no strikes, monetization eligibility path understood (watch hours/subscribers thresholds — revenue is ₹0 until then; do not promise otherwise).
- [ ] Prepare Google Cloud project plan (Owner-created at connect time): YouTube Data API v3 enabled, OAuth consent screen details drafted (app name, support email, privacy policy URL placeholder), quota understood (upload quota cost per video vs. daily quota — plan Mon/Wed/Fri + Shorts within quota).
- [ ] Draft scopes: upload + read analytics + comment management; nothing else.
- [ ] Prepare upload metadata templates: title/description/tags in Hindi/Hinglish, chapters, end-screen plan, thumbnail spec (Indian Shinkai Horror palette), made-for-kids declaration = No (horror), AI-content disclosure wording per YouTube policy.
- [ ] Prepare Shorts plan: vertical exports, `#Shorts`, linking to the parent episode.

### 4.3 Instagram (@midnighthorrorstudios, Creator)

- [ ] Confirm Creator account status and that it is linked to the Facebook Page (required for API publishing).
- [ ] Prepare Meta app plan (Owner-created at connect time): Instagram Graph API, permissions for content publishing + insights + comment management, app review requirements understood (some permissions need review — timeline risk noted in §6).
- [ ] Draft Reel specs: 9:16, captions, cover frame, audio licensing note (only original/licensed audio in brand Reels).
- [ ] Prepare bio/link-in-bio and highlights plan (Episodes, Shorts, About) — Owner approves wording before anything posts.

### 4.4 Facebook (Page: Midnight Horror Studios)

- [ ] Owner to provide Page URL/username (still pending) and confirm Page admin is the Owner with MFA.
- [ ] Confirm Page ↔ Instagram link is intact (needed for cross-posting and Graph API).
- [ ] Prepare Page permissions plan: publish/schedule, insights, comment moderation — Page-scoped token only, never personal-profile token.
- [ ] Draft cross-post policy: episode announcement + Reel mirror; no duplicate spam across platforms.

### 4.5 Connect-day runbook (when Owner opens G3 — not this week unless he says so)

1. Owner present, one platform at a time, starting with YouTube.
2. Create API project/app under Owner account → OAuth consent → connect via secure flow → token straight into vault.
3. Read-only verification first (channel/profile read, analytics read) → log result in Neon.
4. Private test upload (unlisted/private, then delete with G10 approval or keep as test) → receipt logged.
5. Only after all three platforms verify read-only + private-upload: mark OAuth **live**. Publishing still needs G4 per episode.

---

## 5. Daily progress plan — 22 to 27 December 2026

Rhythm anchors: **daily ~9 AM IST morning briefing** to the Owner; production/QC days Tue/Thu/Sat and publish days Mon/Wed/Fri apply once episodes are flowing — this week is build/prep, so no episode is promised for the 23/25 Dec slots. Flow hero bank is **optional** each day (only if Owner is available and wants to spend that day's ~4 clips; credits don't roll into an obligation).

### Tue 22 Dec — Deploy skeleton + briefing #1
- 9 AM IST: first morning briefing — baseline (§1), this plan, gates list (§3), one clear ask: vault entry (G1) timing.
- Build: HF Space service skeleton (health endpoint, worker loop reading Neon queue — against a test schema if G1 pending, clearly labelled), Cloudflare Worker ping/webhook relay draft, GitHub Actions cron definitions (briefing data, queue sweep, QC) in repo via PR for Owner merge.
- OAuth prep: §4.1 common checklist + YouTube metadata/disclosure templates drafted.
- Optional: Flow hero bank shots 2–4 for Episode 1 (Ghost / Nightfall Ward 7) if Owner runs Flow; log each clip's licence status as proof/private.
- End-of-day report: what is configured vs. live, honestly; no readiness % inflation.

### Wed 23 Dec — Queue, state, and restart-safety
- 9 AM briefing: yesterday's evidence, today's target, blockers.
- Build: Neon schema finalised (queue, assets+licence, QC, approvals, receipts, quota/health, HERMES log); worker claim/heartbeat/complete protocol; restart-resume test locally, then on Space if G1 done.
- HERMES team wiring: research brief format, caption/comment playbooks, 4-hour-rule logging — all in config/docs, no live platform access.
- OAuth prep: Instagram/Facebook Meta app plan + permission list; Page URL/username requested from Owner (single ask, in briefing).
- Optional: Flow bank (next ~4 clips) or Firefly credit-reset check + lip-sync retest if credits returned.

### Thu 24 Dec — QC scorecard + Shorts/brand-Reel pipeline (dry run)
- 9 AM briefing.
- Build: QC scorecard automation (lip sync, voice emotion, BGM sparsity, sync, style palette, per-asset licence gate) run against existing proof clips; Shorts cutter + caption burner dry run on proof material; brand Reel template wired to Owner-entered product details (no real product, no deal — G7 stays closed).
- Deploy: Actions cron → Neon run records verified; Cloudflare ping → Space heartbeat verified (or honestly reported as sleeping).
- OAuth prep: connect-day runbook (§4.5) finalised; vault entry names prepared.
- Optional: Flow bank.

### Fri 25 Dec — End-to-end dry run (private, no publish)
- 9 AM briefing. (Christmas Day — keep Owner asks to the briefing only; no gate pressure.)
- Dry run: one proof scene through the full chain — script → image → animation (banked Flow clip) → Hindi voice → BGM/SFX → subtitles → QC scorecard → private-export package in Drive layout + Neon records. This tests the **pipeline**, not a publishable episode, and is labelled as such.
- Failure drill: kill worker mid-job, confirm Neon-state resume; simulate provider quota exhaustion, confirm failover order and licence gate blocks test-only providers (Kling/Runway-free etc.) from a "monetized" job.
- Optional: Flow bank only if Owner initiates.

### Sat 26 Dec — Hardening + 27 Dec probe preparation
- 9 AM briefing.
- Fix dry-run findings; freeze config for probe day; write the probe script/checklist (below) so 27 Dec is execution, not improvisation.
- Readiness re-score against §7 criteria with evidence links; update the honest % only where a criterion flipped.
- OAuth prep: final checklist review; everything ready for a one-sitting connect when G3 opens.
- Optional: Flow bank — last pre-probe bank day; inventory the hero-clip bank (shots covered vs. Episode 1 shot list gaps).

### Sun 27 Dec — Muse AI-video-limit probe (decision day)
- 9 AM briefing: probe plan + decision options stated before running anything.
- **Probe:** attempt true animated video generation with lip sync / facial expression / emotion at the Owner's bar (Indian Shinkai Horror, character continuity, changing camera directions) on a Nightfall Ward 7 test scene. Record: success/limit still exhausted, clip length, quality vs. bar, quota consumed, watermark/licence status.
- **Decision fork (Owner decides, agent recommends with evidence):**
  - **Probe PASS at bar** → lock Muse video as a primary animation route; schedule Episode 1 proof production (script approval G4 → hero shots → assembly → QC → private upload → approval). Re-plan Mon/Wed/Fri start date from real clip throughput, not hope.
  - **Probe partial** (works but below bar / tiny quota) → hybrid plan: Muse + Flow hero bank + licence-cleared fallbacks; state exactly how many episodes/week that honestly supports.
  - **Probe FAIL / limit still exhausted** → report plainly, set next probe date, continue Director/team + deploy + OAuth prep; do **not** substitute slideshow/rig output and call it animation.
- Evening report: probe evidence, decision taken or pending, updated readiness, next week's plan.

---

## 6. Risks and licence gates

### 6.1 Licence gates (enforced in config + Neon asset records, not by memory)

| Source | Gate |
|---|---|
| Google Flow free tier | Watermark in India + commercial rights not explicit → **proof/private bank only** until Owner accepts risk (G9) or terms verified. Never silently in a monetized episode. |
| Kling free tier | Watermark, no commercial use → **test-only**, hard-blocked from monetized jobs. |
| Firefly | Check plan terms at credit reset; lip sync unproven → no hero dialogue shots until retested. Token hygiene G11 open. |
| Suno / Udio / ElevenLabs free tiers (and similar) | Non-commercial free tiers excluded from monetized episodes by existing licence gates; BGM/voice must come from commercial-safe or original sources. |
| Runway free | Watermark → draft/test only (already encoded). |
| Open-source models (Wan/LTX/Hunyuan/CogVideoX/SVD) | Per-model licence check recorded in Neon before first monetized use; "open-source" ≠ automatically commercial-safe. |
| Style references (Shinkai-inspired grammar, reels, Stree etc.) | Inspiration/grammar only — original art, characters, music, story. No copying footage, music, art, or plot. |
| Brand/affiliate content | Only Owner-approved products (G7), with platform-required ad disclosure; no undisclosed promotion. |
| AI-content disclosure | YouTube/Meta AI-generated-content disclosure applied per current platform policy on every upload. |

Enforcement rule: a job tagged `monetized` fails QC automatically if any asset's licence status is `test-only`, `proof-private`, or `unverified`. Downgrading a job's tag to dodge the gate requires Owner approval and is logged.

### 6.2 Risk register

| Risk | Impact | Mitigation in this plan |
|---|---|---|
| 27 Dec probe fails / limit persists | Episode 1 proof slips; Mon/Wed/Fri start unknown | Hybrid Flow-bank plan prepared; honest re-plan on 27 Dec; no below-bar substitute shipped |
| Flow commercial rights stay ambiguous | Hero clips unusable in monetized episodes | Bank labelled proof/private; G9 decision explicit; Muse probe is the cleaner route |
| Free-tier quotas (Flow ~4 clips/day, Actions minutes, HF CPU sleep) | Throughput far below 3×20-min episodes/week at first | Bank hero shots daily (optional), design restart-safe workers, state real throughput; scale claims only from measured output |
| HF Space sleeping / no free GPU | "24×7" is best-effort, not guaranteed | Cloudflare ping, Neon-state resume, honest heartbeat; never claim uptime not measured |
| Meta app review delays (Instagram/Facebook API) | OAuth connect ≠ instant publishing permission | Prep permission list early (§4.3–4.4); YouTube-first connect order |
| YouTube API quota | Uploads/day capped | Metadata/quota plan in §4.2; schedule within quota |
| Secret leakage (chat-pasted tokens) | Account compromise | Vault-only entry (G1), G11 token invalidation, no secrets in code/logs/Neon plaintext |
| Quality bar miss (slideshow feel, robotic voice, repetitive BGM, rig art) | Owner rejection, trust loss | Self-QC before Owner review; rig route closed; sparse BGM spec; "not satisfied" history treated as the bar |
| Scope creep to 50 Directors | JARVIS never proves earning | JARVIS-only rule; G8 activation gate; AI NEWS next only after proof |
| Zero-cost breach by accident (card prompt, overage) | Owner money spent against hard rule | R2 skipped, no card on file, payment prompt = stop + report (G5) |

---

## 7. Readiness criteria — local vs. configured vs. live

JARVIS is **"ready to produce"** now. JARVIS is **complete** only when all of the following are evidenced (Owner's criteria, 21 Dec):

1. One approved 15–30 min Episode 1 at full quality bar (true animation, lip sync, emotional Hindi voices, sparse BGM/SFX, Indian Shinkai Horror).
2. Three episodes in one week on Mon/Wed/Fri, each with 2 Shorts/Reels + 1 brand/affiliate Reel.
3. Private upload → Owner approval → published, with receipts, on the connected platforms.

Component readiness ladder (report each component at its true rung):

| Component | Local/demo | Configured | Live (evidence required) |
|---|---|---|---|
| Director + team (HERMES/ECC/departments) | Roles/prompts exist | Encoded in repo, tests green | Running on HF Space, processing Neon queue jobs unattended |
| Deploy (HF + Actions + Workers + Neon) | Local workers/tests | Accounts + config wired | §2.3 five proofs pass (health, cloud job, cron record, webhook round-trip, restart resume) |
| Animation pipeline | Proof clips (Flow PASS) | Provider stack + licence gates | Repeatable shot throughput measured; Episode 1 shots completed at bar |
| Voice/BGM/SFX/subtitles | Specs + templates | Providers wired with licence gates | Full-episode audio passing QC scorecard |
| Social publishing | Accounts exist | OAuth prep complete (§4) | OAuth connected (G3) + private test upload receipt + first approved publish receipt |
| Revenue | ₹0 | Affiliate/brand template ready | First rupee received and logged; monetization thresholds met |

**Reporting rule for 22–27 Dec:** every briefing states each component's rung and the evidence that put it there. A merged PR moves "configured"; only a running cloud proof moves "live"; only an Owner-approved published episode moves JARVIS toward "complete".

---

## 8. Summary for the Owner

- **This week builds the machine, not the episode:** deploy skeleton on HF Spaces CPU + GitHub Actions + Cloudflare Workers + Neon, storage on GitHub/Drive/local (R2 stays skipped), OAuth fully prepared but not connected, QC and Shorts/brand-Reel pipelines dry-run on proof material.
- **Two Owner decisions matter most:** vault secret entry (G1) to make deploy actually live, and the 27 Dec probe outcome to lock the animation route for Episode 1.
- **Nothing publishes, nothing is spent, no new signups, no secrets in chat** — every such step waits at its named gate.
- **Flow hero bank (~4 clips/day) is optional daily** and stays proof/private until the licence question (G9) is decided.
- **27 Dec is decision day:** probe evidence first, then an honest Episode 1 schedule based on measured throughput — or a plain statement of what is still blocked and the next probe date.

*Prepared 21 Dec 2026 for the 22–27 Dec 2026 window. No code or repo files were edited for this plan; no accounts were connected, no content published, and no money spent.*
