# ST Production House — Master Blueprint

**Version:** 2.4 · **Status:** CANONICAL · **Established:** 2026-11-27 · **Amended:** 2026-12-07
**Owner:** the single Owner of ST Production House
**Supersedes:** Master Blueprint v1 (2026-09), retained in Git history

> This document is the single canonical product, business, architecture and
> operational blueprint for ST Production House. Every future engineering,
> production, automation and commercial decision is measured against it.
> It is a specification, never a claim that a capability exists. Current
> implementation status is recorded separately in
> [§16](#16-implementation-status-audited-2026-11-27-corrected-2026-12-06).

---

## 0. Document control

### 0.1 What this document is

| Property | Value |
|---|---|
| Scope | Product vision, business model, executive organisation, authority, Director architecture, production lifecycle, cloud architecture, distribution, revenue, security, evidence, recovery, roadmap; free-first operations, independent Director media businesses and capacity acceptance (§19); the digital marketing and brand collaboration line (§20); per-Director publishing slots and the production-chart contract (§21) |
| Audience | Owner, ECC, HERMES, Directors, coding agents, human contributors |
| Authority | Canonical for product and business intent; subordinate to `AGENTS.md` on safety |
| Change control | Owner-only amendment, documented in §18 |

### 0.2 Precedence

When two sources disagree, the higher row wins:

| Rank | Source | Governs |
|---|---|---|
| 1 | `AGENTS.md` Rules 1–17 and R1–R9 | Safety, evidence, secrets, migrations, PR law |
| 2 | **This blueprint** | Product definition, organisation, authority, business model, phases |
| 3 | Domain contracts — `docs/SECURITY.md`, `docs/MERGE_PATH_CONTRACT.md`, `docs/TERRITORY_GUARD.md`, `docs/PUBLISHING_APPROVALS.md`, `docs/media/*`, `docs/publishing/*` | The mechanics of their own domain |
| 4 | `ROADMAP.md` | Engineering task execution order |
| 5 | Everything else | Supporting detail |

A domain contract may make a rule **stricter** than this blueprint; it may never
make it looser. Where an external engineering framework or industry default
conflicts with rows 1–3, the repository's own contract wins.

### 0.3 Status vocabulary

Every claim in this repository uses exactly these labels:

| Label | Means |
|---|---|
| **VERIFIED** | Executed and observed, with recorded output, receipt or artifact hash |
| **IMPLEMENTED (OFFLINE)** | Real code plus passing tests; no live provider, account or platform call |
| **CONTRACT-ONLY** | Adapter or contract exists; depends on owner-gated credentials or platform access |
| **DOCUMENTED ONLY** | Specified in prose; no enforcing code |
| **NOT BUILT** | No code, no schema, no contract |

"The blueprint describes it" is never evidence that "the repository implements it".

---

## 1. Product vision and mission

### 1.1 Definition

> **ST Production House is an Owner-controlled, cloud-native, AI-powered media
> and digital marketing company that operates multiple independent creative
> universes across multiple niches, languages and distribution platforms.**
>
> It runs two connected business lines (§2.5). **(1) Original multi-platform
> media production:** it researches opportunities, develops original intellectual
> property, creates animated content and distributes it. **(2) Digital marketing
> and brand collaboration:** it prepares and runs sponsored campaigns, brand
> collaborations, brand promotions, affiliate campaigns and licensing for those
> audiences. The two lines feed each other — audiences make brand work valuable,
> and brand income funds production — and each is governed by its own gates (§20).
>
> It operates continuously without depending on the Owner's computer or daily
> presence, subject to explicit financial, security, legal, platform and
> publishing policies.
>
> It operates continuously without depending on the Owner's computer or daily
> presence, subject to explicit financial, security, legal, platform and
> publishing policies.

### 1.2 Mission

Build a media company that produces original animated content at industrial
reliability, in several languages, under several independent brands, across
several platforms, and turns the audiences it earns into a second business line —
digital marketing and brand collaboration — while remaining fully owner-governed
and evidence-disciplined.

### 1.3 What ST is not

- Not a multi-channel YouTube automation tool. YouTube is one destination of five
  wired adapters and one of many possible platforms.
- Not a video generator. Generation is one stage of a nineteen-step lifecycle.
- Not an autonomous agent with unlimited authority. Every irreversible act is
  owner-reserved or policy-delegated.
- Not "24/7 operational" until an unattended cloud run has been observed and
  recorded. No document, schema, mock or placeholder makes that true.

### 1.4 Six design clauses

| # | Clause | Testable requirement |
|---|---|---|
| D1 | Owner-controlled | Every irreversible, financial, security or publishing action resolves to the Owner or to a versioned policy the Owner activated |
| D2 | Cloud-native | No production work executes inside the Owner's browser or local terminal |
| D3 | Autonomous | Work continues, resumes and recovers while the Owner is offline |
| D4 | Multiple independent universes | Directors share no pipeline, accounts, memory or publishing identity |
| D5 | Real media business | Output is original animated content, distributed on real platforms, with revenue measured from real records |
| D6 | Bounded authority | No AI executive can rewrite its own authority, exceed financial limits, or make irreversible decisions |

---

## 2. Business model

### 2.1 What the company produces

Animated long-form video, episodic series, documentaries, educational content,
entertainment formats, short-form media, promotional reels and platform-specific
versions — each attached to a Director's owned creative universe and brand.

### 2.2 How the company earns

Five engines, described fully in §11: platform monetisation, affiliate marketing,
brand collaborations, brand promotions and sponsorships, and intellectual
property licensing (with merchandise, digital products and other approved
opportunities as extensions).

### 2.3 Cost structure and financial discipline

| Constraint | Rule |
|---|---|
| Free capacity first | Approved free providers are used before any paid path |
| No paid overage | A quota ceiling produces an honest wait, never a silent charge |
| No unapproved spend | Subscriptions, paid tiers and financial commitments are Owner-reserved |
| Cost visibility | Provider cost and operating cost are recorded per production and reported |
| No revenue guarantees | Projected, modelled or view-derived income is never shown as revenue |

### 2.4 Unit of work and of business

- **Production unit:** one release (one episode, short or campaign asset) with an
  artifact hash, QC verdict and evidence chain.
- **Business unit:** one Director's universe — the smallest entity that carries its
  own brand, accounts, audience, commercial strategy and P&L.
- The company is the sum of its universes; the Owner is the only entity above them.

### 2.5 Two connected business lines

ST is one company with two lines of business, and they are deliberately coupled:

| Line | What it does | Primary evidence | Governing sections |
|---|---|---|---|
| **1. Original media production** | Researches, develops, produces and distributes original animated media across platforms and languages | Artifacts, QC verdicts, publishing receipts, platform records | §6–§10 |
| **2. Digital marketing and brand collaboration** | Sells sponsored, promotional, affiliate and licensed work to brands, using the audiences line 1 earns | Campaign records, disclosure evidence, delivered assets, brand reports, payment records | §11, §20 |

The coupling is directional and honest in both directions:

- **Audiences make brand work valuable.** A marketing proposal may cite only
  audited, platform-reported reach and engagement (§11.3, §20.3 stage 2). No
  audience claim is invented, projected or inferred from views.
- **Brand income funds production.** Received commercial income is recorded in the
  same financial model as production cost (§11.3), and it never becomes a licence
  to relax QC, the publishing gate (§4.5) or the free-first rule (§19.6).

The two lines are not two companies and do not create a second authority. Line 2 is
additional scope under the same Owner, the same executives (§3) and the same
reserved decisions (§4.3); §20 defines its roles, workflow, gates and risks.
Line 2 is **not operational**: no brand client, campaign, contract or payment
exists (§20.10).

---

## 3. Executive organisation

```
OWNER
 ├── ECC — Chief Engineering Executive
 │     accountable to the Owner for engineering
 └── HERMES — AI Managing Director
       accountable to the Owner for business and creative operations
       └── Independent AI Directors (one creative universe each)
```

ECC and HERMES are **peers**, not a hierarchy. Neither reports to the other.
Disagreement escalates to the Owner.

### 3.1 Owner

Ultimate authority. Reserved decisions (§4.3) are never delegated by silence,
convenience, or an agent's judgement.

In the marketing line (§20) the Owner is the only party who approves brand
outreach, signs contracts, accepts terms, handles money and issues invoices.
Those acts are reserved in substance even where §4.3 does not name them word for
word, because each one commits ST financially, legally or publicly.

### 3.2 ECC — Chief Engineering Executive

| Responsibility | Detail |
|---|---|
| Engineering strategy and architecture | Technical direction, standards, technology selection |
| Codebase governance and technical planning | Work decomposition, standards, review policy |
| AI coding agents and engineering automation | Assignment, harness, workspace, model routing, concurrency |
| Software development, review, QA | Implementation, review gates, test strategy |
| Security engineering and infrastructure | Secrets, access control, dependency and licence posture |
| Cloud architecture, DevOps, CI/CD | Runtimes, deployment, pipelines, environments |
| Reliability, observability, recovery | Monitoring, watchdogs, incident response, restore |
| Engineering evidence and risk reporting | Delivery evidence, technical risk, status to Owner |
| Marketing systems | Campaign tracking, disclosure checks and brand reporting systems (§20.2), as engineering work requested through the queue in §19.5 |

**ECC must not become the creative Managing Director.** ECC holds no creative,
audience, commercial or publishing authority, and cannot widen its own authority.

### 3.3 HERMES — AI Managing Director

| Responsibility | Detail |
|---|---|
| Company-wide operational coordination | What happens next, where, in what order |
| Creative strategy and production planning | Slate, formats, cadence |
| Director management and resource allocation | Assignment, capacity, priorities |
| Production scheduling and prioritisation | Per-Director schedules within declared limits |
| Quality and delivery coordination | QC acceptance, rework decisions |
| Audience and business performance | Performance review, learning |
| Commercial opportunity coordination | Campaigns, partnerships, sponsorships: finds opportunities, prepares proposals, coordinates campaigns and tracks deliverables (§20.2–§20.3) — drafting and research only, never contacting a real brand or accepting terms without Owner approval |
| Delegated operational decisions | Only inside an active, versioned Owner policy |
| Exception management and Owner reporting | Escalation, blocked work, incidents |

**HERMES must not override engineering security controls, hold credentials, or
change its own authority.** HERMES coordinates Directors; it must never turn
independent Directors into departments or workers in one shared pipeline.

### 3.4 Independent AI Directors

Each Director owns one creative universe: its niche, sub-niches, genres, themes,
languages, audience, creative identity, brand, characters, IP, story worlds,
continuity, production teams, workflows, publishing configuration, commercial
strategy and performance/financial records. See §5.

In the marketing line a Director **judges brand fit for its own universe** and
owns its campaign creative (§20.2, §20.5). Brand fit is a Directorial judgement,
not a house-wide setting, because a brand acceptable to one universe can damage
another.

### 3.5 Communication contracts between the two domains

| From → To | Contract |
|---|---|
| HERMES → ECC | **Requirement** (need, constraints, acceptance evidence). HERMES cannot dictate architecture |
| ECC → HERMES | **Capability** (delivered, verified, limits, cost, failure behaviour). ECC cannot dictate creative direction |
| Director → HERMES | Production decision request within the Director's charter |
| HERMES/Director → Owner | Escalation with options, risks, recommendation and deadline |
| Any → Owner | Reserved decision (§4.3), always explicit |

Rules: creative agents never receive engineering secrets or infrastructure
administration; engineering agents never receive publishing approvals or
platform credentials; on-call of the two domains is separated.

### 3.6 Naming reconciliation (open decision OD-1)

The canonical executive name is **ECC**. The existing control plane implements the
same seat under the internal name **FORGE** (`src/forge/**`, role string
"Chief Engineering Executive"). Until the rename decision is resolved by the Owner,
both names refer to one office, and no second authority may be created. This
reconciliation is recorded rather than silently "fixed", because renaming code is
an engineering change, not a documentation change.

---

## 4. Authority and governance

### 4.1 Routine autonomous decisions (HERMES)

Scheduling within declared limits · task assignment · retries within approved
limits · creative revisions inside an approved charter · quality rejection and
rework · rescheduling · safe recovery of failed jobs.

### 4.2 Policy-limited delegated decisions (HERMES)

Approved provider fallback · bounded resource reallocation · eligible publishing
or commercial operations — **only** inside an explicit, active, unexpired,
versioned Owner policy scoped to that decision class.

### 4.3 Owner-reserved decisions (never delegable)

| Reserved | Meaning |
|---|---|
| Company ownership and control | Who owns ST and its assets |
| Global policy and executive authority | Any change to §3 or §4 |
| Financial commitments beyond delegated limits | Spend, subscriptions, paid services |
| Security and account ownership | Credential transfers, account connections |
| Destruction of critical records or business data | Irreversible data loss |
| Changes to Owner approval requirements | Including this list |

Enforced category set (`src/forge/delegationEngine.js`):
`spend.above_limits`, `credentials.new_account_connection`,
`security.global_governance_change`, `data.destructive_deletion`,
`ownership.transfer`, `deploy.production`, `github.merge_outside_policy`.
Creating a delegation policy for any of these must fail closed.

### 4.4 Delayed Owner decisions

For any request requiring Owner attention:

1. Record the request, options, risks, recommendation and deadline durably.
2. Notify the Owner.
3. Start any response timer **only after notification delivery is confirmed**.
4. Honour the Owner's response — rejection is terminal for that request.
5. **Never interpret silence alone as approval.**
6. After timeout, act only if an active policy explicitly delegates that exact
   decision.
7. Otherwise pause, use a safe alternative, or escalate.

**The five-hour window for eligible publishing requests is confirmed in the
current approved specification** (`OWNER_APPROVAL_WINDOW_MS = 5 * 60 * 60 * 1000`,
`src/publishing/hermesPublishingTimeout.js`), with the durable deadline worker and
the delegated-decision record in `src/publishing/`).

### 4.5 The publishing gate (Rule 7)

Publishing requires all of:

- Valid Owner approval, or valid explicitly delegated authority under an active policy.
- Mandatory technical and creative QC verdicts.
- Copyright, licensing and rights checks.
- Privacy, safety and disclosure checks.
- Durable evidence.
- Binding to the exact artifact hash, destination, caption, affiliate links and disclosure.
- Revalidation of every binding immediately before execution.

A retry with a durable receipt must replay with zero network calls: a published
artifact can never be published twice.

### 4.6 Governance invariants

1. An AI executive cannot change its own permissions (§4.3).
2. Governance is enforced in code, not only in prose.
3. Every governed mutation leaves an audit event and evidence record.
4. Escalation is a success path; silent autonomous resolution of a reserved
   decision is a defect.

---

## 5. Director and universe architecture

### 5.1 Independence invariants (Director #50 exactly as Director #01)

1. One Director = one creative universe = one public brand identity.
2. Each Director has its own unconfigured email and social connection slots. No
   token, session or account is ever shared between Directors (Rule 16).
3. Each Director has its own memory, workspace, schedule, queues and production
   history; every read is scoped by Owner **and** Director.
4. Retirement is in place: history is never reassigned to another Director.
5. Internal Director names are internal-only and never appear in public output (Rule 15).
6. No Director is silently converted into a department of a house-wide pipeline.

### 5.2 Director configuration schema

A Director's configuration must include: niche · sub-niche · genres · themes ·
language and localisation · target audience · content formats · visual style ·
narrative style · brand identity · publishing destinations · commercial
opportunities.

The **publishing destinations** element is specified in full by the per-Director
distribution profile in [§10.4](#104-per-director-multi-platform-distribution-profiles):
one profile per Director per platform, versioned with the charter.

The **commercial opportunities** element includes a **brand-fit profile** — the
categories a Director will and will not work with, and its exclusions — specified
in [§20.5](#205-connection-to-the-media-line). It is part of the charter for the
same reason the distribution profile is: it changes what the Director may publish.

### 5.3 Capacity and expansion

- Architecture supports up to **50 active Directors**, enforced at application and
  database level (cap lock + trigger). The cap is a limit, not a claim that 50
  Directors operate.
- Directors are activated deliberately, never by running a migration.
- Retirement and suspension block new work without deleting history.

### 5.4 Current portfolio (example direction, not operational claim)

| Director | Universe / niche |
|---|---|
| JARVIS | Hindi/Hinglish horror, thriller, suspense |
| SHERLOCK | Crime and mystery |
| LAKME | Indian mythology and folklore |
| NEWTON | Indian current affairs and opportunities |
| COSMOS | Space, science, aliens, discoveries |
| CHRONOS | History and historical animation |
| AI NEWS | AI and technology |
| BUTTERFLY | Romance and emotional storytelling |
| AADI | Global discoveries and research |
| TECH MASTER | Technology education |

### 5.5 Formats

Animated films · episodic series · documentaries · educational content ·
entertainment · short-form media · promotional reels · platform-specific versions.

The **main video + 2 content Reels + 1 brand Reel** package remains a supported
default format. It is not the only permitted format; a Director may choose other
formats its niche requires.

---

## 6. Multi-language and multi-niche strategy

### 6.1 Language as a first-class property

Language is declared at Director level, refined at series level, and realised as a
**produced artifact** — not a caption applied afterwards.

| Layer | Requirement |
|---|---|
| Script | Language-specific script and adaptation, not literal translation |
| Voice | Voice identity and pronunciation profile per language |
| Subtitles | Subtitle plan per language, validated against the rendered audio |
| Metadata | Title, description and tags localised per destination and region |
| Packaging | Thumbnail text and brand assets localised |
| QA | Language-specific QC: pronunciation, reading speed, subtitle timing |

Every localised version is its own artifact version with its own hash and
evidence; it never overwrites the source version.

### 6.2 Niche taxonomy

Two levels: Director (universe) → sub-niche. Every sub-niche inherits the
Director's public identity, charter and account isolation. A new sub-niche is a
configuration change, never a new shared pipeline.

### 6.3 Rights and originality

Original IP is the default. Bundled third-party music, fonts, stock media or model
weights are prohibited until commercial rights are documented (Rule 12). Research
sources are recorded with date and URL; audience claims require a source record.

---

## 7. Production lifecycle

Nineteen steps, grouped into eight governed stages. Each stage has an output and an
**evidence requirement**; a stage that cannot produce its evidence must stop
honestly.

| Stage | Steps | Output | Required evidence |
|---|---|---|---|
| **1 Research** | 1–2 Market/trend/audience research · opportunity and content-gap discovery | Opportunity brief | Dated source records with URLs and retrieval time; no invented demand figures |
| **2 Development** | 3–6 Concept · story/script · characters and world · storyboard and scene plan | Script, bible, board | Script version history + charter compliance + continuity check against Director memory |
| **3 Generation** | 7–9 Visuals and animation · voice and localisation · music and sound | Assets | Real rendered bytes per asset; provider execution record or local render log; asset hashes |
| **4 Assembly** | 10–12 Video assembly/editing · subtitles and localisation · thumbnail and metadata | Episode, reels, packages | FFprobe-measured duration/streams; VERIFIED descriptor; artifact SHA-256; package manifest bound to hash |
| **5 QA** | 13–14 Technical and creative QA · copyright, licensing, disclosure | QC verdict | Visual consistency, loudness, duration window, rights check, technical spec — each recorded; failures fail closed |
| **6 Approval** | 15–16 Final package and evidence · publishing eligibility and approval | Approval record | Rule 7 binding (artifact hash, destination, caption, links, disclosure) + QC verdicts + rights clearance |
| **7 Distribution** | 17 Scheduling and distribution | Receipt | Real platform response only; submission ≠ publication |
| **8 Learning** | 18–19 Audience analytics and evaluation · creative and operational improvement | Performance and revenue records | Server-sourced platform records; no estimated views or revenue |

### 7.1 Lifecycle laws

1. **No stage fabricates a downstream artifact.** A missing dependency produces a
   truthful wait or a labelled `placeholder`, never a passing artifact.
2. **Idempotent by hash.** Identical input reproduces identical output and stores it
   once; different output becomes a new version, never a duplicate logical entity.
3. **One logical Reel per product/service identity** (Rule 8); a failed attempt adds
   a version. Main-video promotion is a separate Owner decision (Rule 9).
4. **Promotion is a business record, not a new video** (see §11.2).
5. **Language versions are sibling artifacts**, each with its own evidence.

---

## 8. Cloud architecture

### 8.1 Separation of planes

```
Owner dashboard (browser, phone, Chromebook)
        │  HTTPS + session + CSRF
        ▼
Control plane  ── policy · identity · approvals · evidence · quotas · audit
        │
        ├── durable job queue (leases, idempotency keys, DLQ)
        ├── scheduler (cron/interval work, independent of any process lifetime)
        ├── secrets broker (opaque locators only)
        └── PostgreSQL (policy, state, evidence, analytics)
        │
        ▼
Production workers (isolated, restartable, claim → execute → checkpoint)
        │
        ├── provider adapters (approved free tiers first)
        ├── media executors (TTS, visual, motion, FFmpeg, FFprobe)
        └── cloud object storage (scripts, assets, renders, packages)
```

The control plane owns policy, identity, approvals, evidence, quotas and audit.
Workers never write the database directly; they report results and artifacts.

### 8.2 Component requirements

| Component | Requirement |
|---|---|
| Backend | Persistent, reachable over HTTPS, no dependence on the Owner's device |
| Database | Managed PostgreSQL 15+, backups, restore drill executed |
| Queue | Durable leases, idempotency keys, retry limits, dead-letter handling, concurrency controls (Rule 13) |
| Scheduler | Independent service; fires with no browser open and no owner device |
| Workers | Restartable; a killed worker never destroys a job; reclaim after lease expiry |
| Object storage | All scripts, assets, renders and packages; no local-disk dependency |
| Secrets | External manager; only opaque locators in the database (Rules 4, 5, 17) |
| Monitoring | Health, readiness, stalled-queue and stalled-worker alerts |
| Cost control | Quota windows, per-provider limits, hard caps, honest wait on exhaustion |
| Audit | Append-only, hash-chained evidence ledger plus audit events |
| Dashboard | Owner remote access to approvals, evidence, health, spend, revenue |

### 8.3 Free-tier honesty

Every always-on component must state: measured consumption, the free-tier ceiling,
and the behaviour at that ceiling (wait, degrade honestly, or stop). A silent paid
overage is a policy violation, not a scaling strategy. GitHub Actions and Codespaces
are engineering automation surfaces; they are **not** the production control plane.

---

## 9. 24/7 operation

| # | Requirement | Acceptance evidence |
|---|---|---|
| C1 | Control plane reachable from any browser | Authenticated dashboard served from cloud infrastructure |
| C2 | Managed database with tested backups | Restore drill executed and recorded |
| C3 | Durable queue and independent scheduler | Work fires and survives restarts with no browser open |
| C4 | Independent workers | Kill/restart drill: no job lost, no double execution |
| C5 | Cloud object storage | Workers and dashboard read media without a local disk |
| C6 | Monitoring and watchdogs | Alert on stalled queue/worker; automatic bounded recovery |
| C7 | Secrets management | Locator-only references; rotation drill |
| C8 | Quota and cost guards | Hard caps; measured use; verified wait/resume |
| C9 | Audit and evidence durability | Ledger survives restart and deployment |
| C10 | Remote Owner dashboard | Approvals, evidence, health, spend, revenue off-device |
| C11 | Recovery | DLQ handling, circuit breakers, replay without duplication |
| C12 | 24-hour observation | A recorded unattended run including one recovered failure |

**A failed worker must never destroy a production job.** Jobs resume from durable
state and execute idempotently.

---

## 10. Multi-platform distribution

### 10.1 Platform matrix

| Platform | Formats | Capability tracking |
|---|---|---|
| YouTube + Shorts | Long-form, Shorts | OAuth lifecycle, resumable upload, private-first, receipts, analytics |
| Instagram + Reels | Reels, short-form | Graph API container → upload → publish, receipts, analytics |
| Facebook | Page video | Resumable upload, Page-scoped token, receipts, analytics |
| Snapchat | Spotlight | Encrypted media pipeline, allowlist access, receipts |
| Bilibili | Long-form archive | Chunked submission, signer, whitelist codes 127304/127305 |
| Additional | Per adapter | Added only with an official API and an approved adapter |

### 10.2 Per-platform record

Each integration independently tracks: API and account capability; authentication
and permissions; publishing requirements; media specifications; rate limits and
quotas; monetisation eligibility; publishing receipts; analytics availability;
errors and recovery.

### 10.3 Distribution honesty laws

1. **No claim without evidence.** API access, account approval, monetisation
   eligibility and successful publishing are recorded only from real responses.
2. **Automation does not grant monetisation.** Platform rules, account standing,
   region and originality review decide eligibility.
3. **Per-Director accounts**, no shared identity, no account rotation to evade limits.
4. **Official APIs only** — no unofficial browser automation, no borrowed credentials.
5. **Private-first by default** where the platform allows it.
6. **Submission ≠ publication.** A review-pending receipt is recorded as exactly that.
7. **Destination routing fails closed.** An unwired destination never falls through
   to another platform's adapter.

---

### 10.4 Per-Director multi-platform distribution profiles

Every Director owns an **independent distribution profile** covering all five
wired platforms — YouTube and YouTube Shorts, Instagram and Reels, Facebook,
Snapchat, Bilibili — plus any additional platform added through an approved
extensible adapter. A profile belongs to the Director's charter (§5.2), not to a
house-wide setting, and no Director shares an account, token or publishing
identity with another.

#### 10.4.1 Profile record (one per Director, per platform)

| Field | Meaning | Rule |
|---|---|---|
| `platform` | `youtube` · `instagram` · `facebook` · `snapchat` · `bilibili`, plus approved adapters | Must be a supported destination; unknown platforms fail closed |
| `accountRef` | Channel / page / profile identifier as returned by the official identity API | Never invented; sensitive values stay opaque in DTOs |
| `accountOwner` | Who legally controls the account (Owner or an approved delegate) | Changing it is Owner-reserved (§4.3) |
| `language`, `region` | Declared language and target region for this destination | Inherited from the Director charter (§6) |
| `allowedFormats` | Long-form, Shorts/Reels, Spotlight, archive, promotional | Must be a format the Director's charter permits |
| `destination` | The routing key the destination router resolves | Must resolve to that platform's own adapter, never another's |
| `disclosureDefaults` | Default disclosure template and placement for paid/affiliate content | Non-empty whenever campaign content is allowed (§11.2) |
| `status` | One of the six lifecycle states in §10.4.2 | Starts at `not_configured` or `access_unverified`; never `live_enabled` without evidence |

#### 10.4.2 Status lifecycle

`not_configured → access_unverified → credentials_pending → approved_private_only
→ live_enabled`, with `suspended` reachable from any state.

| State | Meaning |
|---|---|
| `not_configured` | No account reference recorded for this Director and platform |
| `access_unverified` | Account reference recorded; capability and permissions not proven |
| `credentials_pending` | OAuth started, or platform review/approval outstanding |
| `approved_private_only` | Authorized, but publishing is limited to private/unlisted |
| `live_enabled` | A real platform receipt exists for this Director and platform |
| `suspended` | Blocked by platform, quota, policy or Owner action |

Rules: no transition to `live_enabled` without a stored real receipt; `suspended`
is always reachable and must state why; every transition writes an audit event.
Every new Director and every new platform starts at `not_configured` or
`access_unverified`.

**Reconciliation with existing enums (R5).** The repository already defines OAuth
account status `unconfigured | connected | expired | disconnected` (`sql/003`) and
connection status `not_configured | configured | unverified | connection_failed`
(`sql/022`). Those enums stay authoritative for their own records and are **not**
changed by this section. The six-state lifecycle above is a new, additive concept:
introducing it requires an issue and a new migration (§15.3, F1), never an edit of
an existing enum.

#### 10.4.3 Credentials and token lifecycle

- **One credential set per Director per platform**, stored only in the external
  secret manager; PostgreSQL keeps an opaque locator (Rules 4, 5, 17).
- **Isolation.** Resolution is scoped by owner **and** Director. Another Director,
  HERMES, any creative agent, or any Director's agents must be unable to read the
  token; a cross-Director read is indistinguishable from a missing credential.
- **Refresh.** Performed server-side through the platform's official refresh flow
  before expiry. A refresh failure moves the profile to `credentials_pending`,
  emits an audit event, and never falls back to another Director's credential.
- **Expiry.** An expired token blocks publishing for that Director and platform
  only, and the profile reports the honest state.
- **Revocation.** Owner-initiated revocation calls the platform's official
  revocation endpoint, destroys the stored secret and its locator, and moves the
  profile to `not_configured`.
- **No leakage.** No token, refresh token, locator, client secret or authorization
  code ever appears in a DTO, log, audit payload, error message or artifact.

#### 10.4.4 Capability record

Per Director and per platform, the profile tracks: API and account capability;
permissions granted; media specifications (codec, aspect ratio, duration, size
limits); rate limits and quota consumed; monetisation eligibility; publishing
receipts; analytics availability; errors and recovery path. Every field records an
observed fact; unknown values remain explicitly unknown rather than assumed.

#### 10.4.5 Isolation and shared platform-level quotas

- A failure, suspension, credential expiry or quota exhaustion on one Director's
  account **must not block another Director**. Job and quota scopes are per
  Director: the blocked profile enters an honest wait while others continue.
- Some quotas are **shared platform-level resources, not per-account**: the YouTube
  Data API quota belongs to the Google Cloud project, not to a channel. Such
  resources are modelled explicitly as shared, with fair allocation across
  Directors (reserved headroom, a per-Director fair-share ceiling, wait-and-resume
  on exhaustion) and centrally recorded consumption.
- **Multiplying projects or accounts to evade a platform quota is prohibited.**
  The compliant path is a quota-extension request through the platform's own
  audit/review process, recorded with its outcome.

#### 10.4.6 Platform requirements recorded as unverified

Until a real receipt proves otherwise, these stay marked unverified:

| Platform | Requirement |
|---|---|
| YouTube | API compliance audit — uploads remain private until the project is audited |
| Meta | Business account plus app review for Instagram/Facebook publishing permissions |
| Snapchat | Creator/Public Profile API access limits and allowlisting |
| Bilibili | Upload (投稿) access, monetisation access and regional restrictions |

#### 10.4.7 Publishing gate (unchanged)

Publishing from any profile still requires: Owner approval or valid explicit
delegated authority; technical and creative QC; copyright, licensing, privacy,
safety and disclosure checks; artifact hash and destination binding; and
revalidation immediately before execution (§4.5). A `live_enabled` profile never
substitutes for the gate, and submission still never equals publication.

#### 10.4.8 Charter linkage and versioning

The distribution profile is part of the Director's charter: versioned,
owner-approved, amended only through §18.3. Changing an account reference,
destination, disclosure default or status is a charter amendment with an audit
event. A revoked or suspended profile cannot be silently re-enabled.

#### 10.4.9 Current status and sequencing

**Implemented today** (§16): a per-Director OAuth connection engine with
per-platform providers, owner-and-Director scoping, hashed single-use state, PKCE,
secret-manager custody and revocation; five supported destinations with
fail-closed routing; five-platform database constraints (`sql/047`); a per-Director
quota ledger.
**Contract-only:** real platform access and real receipts.
**Not built:** the six-state profile record; per-Director language/region/format/
disclosure fields; shared platform-level quota accounting; the capability record;
compliance-audit tracking.

**Now:** JARVIS on YouTube first. **Next:** the remaining platforms for JARVIS,
then a second Director's profile. **Later:** further Directors and adapters — each
only after explicit Owner approval.

**Slot sets.** The 50 × 6 per-Director slot model built on these profiles, and the
production charts specified over it, are §21 — specification only.

---

## 11. Revenue systems

### 11.1 Revenue streams

| Stream | Operations required | Evidence that counts |
|---|---|---|
| **A. Platform monetisation** | Eligible accounts, real audience, programme acceptance | Platform revenue report or payout API record |
| **B. Affiliate marketing** | Product/offer discovery, programme research, relevance and quality checks, approved link management, campaign creation, click/conversion tracking, disclosure compliance | Affiliate network commission record tied to a specific artifact |
| **C. Brand collaborations** | Brand discovery, prospect qualification, outreach, media kits and proposals, campaign planning, negotiation support, contract and deliverable tracking, performance reporting | Confirmed campaign record + delivered-asset evidence |
| **D. Brand promotions and sponsorships** | Sponsored episodes, product integrations, dedicated promotional animations, brand reels, campaign packages, sponsor reporting | Campaign confirmation + disclosure evidence + delivered asset |
| **E. IP and other revenue** | Character/franchise licensing, story and animation licensing, merchandise, digital products | Executed licence record + licensed asset manifest |

### 11.2 Campaign rules

- A campaign is a business record. It never creates a second logical video.
- One standalone Reel per product/service identity (Rule 8).
- Affiliate links: HTTPS only, allowlisted domain, no embedded credentials, standard
  port, no private hosts, disclosure bound verbatim, redirect/SSRF inspection.
- Main-video promotion is an explicit Owner decision at intake (Rule 9), never implied.
- The marketing line's roles, eight-stage workflow, disclosure gate and financial
  treatment are specified in §20. A campaign record never becomes income by
  existing: only §11.3 classes with a source record count.

### 11.3 Financial reporting model

Every figure is classified; they are never mixed:

| Class | Meaning |
|---|---|
| Estimated revenue | Modelled or projected — **never** displayed as actual |
| Contracted revenue | Signed/confirmed, not yet delivered |
| Earned revenue | Delivered and invoiced |
| Verified platform revenue | Platform-reported, reconciled |
| Affiliate commissions | Network-reported, tied to an artifact |
| Received payments | Settled in an account, with date and reference |
| Operating costs | Infrastructure, tools, subscriptions |
| Provider costs | Per-production provider consumption |
| Profit and loss | Derived only from the classes above |

### 11.4 Revenue laws

1. Revenue is **recorded, never estimated**.
2. Every amount traces to a source record with date, currency and reference.
3. No revenue guarantees, no projected income presented as income.
4. Disclosure is mandatory for every paid or affiliate placement.
5. Rights precede licensing (Rule 12).

---

## 12. Security and compliance

| Area | Rule |
|---|---|
| Secrets | External secret manager only; opaque locators in the database (Rules 4, 5, 17) |
| Credential isolation | Per-owner, per-Director, per-task-slot; no borrowing, no rotation abuse |
| Operator access | Authenticated session + CSRF for browser mutations + authorization + audit (Rule 6) |
| Serialization | Explicit safe-output DTO allowlist; unknown fields blocked (Rule 17, R2) |
| Public output | Internal agent names never appear (Rule 15, R4) |
| Network | HTTPS only; host allowlists; no private hosts; SSRF defence (R3) |
| Licensing | No third-party media/model weights without documented commercial rights (Rule 12) |
| Third-party software | Integrated behind adapters, never vendored (Rule 10); Postiz remains a separately deployed AGPL service (Rule 11) |
| Platform terms | Official APIs and documented permissions only |
| Privacy | No personal data in logs, evidence exports or public artifacts |
| Data protection | Backups, restore drills, no destructive deletion without Owner authority |

Security changes, credential transfers and account ownership are Owner-reserved
(§4.2), and security authority cannot be reassigned by an AI executive.

---

## 13. Evidence and observability

### 13.1 Evidence classes

Research source records · script and version history · asset provenance · provider
execution records · render manifests · FFprobe output · QC results · approval
records · publishing receipts · platform analytics · affiliate click/conversion
records · brand campaign contracts and deliverables · financial reconciliation
records · audit events.

### 13.2 Rules

1. **Rule 1.** Never claim a provider call, render, upload, post, test or
   verification occurred without durable evidence.
2. **Rule 3.** A degraded or unavailable dependency fails honestly; a placeholder is
   labelled and never passes production verification.
3. **Rule 2.** Never fabricate media, receipts, platform IDs, URLs, engagement counts,
   audit records or FFprobe output.
4. Evidence is append-only and hash-chained; an approval is bound to the exact
   artifact hash it approved.
5. Absence of evidence is reported as absence — never inferred as success.

### 13.3 Non-claims ST must never make

- "24/7 operational" without a recorded unattended run.
- "Fully autonomous" while any routine path needs the Owner's device.
- "Monetised" because an account is connected.
- "Published" when the receipt says review-pending.
- "Revenue" from estimated views.
- "Live provider generation" because executors and adapters exist.
- "50 Directors operating" because the cap is 50.
- "ECC/HERMES operating" because their roles exist in schema.
- "Cinematic animation" for a stills montage, slideshow or incomplete compilation (§19.3).
- "30–50 minute production" without a measured FFprobe duration inside the window.
- "Sustainable volume" from an estimate rather than a measurement (§19.8).

---

## 14. Recovery and autonomous operations

| Mechanism | Requirement |
|---|---|
| Leases | Time-bounded, reclaimable; expired leases recovered automatically |
| Idempotency | Every job keyed; a replay cannot duplicate work or output |
| Retry | Bounded attempts with backoff; terminal failure dead-letters |
| Dead letter | Inspectable, replayable after correction, never silently dropped |
| Circuit breaker | Opens on provider failure; no hammering; honest state surfaced |
| Quota waits | `WAITING_FOR_QUOTA` is a legitimate durable state with scheduled resume |
| Watchdog | Detects stalled queue/worker and acts within a bounded interval |
| Backup/restore | Executed drill with recorded result before any 24/7 claim |
| Incident | Detected → contained → evidenced → reported to Owner |

Recovery is part of the definition of done for every always-on component. A system
that cannot recover is not autonomous; it is unattended.

---

## 15. Roadmap and acceptance criteria

Ten independently verifiable phases. A phase is complete only with its own evidence.

| # | Phase | Depends on | Acceptance evidence | Owner gate |
|---|---|---|---|---|
| 1 | Canonical blueprint and governance | — | This document canonical; links consistent; docs checks pass | Ratification of v2 |
| 2 | ECC and HERMES executive architecture | 1 | Authority rules, audit trail and delegation tests; documented executive separation | Naming decision OD-1 |
| 3 | Independent multi-niche Director architecture | 2 | Two Directors producing independently with isolated histories and configs | Activation of each Director |
| 4 | Production orchestration and animation factory | 3 | Real provider-generated artifact, FFprobe-measured, QC-verified, 30–50 min long-form burn-in | Provider capacity onboarding |
| 5 | Persistent cloud infrastructure and 24/7 operation | 4 | 24-hour unattended run with one recovered failure; remote dashboard | Deployment + spend approval |
| 6 | Multi-platform publishing integrations | 5 | Real private-first receipt from at least one platform per Director | OAuth + account connection + publishing approval |
| 7 | Commercial operations and revenue tracking | 6 | One verified commission/campaign record tied to an artifact; P&L from records | Commercial policy + spend limits |
| 8 | Autonomous decision and recovery system | 2, 5 | One recorded delegation refusal, one escalation, one timeout handled per §4.4 | Policy activation |
| 9 | Monitoring, financial controls, Owner dashboard | 5, 7 | Off-device dashboard with real health, spend and revenue; cost caps enforced | Financial limits |
| 10 | End-to-end validation and 24-hour observation | 1–9 | Full lifecycle unattended for 24 h with evidence pack | Final acceptance |

### 15.1 Phase detail template

Every phase records: scope · dependencies · existing implementation · missing work ·
risks · acceptance criteria · required evidence · Owner approval requirements.
A feature is not complete because a UI, schema, mock provider or placeholder exists.

### 15.2 Sequencing laws

1. Do not start cloud infrastructure (5) before real provider generation (4) exists;
   otherwise "always-on" runs placeholder production.
2. Do not claim revenue (7) before verified publishing (6); revenue needs a real
   artifact and a real destination.
3. Do not scale Directors beyond proven isolation (3).
4. Every phase re-verifies the previous phase's evidence; earlier claims expire when
   the system changes materially.

### 15.3 FUTURE engineering tasks arising from §10.4 (not authorised now)

These are recorded as future work only. **No schema or code change is made by the
blueprint revision that introduced §10.4.**

| ID | Future task | Notes |
|---|---|---|
| F1 | Additive migration for `director_distribution_profiles` with the six-state lifecycle and an explicit mapping to the existing enums | Requires an issue first (R5); never edit migrations 001–047 |
| F2 | Shared platform-level quota model (project-scoped resource, reserved headroom, per-Director fair share, wait-and-resume) | Extends the existing per-Director quota ledger |
| F3 | Capability record persistence and evidence ingestion | Feeds §10.4.4 |
| F4 | Token refresh/rotation worker and a revocation drill | Feeds §10.4.3 |
| F5 | Compliance-audit tracking (YouTube audit, Meta app review, Snapchat limits, Bilibili access) | Feeds §10.4.6 |
| F6 | Wire per-Director language/region/format/disclosure defaults into packaging and metadata planning | Feeds §6 and §7 |
| F7 | Per-profile analytics availability and collection status | Feeds §7 stage 8 |

---

## 16. Implementation status (audited 2026-11-27; corrected 2026-12-06)

> **Basis:** code-and-record inspection of the repository at this date. Runtime
> suites were **not** re-executed for this document (no dependency install, no
> database, no credentials in the reviewing workspace). Evidence cited is the
> recorded artifact, test file or prior run — not a fresh verification.

### 16.1 Verified or implemented (offline)

| Area | Status | Evidence |
|---|---|---|
| Director catalogue, 50-cap, identity and connection isolation | VERIFIED | `sql/001–003`, `sql/032` cap lock + trigger, isolation tests |
| Creative charters, universes, reference library | VERIFIED | `sql/004–006` |
| Owner authentication (Argon2id, sessions, TOTP, CSRF) | VERIFIED | `src/catalog/ownerAuthentication.js`, `sql/008–009` |
| Durable jobs, leases, retries, DLQ, checkpoints | VERIFIED | `sql/010/012/015/016`, `src/jobs/**`, `src/workers/**`, lease-contention record |
| Quotas, cooldowns, provider routing, circuit breakers | VERIFIED | `sql/013–014`, `src/quotas/**`, `src/providers/**`, `src/resilience/**` |
| Secrets broker, opaque locators, safe DTOs | VERIFIED | `src/broker/**`, `src/credentials/**`, Rule 17 tests |
| Evidence ledger (append-only, hash-chained) | VERIFIED | `src/evidence/evidenceLedger.js` |
| Director workspace, memory, roadmap, conversation | VERIFIED | `sql/021`, `docs/ARCHITECTURE.md` |
| Per-Director schedule and duration policy | VERIFIED | `sql/029`, `src/scheduling/directorSchedule.js` |
| Canonical Director registry (10, retirement in place) | VERIFIED (code), cutover gated | `sql/032`, `docs/directors/CANONICAL_DIRECTOR_REGISTRY.md` |
| Engineering executive seat, permissions, reserved categories, 5-hour window | VERIFIED | `src/forge/**`, `src/publishing/hermesPublishingTimeout.js` |
| Media executors (TTS, visual, motion, FFmpeg, FFprobe, QC) | IMPLEMENTED (OFFLINE) | `src/media/**`; real renders recorded: 1,890 s long-form + three 30 s shorts |
| Deterministic pipeline and content planning | IMPLEMENTED (OFFLINE) | `src/pipeline/**`, `src/jarvis/**`, `src/aiNews/**` |
| Publishing approval, receipts, five official adapters, destination routing | CONTRACT-ONLY | `src/publishing/*Publisher.js`, `sql/043`, `sql/047` |
| Campaign intake and affiliate link safety | IMPLEMENTED (OFFLINE) | `src/promotion/campaignIntake.js`, `src/promotion/campaignIntakeRegistry.js`; `tests/campaignIntake.test.js` |
| Per-Director commercial programs and the 9-class financial ledger | IMPLEMENTED (OFFLINE) | `sql/049_commercial_ledger.sql`, `src/commercial/**`, `src/api/commercialRouter.js`; `tests/commercialLedger.test.js`. No real campaign, contract or payment record exists |
| Analytics storage and ingestion boundary | IMPLEMENTED (OFFLINE) | `sql/027`, `src/analytics/**` |
| Autonomous engineering loop (backlog → lanes → exact-head merge) | IMPLEMENTED (OFFLINE) | `src/orchestration/**`, `.github/workflows/**` |

### 16.2 Documented only

Motion/visual provider capacity binding · official analytics collectors · Meta and
Snapchat OAuth onboarding · Postiz deployment · Agentube external engine ·
Director cutover procedures.

### 16.3 Not built

| Gap | Note |
|---|---|
| Market, trend and audience intelligence (§7 stage 1) | No code or schema |
| Multi-language production and localisation (§6) | No code |
| Cloud runtime: deployment, managed DB, object storage, separate scheduler/watchdog (§8–9) | No infrastructure manifest of any kind |
| Any live platform receipt (§10) | No account connected; no upload ever performed |
| Revenue domain (§11) | **Corrected 2.3:** the per-Director commercial program and 9-class ledger schema does exist offline (`sql/049`, `src/commercial/**`, §19.10 G2); what does not exist is any real revenue, contract, commission or payment record, and there is no invoicing, reconciliation or brand-report system (§20.10) |
| Real platform analytics collection (§7 stage 8) | No official collector |
| Community management | No code |

### 16.4 Known blockers

1. **CI red on `main` — repaired 2026-12-04.** `sql/047_five_platform_support.sql`
   shipped while `tests/applicationBoot.integration.js` pinned the migration list at
   `046`, and the fleet report window was derived in UTC rather than in the report's
   own timezone. PR #308 repaired both assertions; the migrations themselves were not
   edited (R1). `main` is `337eff6` with `PostgreSQL Integration Tests` and
   `Unit & Policy Tests` green. Kept on record rather than deleted: the gap lasted
   eleven days, and the lesson — a test pin can rot — still applies.
2. **No live provider capacity is bound to any Director**, so worker-driven real
   media records an honest durable wait.
3. **Revision drift**: `ROADMAP.md` still shows some delivered items unchecked, and
   the executive seat is invisible in the architecture documents until this revision.

**Conclusion of this section:** ST today is a governed production control plane with
a proven offline media chain and contract-complete publishing adapters. It is **not**
24/7 operational, not fully autonomous, not monetised, and not production-ready.

---

## 17. Glossary

| Term | Definition |
|---|---|
| **Blueprint** | This document; canonical product and business specification |
| **Owner** | Ultimate authority; holds all reserved decisions |
| **ECC** | Chief Engineering Executive; engineering authority only |
| **HERMES** | AI Managing Director; business and creative operations |
| **Director** | Independent owner of one creative universe and brand |
| **Universe** | A Director's world: niche, IP, characters, audience, style |
| **Charter** | Owner-approved creative contract for a Director (voice, tone, brand, language) |
| **Release** | One planned production slot (episode/asset) with a unique identity |
| **Artifact** | A produced file with a SHA-256 hash; the unit of evidence |
| **Descriptor** | Verified metadata record for a media artifact |
| **Main video** | The primary long-form production of a release |
| **Reel** | Short-form promotional asset; one logical Reel per product identity |
| **Campaign** | Business record for a promotion, affiliate or sponsorship engagement (§11.2); it is a record, never an asset and never income (§20.7) |
| **Evidence ledger** | Append-only, hash-chained record of governed events |
| **Receipt** | Platform-native response proving a submission or publication |
| **Lease** | Time-bounded claim on a job by one worker; reclaimable on expiry |
| **DLQ** | Dead-letter queue for terminal failures awaiting review |
| **Quota window** | Declared provider capacity with cooldowns and reset time |
| **`WAITING_FOR_QUOTA`** | Durable honest state: work waits, then resumes |
| **Rule 7** | Publishing requires unexpired Owner approval bound to artifact and destination |
| **Rule 8** | One logical Reel per product/service identity; failures create versions |
| **Rule 15** | Internal agent/Director names never appear in public output |
| **Rule 16** | Per-Director account isolation; no token sharing |
| **Rule 17** | Opaque secrets and safe-output serialization |
| **DTO** | Safe-output allowlist object; unknown fields blocked |
| **Locator** | Opaque reference to a secret held in an external manager |
| **Verified** | Executed and observed with durable evidence |
| **Distribution profile** | A Director's per-platform record: account, language/region, formats, destination, disclosure defaults, status (§10.4) |
| **Shared platform quota** | A quota owned by the platform project, not one account, allocated fairly across Directors (§10.4.5) |
| **`live_enabled`** | A profile state that requires a stored real platform receipt; never inferred (§10.4.2) |
| **Slot** | One Director's publishing capability for one platform/format: identity `(director_id, slot 1–6)`, its own status, credential reference, quota consumption, receipts and errors (§21.2) |
| **Slot set** | The six slots belonging to one Director (`YT`, `Shorts`, `IG`, `FB`, `Snap`, `Bili`); 50 slot sets exist as capacity, not as a claim that any is configured (§21.1, §21.3) |
| **Slot status** | One of `not_configured`, `access_unverified`, `credentials_pending`, `approved_private_only`, `live_enabled`, `suspended` for a single slot; never inherited from a sibling slot or another Director (§21.2) |
| **Slot grid** | The 50-card Owner view showing each Director's six slot tiles, an `N/6 configured` counter and status colours with accessible labels (§21.6) |
| **Brand client** | A company or organisation that buys sponsored, promotional, affiliate or licensed work from ST under a campaign record; the Owner is the only party who may sign with one (§20.2) |
| **Brand-fit profile** | A Director's declared brand categories and exclusions — what its universe will and will not be associated with — part of the charter (§5.2, §20.5) |
| **Sponsored content** | Any episode, integration, animation, reel or placement that ST is paid, or receives value, to produce or publish; it always carries a disclosure check (§20.6) |
| **Disclosure check** | The blocking pre-publish verification that a sponsored or affiliate placement carries the required in-content and metadata disclosure for its platform; a failure stops approval (§20.6) |
| **Commercial calendar** | The per-Director schedule of sponsored and commercial slots, used to stop brand work from crowding out organic content (§20.5) |

---

## 18. Version and change history

| Version | Date | Change | Author |
|---|---|---|---|
| 1.0 | 2026-09 | Initial master vision mapped to repository state; delivered/in-progress/not-started status map; provider fallback chain; publishing and monetisation rules; standing prohibitions | Owner instruction |
| 2.4 | 2026-12-07 | Adds §21 (Director publishing slots and production charts): the 50 × 6 = 300 slot model with `(director_id, slot 1–6)` identity and the six-state lifecycle reconciled against the existing `sql/003` and `sql/022` enums; named, planned and unassigned Director slots; the YouTube-Shorts six-versus-five modelling conflict with both options, a recommendation and open decision **OD-5**, the five-destination constraint kept authoritative; the six production-chart specifications with sources, fields, refresh cadence, empty states and readers; slot-grid layout rules; the data contract over read-only sources; slot isolation and permission rules; an implementation-status audit of 2026-12-07 with file paths; future work F20–F29; sequencing with an explicit prohibition on building the other 299 slots or the dashboard views; and seven recorded conflicts with their resolutions. Extends §10.4, §16.1 and §17. Corrects §16.1's stale "four official adapters" count to five (routed since #227, constrained by `sql/047`). No code, schema, credential, workflow or authority change | Owner instruction |
| 2.3 | 2026-12-06 | Adds §20 (digital marketing and brand collaboration line) and the two-line framing in §1.1, §1.2 and §2.5: scope; Owner/HERMES/Director/ECC roles with the draft-but-do-not-contact boundary; the eight-stage marketing workflow with inputs, outputs, evidence and gates; affiliate and licensing variants; the link to the media line, including the brand-promotion Reel as default sponsor slot, the commercial calendar and per-Director brand-fit profiles; disclosure as a blocking pre-publish check with an explicit legal-verification duty; the separated financial model and its professional-advice boundary; six risks; Now/Next/Later sequencing with an explicit prohibition on building brand workflows before real content and an audience exist; an implementation-status audit (implemented / contract-only / documented-only / not built) with file paths; future work F8–F19; and recorded conflicts with their resolutions. Extends §3.1–§3.4, §5.2, §11.2, §16.1 and §17. Corrects two stale status statements (§16.3 revenue row, §19.9 A8) that contradicted §19.10 G2. No code, schema, credential, workflow or authority change | Owner instruction |
| 2.2 | 2026-12-04 | Adds §19 (independent Director media companies and free-first cloud operations): product identity reconciliation; per-Director account estates and the three-valued capability matrix; the long-form animation capability table with the per-production measurement duty; HERMES internal and external duties under versioned policies; ECC and coding-agent duties with the durable engineering request queue; the twelve free-first principles with the trial and no-unlimited-free rules; the seven cloud planes and the resource envelope; eleven capacity measurements including maximum sustainable volume; the eight-condition acceptance definition; and a sixteen-item gap register G1–G16. Extends §13.3's non-claims and records the 2026-12-04 repair of §16.4 blocker 1. No code, schema or authority change | Owner instruction |
| 2.1 | 2026-11-27 | Adds §10.4 per-Director multi-platform distribution profiles (profile record, six-state lifecycle with existing-enum reconciliation, credential and token lifecycle, capability record, isolation and shared platform quotas, unverified platform requirements, charter linkage, Now/Next/Later status) and §15.3 future tasks. No code or schema change | Owner instruction |
| 2.0 | 2026-11-27 | Established as canonical. Adds: company definition and mission; business model and financial discipline; ECC/HERMES executive organisation with explicit may/may-not and communication contracts; authority matrix with routine/delegated/reserved classes and the delayed-decision procedure; Director configuration schema and 50-capacity model; multi-language and multi-niche strategy; nineteen-step lifecycle with per-stage evidence; cloud plane separation and component requirements; free-tier honesty; twelve 24/7 requirements; platform capability matrix and honesty laws; five revenue streams and nine-class financial reporting; security and compliance table; evidence classes and non-claims; recovery mechanisms; ten-phase roadmap with acceptance evidence; glossary; status re-verified and expanded. Preserves v1's status discipline, fallback chain, Reel/promotion rules and standing prohibitions | Owner instruction |

### 18.1 Preserved from v1 (nothing silently dropped)

- Delivered / in-progress / not-started status discipline, now §0.3 and §16.
- Provider and fallback sequence: cache/deterministic → approved free primary →
  secondary → tertiary → local open-source emergency → honest `WAITING_FOR_QUOTA`
  → scheduled resume, now §8–§9.
- Publishing and monetisation rules (Rule 7 approval binding, private-first,
  real receipts only), now §4.5 and §10.
- One-Reel identity, main-video promotion independence, affiliate link allowlisting,
  now §7.1 and §11.2.
- Standing prohibitions (fake evidence, placeholder passing verification, plaintext
  secrets, cross-agent sharing, internal names in public output, paid overages,
  unofficial automation, editing applied migrations), now §12–§13.
- Operating model (Owner approvals; governed coding agents; CI as independent
  referee; future autopilot runtime that never bypasses owner gates), now §3–§4.
- Roadmap items for secret-manager onboarding, real media burn-in, owner controls,
  official publishing, analytics and cloud autonomy, now §15.

### 18.2 Open decisions

| ID | Decision | Owner |
|---|---|---|
| OD-1 | Rename the engineering seat from FORGE to ECC in code, or keep FORGE as an internal alias of ECC | Owner + ECC |
| OD-2 | Which cloud provider and managed database to adopt for phase 5, against measured free-tier ceilings | Owner + ECC |
| OD-3 | Whether to consolidate `docs/IMPLEMENTATION_ROADMAP.md` and `docs/CONTINUOUS_DEVELOPMENT_PIPELINE.md` into pointers to this blueprint | Owner |
| OD-4 | Revenue schema design and the first commercial stream to enable | Owner + HERMES |
| OD-5 | Model YouTube Shorts as a **format on the YouTube destination** (one destination, two slots — recommended, §21.4) or as a **sixth routed destination** `youtube_shorts` | Owner + ECC |

### 18.3 Amendment procedure

1. Only the Owner may amend this blueprint, or delegate an amendment class in a
   versioned policy.
2. Every amendment is a documentation change recording: the clause changed, the
   reason, affected phases, and the evidence that the change is safe.
3. Amendments are additive or explicitly superseding; silent redefinition is
   prohibited.
4. A change that alters the operating model updates this document in the same PR
   that changes the behaviour (R7).

---

## 19. Addendum v2.2 — Independent Director media companies and free-first cloud operations

**Normative.** This section integrates the Owner's 2026-12-04 addendum into the canonical
blueprint. It **extends** §1, §5, §7–§11, §15 and §16; it replaces nothing. Where a clause here
is more specific than an earlier one, the more specific clause governs for its own scope, and
every earlier clause keeps its full force. Every statement carries a §0.3 status label; none of
them asserts that the capability exists.

### 19.1 Product identity (§1 reconciliation)

ST is a cloud-based, multi-niche, multi-language **AI animation and cinematic production
company**. It is **not** a multi-channel YouTube automation application.

- The platform must support up to **50 independent AI Directors**. Each Director operates its
  own creative universe and its own media business; HERMES manages them centrally (§3.3).
- "Media business" is the unit of identity: a Director is not a channel of a house-wide
  pipeline (§5.1 invariant 6). It is an autonomous brand with its own account estate, calendar,
  media packages, analytics and commercial records (§19.2).
- 50 stays a **cap, not a population** (§5.3, §13.3). Supporting 50 does not imply activating 50.

### 19.2 Independent Director account estates

Every Director holds an independent account configuration and media identity. The record set a
Director must own:

| Element | Per-Director requirement | Extends |
|---|---|---|
| Account connections and authorisations | One credential set per platform, held in the external secret manager, scoped by owner **and** Director | §10.4.3 |
| Channel and page identifiers | Official-API identifiers only; never invented | §10.4.1 `accountRef` |
| Brand identity | Public brand plus visual and narrative identity, with disclosure defaults | §5.2 |
| Content calendar | The Director's own schedule and duration policy | §5.2, `sql/029` |
| Publishing queue | Per-Director queue; one Director's block never stalls another | §10.4.5 |
| Platform-specific media packages | Format, aspect, duration and metadata per destination | §10.4.4 |
| Analytics | Per-platform, per-Director collection status; unknowns stay unknown | §10.4.4, §16.3 |
| Monetisation records | Per-Director, classified per §11.3 | §11 (new scope) |
| Affiliate campaigns | Per-Director campaign records, link safety, disclosure | §11.2 |
| Sponsorship and collaboration records | Per-Director prospect, contract, deliverable, performance | §11.1 C/D |

Supported destinations: YouTube (including Shorts), Instagram (including Reels), Facebook,
Snapchat, Bilibili, and future platforms only through an approved adapter (§10.4.1). A platform
outside the router's supported set fails closed.

Ownership and access law:

1. Accounts remain owned by the Owner or the Owner's organisation. A Director never owns an
   account; it holds a least-privilege authorisation for exactly its own destinations.
2. Credentials and publishing identities are never mixed. Publishing one Director's content to
   another Director's account is a defect, not a configuration option (§5.1 invariant 2, Rule 16).
3. A cross-Director credential read is indistinguishable from a missing credential (§10.4.3).

**Verified capability matrix (new, normative).** Capability is tracked per **platform × feature ×
Director** with exactly three values: `verified` (a real receipt or documented platform result
proves it), `unsupported` (the platform does not offer it), `unknown` (not yet observed). The
matrix is never filled by assumption, and no platform is described as supporting a feature that
merely a sibling platform supports. §10.4.4 defines the record; §10.4.6 lists the requirements
that stay unverified until proven. **Status: DOCUMENTED ONLY** — no persistence exists (G3).

### 19.3 Long-form animation and cinematic production

Core production target: original AI-generated **animated and cinematic** video, configurable to
**30–50 minutes** per production.

The canonical window is already binding: `MAIN_VIDEO_MIN_SECONDS = 1800` and
`MAIN_VIDEO_MAX_SECONDS = 3000` in `src/media/assemblyPlan.js`, enforced by
`QC_DURATION_OUT_OF_RANGE`, with a Director's configured target additionally bound by
`QC_DURATION_TARGET_MISSED`. The 30/40/50-minute choices are the same set the rehearsal evidence
bundle accepts (`EVIDENCE_TARGET_SECONDS`).

| Capability | Requirement | Status (2026-12-04) |
|---|---|---|
| Original characters and consistent character references | Character identity anchored to reference assets; the same character stays recognisable across scenes and episodes | **NOT BUILT** — a Director-scoped visual style/continuity profile exists (`src/media/visualAdapter.js`); no character-identity or reference-locking module was found in `src/**` (G6) |
| Persistent fictional worlds and story continuity | World bible, continuity facts, per-episode recall | **PARTIAL** — style/continuity profiles persist; no world or story-continuity store was found (G7) |
| Multi-scene storyboards | Scene beats planned before render, with per-beat targets | **IMPLEMENTED (OFFLINE)** — deterministic plans in `src/jarvis/**` and `src/aiNews/**` |
| Scene and shot generation | Each scene becomes media through a provider adapter | **IMPLEMENTED (OFFLINE)** — `src/media/visualExecutor.js`, free-first provider chain |
| Animation and cinematic visual production | Real motion, not a stills montage | **IMPLEMENTED (OFFLINE), capacity unproven** — motion adapter plus FFmpeg assembly; never demonstrated at 30–50 minutes |
| AI voice and dialogue | TTS in the Director's voice, with dialogue separation | **IMPLEMENTED (OFFLINE)** — `src/media/ttsExecutor.js`, free-first chain |
| Music and sound design | Beds, cues and ducking under narration, licensed or original | **NOT BUILT** — no music or sound-design module was found; Rule 12 blocks bundled music without documented rights (G8) |
| Video editing and assembly | Deterministic, reproducible assembly | **IMPLEMENTED (OFFLINE)** — `src/media/ffmpegAssemblyExecutor.js` |
| Subtitles, dubbing and localisation | Timed subtitles; dubbed tracks; per-language packages | **Subtitles IMPLEMENTED (OFFLINE); dubbing and localisation NOT BUILT** (§16.3, G9) |
| Shorts, Reels and promotional derivatives | Derived from the finished main video, with independent identity | **IMPLEMENTED (OFFLINE)** — deterministic shorts plans; the one-Reel rule is preserved (§11.2) |
| Technical and creative QC | Measured, fail-closed gates | **IMPLEMENTED (OFFLINE)** — duration, loudness, clipping and completeness gates |
| Reproducible production manifests | The same inputs reproduce the same production record | **IMPLEMENTED (OFFLINE)** — package and profile manifests |

**Measurement duty (new, normative).** Every completed production records all of: measured
render wall-clock; compute consumed (vCPU-minutes, GPU-minutes where used); storage written and
retained (bytes and object count); provider quota units consumed per provider; and **cost per
completed minute** on the recorded price basis. An unmeasured value is recorded as `unknown` —
never as zero, and never as an estimate presented as a measurement. §11.3's classification rules
apply unchanged. **Status: NOT BUILT** — no render/compute/cost accounting module was found (G10).

**Finished-animation honesty (new non-claim).** A placeholder, a slideshow, a stills montage, a
partially compiled sequence or an incomplete scene set is **never** labelled a finished cinematic
animation, an animated film or a complete episode. §13.3's non-claim list is extended accordingly.

### 19.4 HERMES — central company management

HERMES remains the AI Managing Director (§3.3), accountable to the Owner and a peer of ECC.

| Domain | HERMES duties | Boundary |
|---|---|---|
| Internal | Director management · production scheduling · work allocation · team and agent coordination · resource and quota monitoring · quality coordination · incident handling · operational reporting · engineering request coordination | May not publish, spend, change policy, or override ECC within engineering authority (§4.2–4.3) |
| External | Social media operations · publishing coordination · audience development · brand discovery · affiliate opportunity research · collaboration and sponsorship coordination · campaign management · revenue and analytics reporting | Publishing only through the §4.5 gate and §10.4 profiles; revenue only as §11.3 records |

HERMES operates under **versioned, Owner-approved** financial, security, legal and publishing
delegation policies (§4.2). Every governed decision records the policy version it was taken
under, so a later policy change cannot retroactively legitimise an earlier action. Preparing or
proposing such a policy is HERMES work; approving or amending one is Owner-reserved (§4.3, §18.3).

### 19.5 ECC and the coding agent

ECC remains the Chief Engineering Executive (§3.2). The coding agent is ST's engineering
developer and executor, operating under ECC governance.

Duties: maintain the codebase · develop features · fix defects · maintain integrations · improve
cloud infrastructure · maintain CI/CD · improve reliability and observability · maintain
security · diagnose incidents · produce verifiable engineering reports.

**Engineering work queue (new, normative).** HERMES submits engineering requests to ECC through
a **durable engineering work queue**. Each request carries the requesting domain, the production
or operational evidence that motivates it, the affected systems, its acceptance test, and the
authority class it falls into. The queue is append-only and audited, requests are idempotent and
triageable, and a request closes only with evidence. The queue is the only channel for
HERMES→ECC work; a chat message or a dashboard note is not a request. **Status: NOT BUILT** —
`src/manager/hermesJobBridge.js` bridges HERMES decisions into the **production** job queue,
which is a different object (G11).

**Hard limits on the coding agent.** No unrestricted access to social media credentials,
financial accounts, or Owner-reserved controls (§4.3). Credentials are reachable only as opaque
locators (§12, Rule 17); the publishing gate is never bypassed (§4.5); spending, account
connection, live publishing and merges remain reserved.

### 19.6 Free-first operating principle

ST is designed around free and self-hostable capacity. The principle is normative:

| # | Principle | Enforcement point |
|---|---|---|
| 1 | Open-source software first | Dependency choices; Rule 12 for licences |
| 2 | Self-hostable components | §8 plane separation |
| 3 | Free cloud tiers | §8.3 free-tier honesty |
| 4 | Free trials where appropriate | Expiry recorded; never a dependency (§19.6.2) |
| 5 | Free model access where available | Free-first provider chain (§8, §14) |
| 6 | No mandatory paid API for core architecture where a viable alternative exists | Every adapter needs a free path or an honest wait |
| 7 | No automatic paid upgrade | Plan changes are Owner-reserved (§4.3) |
| 8 | No credit-card requirement where a viable alternative exists | Provider onboarding review |
| 9 | No paid overages | Hard caps plus `WAITING_FOR_QUOTA` (§8.2, §14) |
| 10 | Quota-aware scheduling | Per-provider windows, fair share across Directors (§10.4.5) |
| 11 | Graceful degradation and queueing | `WAITING_FOR_QUOTA`, DLQ, reduced volume |
| 12 | Replaceable provider adapters | Adapter contracts, fail-closed routing |

**19.6.1 Evaluation duty.** Every free service ST depends on is registered with its measured
limits — duration, compute, storage, bandwidth, concurrency, quota window — plus its terms of
service, its commercial-use permission, and its behaviour at the ceiling. §8.3 requires the same
of every always-on component.

**19.6.2 A trial is never a dependency.** A trial has an expiry date recorded at adoption, and no
component may be designed so that losing the trial stops production. When free capacity is
exhausted ST must pause, queue, fall back to an approved free provider, or reduce production
volume — and must say which. Incurring a cost silently is a policy violation (§2.3, §8.3).

**19.6.3 No unlimited-free claim.** Unlimited free 24/7 compute at production scale is not claimed
anywhere in this document (§13.3). GitHub Actions and Codespaces remain engineering surfaces, not
the production control plane (§8.3).

### 19.7 24/7 cloud independence

The Owner's computer is never required for production or operational continuity; the browser is a
client of the control plane. The architecture separates seven planes, refining §8.1's three-layer
diagram without replacing it:

| # | Plane | Responsibility | Today |
|---|---|---|---|
| 1 | Persistent control plane | policy, identity, approvals, evidence, quotas, audit, scheduling | **NOT BUILT** as a cloud runtime (G12) |
| 2 | Director workspaces | per-Director memory, charter, calendar, queues, history | IMPLEMENTED (OFFLINE) |
| 3 | Production workers | claim → execute → checkpoint → report; restartable | IMPLEMENTED (OFFLINE) |
| 4 | Media storage | scripts, assets, renders, packages in cloud object storage | **NOT BUILT** — no bucket is bound |
| 5 | Publishing workers | gate-bound submission, receipt capture, reconciliation | CONTRACT-ONLY |
| 6 | Analytics and commercial operations | collection status, records, classified reporting | storage IMPLEMENTED (OFFLINE); no official collector |
| 7 | Monitoring and recovery | health, watchdogs, DLQ, restore drills | mechanisms IMPLEMENTED (OFFLINE); nothing deployed |

**Durable resume.** Every job carries durable state and resumes safely after worker interruption:
leases expire and are reclaimed, work is idempotent, and a killed worker never destroys a job
(§9 C4, §14).

**Resource envelope (new, normative).** Two measured figures are documented before phase 5 is
accepted: the **minimum** cloud resources that keep plane 1 online (a control plane answering
HTTPS, with database, scheduler and watchdog), and the **additional** resources required for
actual animation rendering (worker concurrency, encode duration, storage growth per finished
minute). Both are recorded with measurement date and conditions, and re-measured when the system
changes materially (§15.2 law 4). **Status: NOT BUILT.**

### 19.8 Capacity and acceptance measurements

Before ST is declared production-ready these measurements are executed and recorded. Each
produces its own evidence; a missing measurement is a missing acceptance, not an inferred pass.

| # | Measurement | Evidence produced | Pass condition |
|---|---|---|---|
| M1 | Complete 30-minute animated production | FFprobe duration, render manifest, QC verdict | Duration inside [1800, 3000] and inside the Director's target window; every scene real, none placeholder |
| M2 | Complete 50-minute animated production | The same at the upper bound | Duration inside [1800, 3000] and inside the 3000 s target window |
| M3 | Character and visual consistency | Character reference set plus frame comparisons across scenes and episodes | The same character is identifiable across scenes; no unexplained appearance drift |
| M4 | Audio and subtitle quality | Loudness and true-peak measurements, subtitle timing check | Ceiling −1.0 dBTP, delivery −2.5 dBTP / −14.0 LUFS, gate ±2.0 LU; subtitles aligned |
| M5 | FFprobe and technical QC | Inspection output bound to artifact hashes | Descriptor VERIFIED against a matching inspection |
| M6 | Asset storage and retrieval | Object-store round trip: write, hash, read back, hash match | Retrieved bytes hash-match the stored artifact |
| M7 | Worker restart and job recovery | Kill/restart drill log | No job lost, no double execution, resume from checkpoint |
| M8 | Concurrent Director isolation | Two Directors producing at once; cross-read attempts recorded | Neither can read the other's credentials, queues, media or analytics |
| M9 | Platform-specific packaging | Each destination package inspected against that platform's declared specifications | Each package satisfies its platform's codec, aspect, duration and metadata limits |
| M10 | Verified publishing receipts where authorised | Platform-native receipt stored against the artifact hash | A real receipt exists; submission is never reported as publication |
| M11 | Resource usage and actual cost | Measured compute, storage, quota and cost per completed minute | Every figure measured; unknown stays unknown |

**Maximum sustainable volume.** ST reports the **real** number of productions per period it can
sustain under available free capacity, derived from M11 and the platform quota ceiling — for
example the roughly six uploads a day a 10,000-unit YouTube Data API quota allows at 1,600 units
per upload — stated with its conditions. An aspirational throughput figure is prohibited (§13.3).

### 19.9 Acceptance definition

ST is **not** complete because the dashboard, schema, workflows or adapters exist (§15.1).
Acceptance requires durable evidence for every row:

| # | Acceptance condition | Evidence | Status (2026-12-04) |
|---|---|---|---|
| A1 | Cloud operations continue while the Owner's computer is off | A recorded unattended run (§9 C12) | **NOT MET** (G12) |
| A2 | Directors operate independently | Two Directors producing with isolated histories and configurations (§15 phase 3) | **NOT MET** |
| A3 | Social account configurations are isolated | Isolation tests, cross-read refusals, zero shared credentials | **PARTIAL** — isolation implemented and tested offline; no real account exists (G16) |
| A4 | A complete long-form animation is rendered and quality-checked | The M1/M2/M3/M4/M5 evidence pack | **NOT MET** — both recorded rehearsals failed at QC and no passing run exists since |
| A5 | Production jobs recover after interruption | The M7 drill | **NOT MET** — mechanisms exist offline only |
| A6 | Quotas and costs are controlled | M11 plus enforced caps and a verified wait/resume | **NOT MET** |
| A7 | Publishing occurs only through authorised integrations | Gate audit trail plus a real receipt | **NOT MET** — no account connected; no upload ever performed |
| A8 | Commercial records distinguish actual revenue from estimates | §11.3 classification applied to real records | **NOT MET** — the 9-class ledger schema and classification exist offline (`sql/049`, `src/commercial/**`); no real commercial record exists, so nothing is proven end to end |

### 19.10 Implementation gap register

Extends §15.3 (F1–F7) and §16.3. Nothing here is authorised to be built by this amendment; each
item needs an issue first (R5), and the Owner's authorisation where it touches credentials,
publishing, spending or the operating model.

| ID | Gap | Status | First action |
|---|---|---|---|
| G1 | Six-state distribution profile record (§10.4.2, F1) | NOT BUILT | Issue plus an additive migration; never edit 001–049 |
| G2 | Per-Director commercial records: monetisation, affiliate, sponsorship (§19.2) | IMPLEMENTED (OFFLINE) | `sql/049_commercial_ledger.sql` + `/api/commercial` contract-tested offline; live PG15 burn-in & connected account receipts pending |
| G3 | Verified capability matrix persistence (§19.2, F3) | DOCUMENTED ONLY | Issue; schema plus evidence ingestion |
| G4 | Shared platform-level quota accounting (§10.4.5, F2) | NOT BUILT | Issue; extends the per-Director quota ledger |
| G5 | Token refresh/rotation worker and revocation drill (F4) | NOT BUILT | Issue; needs a real credential to exercise |
| G6 | Character identity and consistent character references (§19.3) | NOT BUILT | Issue; character reference store bound into scene generation |
| G7 | World and story continuity beyond style profiles (§19.3) | PARTIAL | Issue; continuity store keyed per Director |
| G8 | Music and sound design (§19.3) | NOT BUILT | Issue; documented-licence music or original generation (Rule 12) |
| G9 | Dubbing and localisation (§19.3) | NOT BUILT | Issue; depends on multi-language production (§16.3) |
| G10 | Render, compute, storage, quota and cost accounting per completed minute (§19.3) | NOT BUILT | Issue; measurement fields on the production record |
| G11 | HERMES→ECC durable engineering request queue (§19.5) | IMPLEMENTED (OFFLINE) | `sql/048_ecc_engineering_queue.sql` + `/api/ecc` contract-tested offline; live PG15 execution pending |
| G12 | Cloud runtime: seven planes, deployment manifest, managed database, object storage, independent scheduler, watchdog (§19.7) | NOT BUILT | Issue plus OD-2 (provider choice), then a deploy manifest |
| G13 | Measured 30-minute and 50-minute long-form burn-in (§19.8 M1/M2) | NOT MET | Owner dispatch of `Rehearsal Evidence` at 1800 and 3000 |
| G14 | Capacity measurement and real sustainable volume (§19.8 M11) | NOT BUILT | Follows G13 |
| G15 | Acceptance evidence pack (§19.9 A1–A8) | NOT MET | Follows G12–G14 |
| G16 | Platform receipts and capability verification (§10.4.6) | CONTRACT-ONLY | Owner connects the first account; adapters are already contract-tested |

### 19.11 What this amendment does not do

- It changes **no** code, schema, migration, credential, workflow or deployment configuration.
- It changes **no** authority: every Owner-reserved decision in §4.3 remains reserved.
- It claims **nothing**: ST is not 24/7 operational, not autonomous, not monetised and not
  production-ready, and it has never completed a 30–50 minute production. The acceptance
  conditions in §19.9 are unmet except where marked.

---

## 20. Digital Marketing and Brand Collaboration Line

**Normative.** This section defines ST's second business line. It **extends** §1,
§2, §3, §5.2, §11 and §16 and replaces nothing; every earlier clause keeps its
full force. Every statement carries a §0.3 status label, and none of them asserts
that the capability exists.

### 20.1 Scope

ST is **one company with two connected business lines** (§2.5): (1) original
multi-platform media production and (2) digital marketing and brand collaboration.
The coupling is stated once and governs this whole section — **audiences make
brand work valuable; brand income funds production.** Neither line may borrow the
other's evidence: a production asset does not prove a campaign, and a campaign
record does not prove reach.

In scope for line 2:

| Format | What it is |
|---|---|
| Sponsored episode | An episode whose production or placement a brand pays for |
| Product integration | A product or service written into existing content |
| Dedicated promotional animation | A standalone animated piece made for a brand |
| Brand reel | The brand-promotion Reel already present in the episode package (§5.5) |
| Affiliate campaign | Content carrying trackable affiliate links for commission |
| Long-term brand partnership | A multi-campaign agreement with one brand |
| Campaign package | A bundled set of deliverables sold as one engagement |
| IP / character licensing | Licensing ST-owned characters or worlds for another party's use |
| Reporting to brands | Delivering performance evidence to the client after publication |

Out of scope here, because they are Owner acts rather than agent work: contacting
a real brand, accepting terms, signing, invoicing, spending and publishing
sponsored content (§20.2).

### 20.2 Roles and authority

| Role | May | May not |
|---|---|---|
| **Owner** | Approve outreach · sign contracts · accept terms · handle money · issue invoices · decide the sponsored share of the commercial calendar · approve every commercial policy | Delegate any of these by silence (§4.4) |
| **HERMES** | Find opportunities · research brands and programmes · prepare media kits and proposals · coordinate campaigns · track deliverables · draft Outreach requests for the Owner gate | Contact a real brand, accept terms, sign, invoice, publish sponsored content or spend without Owner approval |
| **Directors** | Judge brand fit for their own universe · own campaign creative · refuse an unfit brand · contribute audience evidence from their own verified records | Contact a brand, accept terms, sign, or publish sponsored content without Owner approval; override another Director's brand-fit exclusions |
| **ECC** | Build campaign tracking, disclosure checks and reporting systems · maintain the evidence and ledger plumbing | Hold brand credentials, approve creative, or act as the commercial decision maker |

**Drafting is free; committing is not.** HERMES and Directors may research, write,
price internally and prepare proposals as much as they like. They may **not**
contact a real brand, accept terms, sign anything, invoice, or publish sponsored
content without explicit Owner approval. This restates §4.3 in the terms this line
actually uses; it creates no new authority and removes none.

### 20.3 The marketing workflow — eight stages

Each stage has inputs, outputs, required evidence and a gate. A stage that cannot
produce its evidence stops honestly (§0.3, §13.2).

| # | Stage | Inputs | Outputs | Required evidence | Gate |
|---|---|---|---|---|---|
| 1 | **Discover and qualify** | Director charter and brand-fit profile · category exclusions · dated source records | Qualified prospect record with audience fit, brand-safety and category-conflict findings | Dated source records with URLs; the fit assessment names the category and the exclusion test it passed | Fit assessment exists, no exclusion conflict, and the brand is not a declared category conflict for that Director |
| 2 | **Prepare media kit and proposal** | **VERIFIED analytics only** (§11.3) · deliverables · pricing | Media kit and proposal, versioned | Every number traces to a platform-reported record with date and source; unknowns stay unknown | No projected, modelled or view-derived number may appear as reach, engagement or revenue |
| 3 | **Owner gate for outreach** | Proposal version | Owner approval to contact that exact prospect | Approval record bound to prospect identity and proposal version | **Owner approval required.** No agent may send anything commercial without it (§4.3) |
| 4 | **Negotiate and contract** | Owner-approved proposal · brand terms | Contract record and deliverable schedule | Executed contract reference held by the Owner | **Owner signs.** An agent may prepare, summarise and compare terms — never accept them |
| 5 | **Campaign production** | Brief · script · brand review notes · charter | Campaign assets and a QC verdict | The same QC gates as all content (§7 stage 5) **plus** a disclosure check record (§20.6) | QC passes **and** the disclosure check passes; brand review recorded; no placeholder passes |
| 6 | **Publish** | Approved campaign asset · disclosure text · destination | Platform receipt | §4.5 binding (artifact hash, destination, caption, links, disclosure) + the platform's paid-promotion label | **Existing approval gate, unchanged.** Missing disclosure means no approval and no publish |
| 7 | **Track and report** | Receipt · platform analytics · affiliate network data | Campaign performance record and brand report | Real platform data only; every figure labelled by §11.3 class | Every number is source-backed; unavailable metrics are reported as unavailable |
| 8 | **Settle and learn** | Invoice · payment confirmation · report | Payment record · reconciliation · renewal decision or case study | Payment date, currency and reference; reconciliation against the invoice | No revenue is recognised before the received payment is recorded (§11.4) |

### 20.4 Affiliate and licensing variants

The eight stages are the full-sponsorship path. Two lighter variants reuse them:

| Variant | Stages used | What changes |
|---|---|---|
| **Affiliate campaign** | 1, 2, 5, 6, 7, 8 (stage 3–4 compressed) | The Owner accepts the affiliate programme's terms once, as a contract of adhesion; the link set must pass the scanner (`createScannedAffiliateLink`), every link carries its disclosure verbatim, and commission is recorded only as `affiliate_commission` tied to an artifact hash with `disclosureVerified` true |
| **IP / character licensing** | 1, 3, 4, 8 | No media is published by ST; rights precede licensing (Rule 12), the licence record names the licensed assets, and `ip_licensing` programmes require `rightsVerified` before approval |

### 20.5 Connection to the media line

1. **The brand-promotion Reel is the default sponsor slot.** The package definition
   is unchanged — **1 main video + 2 content Reels + 1 brand-promotion Reel**
   (§5.5, §7.1). The brand Reel already exists as the package's fourth asset; this
   line assigns it the default commercial role. No fifth asset is added, and the
   one-logical-Reel-per-product rule (Rule 8) still applies.
2. **A commercial calendar prevents crowding out organic content.** Each Director
   has a calendar of commercial slots; the maximum sponsored share is an Owner
   decision and is not fixed by this document. Sponsored work cannot consume the
   slots an organic release plan needs.
3. **Every Director has a brand-fit profile** — permitted categories, exclusions,
   and any category exclusivity already granted to a brand — held as part of the
   charter (§5.2). A brand acceptable to one universe can damage another, so fit is
   never a house-wide setting.
4. **Campaign evidence joins the production evidence ledger** (§13.1): proposal,
   approval, contract reference, disclosure record, receipt, report and payment are
   append-only records in the same hash-chained ledger as production evidence.
5. **Commercial work never bypasses production law.** A paid episode goes through
   the same script, QC, approval and receipt gates as an organic one; being paid
   changes the disclosure, not the standard.

### 20.6 Disclosure as a blocking pre-publish check

1. Every sponsored and affiliate placement requires a disclosure appropriate to
   its platform, present **in the content** and in the metadata or caption.
2. The disclosure is bound to the exact artifact hash before approval and
   revalidated with every other binding immediately before execution (§4.5).
3. The check is **blocking**: a missing, unknown or mismatched disclosure produces
   no approval and no publish. It is a gate, not a warning.
4. **Legal-verification duty.** Applicable advertising-disclosure rules — for
   example India's ASCI guidance on influencer and advertising disclosures, and the
   US FTC's endorsement guides — and each platform's branded-content / paid-promotion
   settings **must be verified against the current official sources at the time of
   the campaign**. This blueprint deliberately does **not** paraphrase them as
   settled law, does not reduce them to a template list, and does not provide legal
   advice. Rules change; a recorded verification date is part of the evidence.
5. **Status: NOT BUILT as a publishing gate (2026-12-06).** Disclosure exists today
   at intake (link-bound disclosure strings and a bounded template catalogue) and in
   the ledger (`disclosureVerified` is required for `affiliate_commission`), but
   `src/publishing/publishingService.js` binds destination, caption snapshot,
   affiliate link ids and the artifact hash **without a disclosure field**, and no
   rejection code enforces one. Until that exists, this is a rule, not a control
   (§20.10, F13).

### 20.7 Financial model

§11.3's nine classes stay exactly as written and apply unchanged to this line. In
marketing terms:

| Figure | Class | Never to be confused with |
|---|---|---|
| Pipeline or pitch value | `estimated_revenue` / `potential_revenue` | Anything in P&L; these are excluded by construction (§19.10 G2) |
| Signed campaign value | `contracted_revenue` | Earned revenue; a signature is a commitment, not money |
| Delivered and invoiced work | `earned_revenue` | `received_payment`; an invoice is a claim, not a receipt |
| Platform-reported performance | `verified_platform_revenue` | Estimated reach or projected RPM |
| Affiliate commission | `affiliate_commission` | Any estimate; requires an artifact hash and a verified disclosure |
| Money in the account | `received_payment` | Promise, invoice or accrual |
| Infrastructure, tools | `operating_cost` | Provider consumption |
| Per-campaign provider use | `provider_cost` | Overhead |
| Result | profit/loss, derived only from the rows above | Any projection |

Laws: projected income is **never** displayed as actual income; a campaign record
creates no revenue by existing; a signed contract is `contracted_revenue` until
delivered; commission requires a delivered artifact; reconciliation follows every
payment; and estimated/potential figures stay outside P&L.

**Professional-advice boundary.** Invoicing, tax treatment, contract wording and
business-registration formalities depend on the Owner's own business registration
and jurisdiction. ST's repository provides **no** legal, tax or accounting advice,
and no agent may present generated text as such. Those activities need the Owner's
professional advisers.

### 20.8 Risks

| Risk | Why it matters | Who owns the mitigation |
|---|---|---|
| Undisclosed sponsorship | Breaks platform rules and advertising law; can remove the account and the audience | Owner + ECC (blocking disclosure check, §20.6) |
| Brand conflicts | A brand acceptable to one Director can damage another's universe or an existing exclusivity | Directors (brand-fit profile and exclusions, §20.5) |
| Over-promising reach | Proposal numbers become contractual expectations; failures become disputes | HERMES (verified analytics only, §20.3 stage 2) |
| Platform rule changes | Branded-content settings, disclosure tooling and monetisation rules change without notice | Owner + ECC (re-verification duty, §20.6 item 4) |
| Brand-safety incident | Association with harmful or unsafe material damages both parties | Directors + HERMES (qualification and brand review, §20.3) |
| Client payment disputes | Delivered work without a recorded contract, invoice and reconciliation is uncollectable | Owner (contract, invoice, reconciliation, §20.3 stages 4 and 8) |

### 20.9 Sequencing

| Horizon | What happens |
|---|---|
| **Now** | The first real private JARVIS episode on YouTube (§10.4.9; #264). No marketing work is executed. |
| **Next** | Public publishing, official analytics collectors, the first real audience — the precondition for any brand claim |
| **Later** | The marketing line, in this order: (a) documentation and the brand-fit model; (b) campaign tracking and disclosure checks; (c) real outreach — each only after the previous step's evidence exists |

**Prohibition (normative).** Agents must not build brand workflows — outreach
automation, proposal generation, campaign automation, brand reporting, invoicing —
**before real content has been published and an audience exists**, unless the Owner
explicitly approves that work. Documentation, analysis and design may proceed at
any time. This is the same sequencing law as §15.2: do not sell an audience that
does not exist, and do not build the machinery for selling it first.

### 20.10 Implementation status — audit of 2026-12-06

> **Basis:** code-and-record inspection of `main` at `4b3384b`. Test files were read;
> no suite was re-executed for this document and no database, credential or
> platform was available to it. A test file's existence is not a passing run.

| Capability | Status | Evidence / where it lives |
|---|---|---|
| Campaign intake with Rule 8/9/15 gates, deterministic ids and tamper detection | IMPLEMENTED (OFFLINE) | `src/promotion/campaignIntake.js`, `src/promotion/campaignIntakeRegistry.js`; `tests/campaignIntake.test.js` |
| Affiliate link security scanner and bounded disclosure-template catalogue | IMPLEMENTED (OFFLINE) | `createScannedAffiliateLink`, `canonicalDisclosureTemplates` in `src/promotion/campaignIntake.js`; `src/promotion/promotionPolicy.js`; `tests/promotion.test.js` |
| Per-Director commercial programme records with Owner approval and rights gates | IMPLEMENTED (OFFLINE) | `src/commercial/commercialLedger.js`, `src/commercial/postgresCommercialRepository.js`, `sql/049_commercial_ledger.sql`, `src/api/commercialRouter.js` |
| Nine-class ledger, append-only, estimates excluded from P&L | IMPLEMENTED (OFFLINE) | `sql/049` (append-only trigger), `summarizeFinancialLedger` in `src/commercial/commercialLedger.js`; `tests/commercialLedger.test.js` |
| Brand-promotion Reel as the package's fourth asset, with paid-campaign and integration modes | IMPLEMENTED (OFFLINE) | `src/production/reelPlan.js`, `src/pipeline/reelsStage.js`, `brandReelArtifact` in `src/production/mediaPackageManifest.js`, `src/pipeline/packagingQc.js`, `src/media/episodeCompleteness.js`, `scripts/real_media_rehearsal.mjs` |
| Disclosure strings bound to affiliate links; `disclosureVerified` required for commission entries | IMPLEMENTED (OFFLINE) | `src/promotion/campaignIntake.js`; `validateLedgerEntryInput` in `src/commercial/commercialLedger.js` |
| **Disclosure as a blocking pre-publish check in the publishing gate** | **NOT BUILT** | `src/publishing/publishingService.js` binds destination, caption snapshot, affiliate link ids and artifact hash but has **no disclosure field**; `sql/043_hermes_publishing_approvals.sql` has no disclosure column; no rejection code exists |
| Per-Director brand-fit profile and category exclusions | NOT BUILT | No code or schema; specified by §5.2 and §20.5 |
| Opportunity discovery and qualification (audience fit, brand safety, category conflict) | NOT BUILT | Documented as a HERMES duty (§19.4); no discovery or qualification record exists |
| Media kit and proposal generated from VERIFIED analytics | NOT BUILT | Analytics storage exists offline (`sql/027`, `src/analytics/**`) but there is no official collector (§16.3) and no proposal generator |
| Owner outreach gate record | NOT BUILT | The decision is reserved (§4.3) but no outreach-request object exists to gate |
| Negotiation, contract and deliverable records | NOT BUILT | No contract schema; OD-4 (§18.2) still open |
| Brand review within campaign production | NOT BUILT | The §7 lifecycle has no brand-review stage |
| Click / conversion tracking and brand reporting | NOT BUILT | No link or conversion collector; §7 stage 8 analytics collection is also not built |
| Invoicing, payment receipt and reconciliation | NOT BUILT | The ledger has a `received_payment` class only; no invoice or reconciliation record |
| Commercial calendar and sponsored-share control | NOT BUILT | `sql/029` holds the production schedule only; no commercial slot model |
| IP / character licensing workflow | PARTIAL | The `ip_licensing` stream and `rightsVerified` gate exist offline (`src/commercial/commercialLedger.js`, `sql/049`); no licence record or licensed-asset manifest exists |
| Affiliate programme registry (network, terms, commission rate) | NOT BUILT | Links are scanned; the programme they belong to is not modelled |

**Conclusion for this line.** Line 2 today consists of **offline contracts and a
ledger**, not a marketing business: intake refuses unsafe affiliate links, the
ledger refuses to mix estimates with actuals, and the package already carries a
brand Reel slot. There is no brand client, no campaign, no contract, no disclosure
gate at publishing, no reporting and no payment. ST is **not** monetised (§19.11).

### 20.11 Future work (F8–F19, not authorised now)

Continues §15.3's numbering. **Nothing here is implemented by this revision**, and
each item needs an issue first (R5) plus the Owner's authorisation where it touches
credentials, publishing, spending or the operating model.

| ID | Future task | Notes |
|---|---|---|
| F8 | Per-Director brand-fit profile: permitted categories, exclusions, exclusivity | Charter field with an additive migration; extends §5.2 and §20.5 |
| F9 | Brand opportunity and qualification records | Prospect, source records, fit assessment, category-conflict result (§20.3 stage 1) |
| F10 | Media kit and proposal generator bound to VERIFIED analytics | Refuses when a figure has no platform-reported source (§20.3 stage 2) |
| F11 | Outreach request object and Owner approval gate | Reserved decision record bound to prospect + proposal version (§20.3 stage 3) |
| F12 | Contract, terms and deliverable records | Holds the Owner's signature reference; no agent write path to acceptance (§20.3 stage 4) |
| F13 | **Disclosure field and blocking check in the publishing gate** | Additive approval field plus a rejection code; the highest-priority gap in this section (§20.6 item 5) |
| F14 | Brand review stage in campaign production | Adds a recorded brand-review verdict to the §7 lifecycle without weakening QC |
| F15 | Campaign tracking collector (links, clicks, conversions) and brand report | Real platform/network data only; unknown stays unknown (§20.3 stage 7) |
| F16 | Invoice, payment-receipt and reconciliation records | Extends the ledger; keeps `received_payment` distinct from earned (§20.7) |
| F17 | Commercial calendar and sponsored-share control | Per-Director slots with an Owner-set maximum sponsored share (§20.5) |
| F18 | Licence record and licensed-asset manifest for IP licensing | Rights precede licensing (Rule 12); ties to `ip_licensing` (§20.4) |
| F19 | Affiliate programme registry and per-platform disclosure-template registry with review dates | Records the legal-verification date required by §20.6 item 4 |

### 20.12 Conflicts found and how they were resolved

| # | Conflict | Resolution |
|---|---|---|
| 1 | §16.3 said "No revenue, commission, sponsorship or licensing schema exists", while §19.10 G2 records the commercial ledger as IMPLEMENTED (OFFLINE) with `sql/049` | §16.3 corrected to state that the schema exists offline and that no real record exists. G2 was the accurate entry; the status claim, not the schema, was stale |
| 2 | §19.9 A8 said the same thing ("no revenue schema exists") as a reason for NOT MET | A8 kept **NOT MET**, with the reason corrected to "schema exists offline; no real commercial record exists". The acceptance is not weakened, only its stated cause |
| 3 | §4.5 requires the publishing binding to include *disclosure*, but `src/publishing/publishingService.js` and `sql/043` carry no disclosure field | The **rule is kept unchanged** (§4.5, §7 stage 6, §20.6); the **implementation status is corrected to NOT BUILT** and recorded as F13. The document was not weakened to match the code |
| 4 | A brand-promotion Reel could be read as an extra asset beyond the package | No conflict in fact: §5.5's package is 1 main + 2 content Reels + 1 brand Reel, and §20.5 assigns the existing brand Reel its commercial role. The definition is untouched and no asset is added |
| 5 | §11.1 lists five revenue engines, §2.5 now describes two business lines | They are different axes, not rivals: lines are organisational (who does what), engines are revenue mechanics. §20.3–§20.7 map every marketing stage onto the existing engines and classes; no engine is added or removed |

### 20.13 What this section does not do

- It changes **no** code, schema, migration, credential, workflow or deployment configuration.
- It creates **no** authority: the Owner remains the only party who may approve
  outreach, sign, accept terms, invoice or publish sponsored content (§20.2, §4.3).
- It claims **nothing**: there is no brand client, campaign, contract, disclosure
  gate, report or payment. ST is not monetised, not operational and not
  production-ready, and this line is not running.

---

## 21. Director Publishing Slots and Production Charts

**Normative.** This section records the Owner's 2026-12-07 requirement that each of
the 50 Director slots owns its **own set of six publishing platform slots**, and
specifies the charts the Owner wants over them. It **extends** §5.3, §10.1–§10.4,
§13 and §16 and replaces nothing; every earlier clause keeps its full force. Every
statement carries a §0.3 status label, and **none** of them asserts that a slot is
configured, that a platform is live, or that the charts exist.

### 21.1 The slot model

Fifty Directors, six slots each: **50 × 6 = 300 independent slots**.

| Slot | Abbrev | Routing key | Format | Account and shared resource |
|---|---|---|---|---|
| 1 | `YT` | `youtube` | Long-form | The Director's own YouTube account; the Google Cloud project quota |
| 2 | `Shorts` | `youtube` (format `youtube_shorts`) | Vertical short | **The same** YouTube account, credential set and project quota as slot 1 (§21.4) |
| 3 | `IG` | `instagram` | Reels | The Director's Instagram account through the Meta app |
| 4 | `FB` | `facebook` | Page video | The Director's Facebook Page through the Meta app |
| 5 | `Snap` | `snapchat` | Spotlight | The Director's Snapchat account |
| 6 | `Bili` | `bilibili` | Archive / long-form | The Director's Bilibili account |

**What “independent” means here.** Each slot carries its own status, its own
credential *reference* (an opaque locator, never a token — Rule 17), its own quota
consumption record, its own receipts and its own error history. Independence is
about records and failure domain, not about inventing accounts: slots 1 and 2 are
the single exception that shares one underlying account, and even there the two
slots keep separate status, receipts and error history.

**Capacity, not population.** The 300 slots exist as capacity from the moment a
Director row exists (§5.3, §13.3). Claiming 300 slots exist is not a claim that any
of them is configured, connected or publishable.

**Status: DOCUMENTED ONLY.** No slot row, slot table, slot id or slot status is
persisted anywhere in the repository (§21.9).

### 21.2 Slot identity and the status lifecycle

**Identity.** A slot is identified by the pair `(director_id, slot)` with
`slot ∈ {1,2,3,4,5,6}`. The pair is unique; a slot cannot be transferred between
Directors, and re-pointing it at a different account is a charter amendment with an
audit event (§10.4.8).

**The six statuses.** Restated for slots; §10.4.2 remains their normative definition.

| Status | Slot meaning |
|---|---|
| `not_configured` | No account reference recorded for this Director and this slot |
| `access_unverified` | An account reference exists; capability and permissions are unproven |
| `credentials_pending` | OAuth started, or platform review/approval outstanding |
| `approved_private_only` | Authorized, but only private/unlisted publishing is permitted |
| `live_enabled` | A stored **real** platform receipt exists for this exact slot |
| `suspended` | Blocked by the platform, a quota, a policy or the Owner, with a stated reason |

**Rules.**

1. Every slot starts at `not_configured`. `access_unverified` is also a legal
   starting state when an account reference is recorded but nothing is proven.
2. A slot advances only on evidence: a recorded account reference, a verified
   permission grant, or a real receipt. No slot is ever inferred into
   `live_enabled` from a sibling slot, a neighbouring Director or a successful
   submission elsewhere.
3. `suspended` is reachable from any state and must always record why.
4. Every transition writes an audit event.
5. A revoked or suspended slot cannot be silently re-enabled (§10.4.8).
6. **Failure isolation.** A rejection, suspension, expired credential or error in
   one slot leaves the other five slots of that Director and all 294 slots of the
   other 49 Directors untouched. The one exception is a genuinely *shared*
   platform resource (§10.4.5): the YouTube Data API quota belongs to the Google
   Cloud project, so its exhaustion may slow both YouTube slots of every Director.
   That is reported as the honest durable wait `WAITING_FOR_QUOTA`, never as a slot
   failure, and it is never worked around by multiplying projects (§10.4.5).

**Reconciliation with the existing enums — do not replace them.** The six-state set
is **new as a persisted concept** and must not be substituted for the enums that
already exist: account connection status `unconfigured | connected | expired |
disconnected` (`sql/003`), profile status `draft | active | suspended` (`sql/003`),
and provider status `not_configured | configured | unverified | connection_failed`
(`sql/022`). Those enums stay authoritative for their own records. Persisting a
slot status requires an issue first (R5) and an **additive** migration with an
explicit, documented mapping — never an edit of an applied migration, and never a
silent 1:1 rename (F20).

Two honest precisions about “new”. The lifecycle is not new to the *blueprint*: it
was introduced as a contract by §10.4.2 in v2.1. And since `9af27d7` the Owner
dashboard derives **five** of the six states at read time — `not_configured`,
`credentials_pending`, `approved_private_only`, `live_enabled`, `suspended` — in
`src/analytics/evidenceDashboardAnalytics.js`. What does not exist is a persisted
slot record or a database enum, and `access_unverified` is not derived at all.

### 21.3 Directors: named, planned and unassigned

Launch order requested by the Owner (slots 4–9 are provisional):

| Slot | Director | Registry fact |
|---|---|---|
| 1 | JARVIS | `active` |
| 2 | LAKME | `active` |
| 3 | AADI | `suspended` — `PENDING_OWNER_ACTIVATION` |
| 4 | COSMOS | `suspended` — `PENDING_OWNER_ACTIVATION` |
| 5 | AI NEWS | `suspended` — `PENDING_OWNER_ACTIVATION` |
| 6 | NEWTON | `active` |
| 7 | TECH MASTER | `suspended` — `PENDING_OWNER_ACTIVATION` |
| 8 | SHERLOCK | `active` |
| 9 | CHRONOS | `suspended` — `PENDING_OWNER_ACTIVATION` |

Every one of the nine names above already exists in the canonical registry seeded by
`sql/034_canonical_director_seed.sql`; none is invented by this section. The
registry also holds a tenth row, `BUTTERFLY` (`suspended`,
`PENDING_OWNER_ACTIVATION`), which the launch list does not name — see conflict 2 in
§21.12. Seat order is a launch decision; the registry, not this table, is
authoritative for identity and status.

**Unassigned capacity.** Slots 11–50 (and slot 10, pending the Owner's confirmation
in §21.12) exist as capacity only. They are rendered as **“Unassigned”**: no name,
no channel, no account and no slot status is invented for them, and an unassigned
card is never clickable.

**Status: DOCUMENTED ONLY.** The registry and its cap are implemented (§21.9); the
slot sets, and any `Unassigned` rendering, are not.

### 21.4 YouTube Shorts: one destination or two? (open decision OD-5)

**What the code does today** (audited 2026-12-07 on `9af27d7`):

- The **routing** vocabulary is exactly five destinations — `SUPPORTED_DESTINATIONS`
in `src/publishing/destinationPublisherRouter.js` is `youtube`, `instagram`,
`facebook`, `snapchat`, `bilibili`, and an unknown destination fails closed. The
approval boundary matches it: `src/publishing/publishingApprovalRepository.js`
accepts one to five destinations from that same set, and `sql/047_five_platform_support.sql`
constrains `publish_destinations.platform`, `owner_analytics_records.platform` and
`forge_publishing_approvals.destinations` accordingly.
- The **package** vocabulary is six terms — `PACKAGE_DESTINATIONS` in
`src/jarvis/packageProfileManifest.js` is `youtube`, `bilibili`, `youtube_shorts`,
`instagram_reels`, `facebook_reels`, `snapchat_spotlight`, and `REEL_DESTINATIONS` in
`src/production/reelPlan.js` is its short-form subset.
- **Shorts is modelled as a format on the YouTube account, not as an account.**
`src/forge/directorIsolation.js` holds `DIRECTOR_ACCOUNT_PLATFORMS` = `instagram`,
`facebook`, `youtube`, `snapchat`, `bilibili` (five accounts), defines
`YOUTUBE_SHORTS_FORMAT = "youtube_shorts"`, and resolves that format to the
Director's **own `youtube` connection** with `format: "youtube_shorts"`.
- The dashboard already treats Shorts as its own column: `MATRIX_PLATFORMS` in
`src/analytics/evidenceDashboardAnalytics.js` lists `youtube`, `shorts`,
`instagram`, `facebook`, `snapchat`, `bilibili`, maps a `shorts` cell onto the
YouTube destination, and counts YouTube and Shorts receipts together for the
YouTube cells.

So the Owner is counting six **slots**; the code routes five **destinations** and
labels the sixth term at package level. Those are different axes, and the
reconciliation is the decision below.

**Option A — one destination plus a format field (recommended).**

| | |
|---|---|
| Shape | `youtube` stays the only YouTube routing key; `youtube_shorts` is a *format* on it. Two slots (1 and 2) sit on one account and one credential set |
| Gives | The Owner's six slots exactly; one OAuth consent; one project quota to account for; the router contract, approval boundary and `sql/047` constraint remain unchanged; matches what the code already does for isolation and analytics |
| Costs | A Shorts receipt and a long-form receipt share a destination key, so per-slot attribution must be carried by the format/slot reference, not by the platform column; a slot-aware adapter must decide the upload type from the format |

**Option B — a sixth routed destination `youtube_shorts`.**

| | |
|---|---|
| Shape | `SUPPORTED_DESTINATIONS` grows to six; a short has its own destination and its own publisher binding |
| Gives | Cleanest possible fail-closed routing per format; per-slot attribution is implicit in the destination |
| Costs | Two destinations would still resolve to **one** OAuth token and **one** Google Cloud project quota, so independence is appearance, not fact; it requires an issue plus an additive migration for the `sql/047`-style CHECK constraints, a sixth adapter binding, an approval count change (1–5 → 1–6), and matching changes in `DIRECTOR_ACCOUNT_PLATFORMS`/`sql/003` semantics — all of which touch the publishing boundary the Owner has deliberately kept narrow |

**Recommendation: Option A.** Two slots, one YouTube destination, format as the
discriminator. It satisfies the Owner's six-slot definition without widening the
five-destination constraint, and it keeps “one credential set per Director per
platform” (§10.4.3) literally true for YouTube instead of creating a second
credential that does not exist.

**This is an open decision, not a silent choice.** It is recorded as **OD-5** in
§18.2. Until the Owner decides:

1. the **five-destination constraint stays authoritative** (§10.1, §10.3 item 7,
   §10.4.1, `sql/047`);
2. `youtube_shorts` remains a package/reel **format label**, never a routed
   destination and never a sixth account;
3. **no code and no schema change** is made for either option.

**Honest gap.** Because the approval boundary accepts only the five destinations, a
Shorts release cannot today be requested as `youtube_shorts` through publishing
approval; the package plan labels it, and the isolation layer resolves it to the
YouTube account, but the approval record has no format field (F26).

### 21.5 The six production charts — specification

Definitions only. None of these charts is implemented by this section, and a chart
that has no honest source renders an empty state instead of a number.

| # | Chart | Question it answers | Source today | Status |
|---|---|---|---|---|
| 1 | **Slot grid** | Which of a Director's six slots are configured, and how far? | No slot source exists; closest is the derived matrix in `evidenceDashboardAnalytics.js` | NOT BUILT |
| 2 | **Pipeline status** | Where are this Director's episodes, stage by stage? | `pipeline_events`, `production_releases`, evidence ledger | IMPLEMENTED (OFFLINE) |
| 3 | **Publishing receipts over time** | What was actually published, per Director and platform? | `publishing_receipts` joined to `publishing_requests` | IMPLEMENTED (OFFLINE) |
| 4 | **Owner approval queue** | What is waiting for the Owner, for how long, and is the five-hour window running? | `forge_publishing_approvals`, `src/publishing/hermesPublishingTimeout.js` | IMPLEMENTED (OFFLINE) |
| 5 | **Quota and cost** | What capacity and spend are consumed, and by whom? | `provider_quota_limits`, `provider_quota_reservations`, `production_cost_telemetry` | IMPLEMENTED (OFFLINE), gaps below |
| 6 | **Performance per Director** | What did verified analytics report? | `owner_analytics_records` only — no official collector | NOT BUILT |

**Chart 1 — slot grid.** 50 Director cards, each with its own six tiles. Counter
`N/6 configured` counts slots at `approved_private_only` or `live_enabled` only.
Fields per tile: slot id, abbreviation, status, account handle (or a dash), receipt
count, last error code, last transition time. Empty state: “No slots configured
for this Director”. Never renders `0` receipts as a success signal (§21.6).

**Chart 2 — pipeline status.** Episodes per stage in the §7 order
(`script → voice → visuals → render → qc → awaiting_approval → published`), with
stuck detection and elapsed time in the current stage. A stage with no event is
empty, not zero. Implemented offline in `loadEvidenceDashboardAnalytics`
(`pipelineByDirector`) and rendered by `src/components/OverviewLedgerCharts.tsx`.

**Chart 3 — receipts over time.** Counts **confirmed platform receipts only**
(§10.3 item 6: submission is never publication). Series per Director, broken down
by platform and by public/private mode. A pending review is shown as pending, never
as a receipt. Sources: `publishing_receipts` (`platform_post_id`, `platform_url`,
`provider_response_sha256`, `received_at`) joined to `publishing_requests`
(`destination`, `mode`, `status`).

**Chart 4 — Owner approval queue.** Pending items with age, the five-hour window
state (`hermesPublishingTimeout.js`), and what each is waiting on. Age is measured
from the stored timestamp; an unknown timestamp stays `unknown`.

**Chart 5 — quota and cost.** Four separate things, never one blended number:
(a) the **shared YouTube Data API project quota** with fair allocation across
Directors (§10.4.5); (b) Meta, Snapchat and Bilibili per-account limits;
(c) free-tier provider usage; (d) recorded cost and cost per completed minute from
`production_cost_telemetry`, where unmeasured values stay `NULL`/unknown rather
than `0` (`sql/051`). Fair-share allocation is **NOT BUILT** (§19.10 G4, F2/F23);
the chart must therefore say “shared quota not yet accounted” instead of implying
300 independent quotas.

**Chart 6 — performance per Director.** Later only, once an audience exists
(§20.9): verified platform analytics per Director, from an official collector that
does not exist (§16.3, F7/F28). Until then the chart is an empty state, and any
internal projection is labelled as a projection and never drawn as actual.

### 21.6 Slot-grid layout rules

1. **One card per Director**, 50 cards, ordered by launch order (§21.3) and then by
   slot number; unassigned cards last.
2. **Six tiles per card in a 3 × 2 grid**, fixed order: `YT`, `Shorts`, `IG`, `FB`,
   `Snap`, `Bili`.
3. **Status colour plus text.** Colour is never the only carrier: each tile shows
   its abbreviation, a status word, and an accessible label of the form
   “JARVIS — YouTube Shorts — not configured”.
4. **Six colours**: `not_configured` neutral grey; `access_unverified` outlined
   slate; `credentials_pending` blue; `approved_private_only` amber; `live_enabled`
   green; `suspended` red. A colour alone never distinguishes two states.
5. **`N/6 configured`** counts only `approved_private_only` and `live_enabled`.
6. **“None yet”, not zero.** A Director with no receipts shows “none yet”; the
   number `0` is never styled as a success or a green metric.
7. **Unassigned is visibly different** and inert: dashed border, “Unassigned”
   label, no status colour, no counter, no click target.
8. **No secrets.** A tile may show a public handle; it never shows a token, locator
   or client id (§10.4.3, Rule 17).

### 21.7 Data contract

Every chart reads from **read-only** sources over the evidence ledger, receipts,
quota ledger and analytics store. The laws:

1. **No hand-entered or placeholder numbers.** Every series has a stated source;
   if the source is empty or absent, the chart renders an honest empty state.
2. **Projected is never actual.** Estimates, forecasts and internal targets are
   labelled and visually distinct; they never enter an actual series (§11.3, §20.7).
3. **Confirmed receipts only** for publishing counts.
4. **Unknown stays unknown**; `NULL` is not coerced to `0`.
5. **Owner-scoped reads.** Every query is bounded by `owner_id`; a response is
   `no-store` (the existing `/api/dashboard/ledger-charts` sets `Cache-Control: no-store`).
6. **Charts do not write.** No chart path may create, mutate or “fix” a record.

| Chart | Existing sources (today) | Fields | Refresh | Empty state | Readers |
|---|---|---|---|---|---|
| 1 Slot grid | **None persisted.** Precedents: `youtube_director_accounts`, `social_director_accounts`, `publish_destinations`, `publishing_receipts`; `director_capabilities` is queried but **no migration creates it** (conflict 7) | `director_id`, `slot`, `status`, `account_handle`, `receipt_count`, `last_error_code`, `updated_at` | On load | “No slots configured” | Owner; HERMES status-only; Director own row |
| 2 Pipeline | `pipeline_events`, `production_releases`, `evidence_events` | `release_id`, `stage`, `status`, `created_at`, `job_id` | On load | “No pipeline events” | Owner; HERMES; Director own row |
| 3 Receipts | `publishing_receipts` ⋈ `publishing_requests` | `destination`, `mode`, `status`, `platform_post_id`, `received_at` | On load | “No confirmed receipts” | Owner; HERMES; Director own row |
| 4 Approval queue | `forge_publishing_approvals` (+ deadline leases) | `status`, `created_at`, `deadline_at`, `owner_response_at`, `destinations` | On load, and after any decision | “Queue empty” | Owner; HERMES |
| 5 Quota and cost | `provider_quota_limits`, `provider_quota_reservations`, `production_cost_telemetry` | `usage_count`, `reserved_count`, `reset_at`, `cooldown_until`, `provider_quota_usage`, `recorded_cost_minor`, `cost_per_completed_minute_minor` | On load | “No measured usage” / “shared quota not yet accounted” | Owner; HERMES aggregates |
| 6 Performance | `owner_analytics_records` only | `platform`, `recorded_at`, metrics as reported | Not collected | “No verified analytics” | Owner; Director own row |

**Future read-only views (F21).** Today the analytics module runs allowlisted
`SELECT`s directly against tables; the repository contains **no SQL views**
(`grep 'CREATE VIEW' sql/` → none). The chart contract above is what those views
must expose, per chart, with the same empty-state and no-write rules.

### 21.8 Isolation and permissions

- A Director may read **only its own six slots**, and only status, handle and
  counts — never another Director's rows, never a credential.
- HERMES may read status and counts across Directors to manage the fleet; it never
  sees a secret, locator or platform token (§10.4.3, Rule 17).
- Only the Owner may change a slot's configuration or status; account ownership is
  Owner-reserved (§4.3).
- Credentials live only in the secrets broker; PostgreSQL keeps an opaque locator.
  A cross-Director read is indistinguishable from a missing credential.
- Existing RLS policies (`sql/038`, `sql/039`, `sql/040`, `sql/045`, `sql/051`,
  `sql/052`) are the base to extend; **no slot-level read path exists today** (§21.9).

### 21.9 Implementation status — audit of 2026-12-07

> **Basis:** code-and-record inspection of `main` at `9af27d7`. Test files were
> read; no suite was re-executed for this section and no database, credential or
> platform was available to it.

| Capability | Status | Evidence / where it lives |
|---|---|---|
| 50-Director cap and rejection of Director 51 | IMPLEMENTED (OFFLINE) | `sql/001` trigger `agents_max_50` raising `AGENT_CAP_REACHED`; `ACTIVE_DIRECTOR_CAP = 50` and `ACTIVE_DIRECTOR_CAP_REACHED` in `src/catalog/canonicalDirectorRepository.js`; advisory lock `active_director_cap` in `sql/032`; `tests/canonicalDirectorLifecycle.test.js` |
| Canonical Director registry (10 rows: the nine named here + `BUTTERFLY`) | IMPLEMENTED (OFFLINE) | `sql/034_canonical_director_seed.sql`, `src/catalog/canonicalDirectorRepository.js` |
| Five routed destinations, fail-closed | IMPLEMENTED (OFFLINE) | `SUPPORTED_DESTINATIONS` in `src/publishing/destinationPublisherRouter.js`; `tests/destinationPublisherRouter.test.js` |
| `youtube_shorts` as a package/reel format label | IMPLEMENTED (OFFLINE) | `PACKAGE_DESTINATIONS` in `src/jarvis/packageProfileManifest.js`; `REEL_DESTINATIONS` in `src/production/reelPlan.js`; `tests/packageProfileManifest.test.js` |
| Shorts resolved to the Director's own YouTube account with a format marker | IMPLEMENTED (OFFLINE) | `DIRECTOR_ACCOUNT_PLATFORMS`, `YOUTUBE_SHORTS_FORMAT`, `resolvePublishingAccount` in `src/forge/directorIsolation.js` |
| Director × platform matrix deriving five of six slot states | IMPLEMENTED (OFFLINE) | `MATRIX_PLATFORMS`, `computePlatformCell`, `platformMatrix` in `src/analytics/evidenceDashboardAnalytics.js`; rendered by `src/components/OverviewLedgerCharts.tsx`; served by `src/api/dashboardAnalyticsRouter.js` (`/api/dashboard/ledger-charts`, owner-authenticated) |
| Pipeline-status chart | IMPLEMENTED (OFFLINE) | `pipelineByDirector` in `src/analytics/evidenceDashboardAnalytics.js` |
| Receipts-over-time chart (confirmed receipts only) | IMPLEMENTED (OFFLINE) | `receiptsOverTime` over `publishing_receipts` ⋈ `publishing_requests` |
| Approval queue with age and five-hour window | IMPLEMENTED (OFFLINE) | `approvalQueue`, `FIVE_HOURS_MS`; `src/publishing/hermesPublishingTimeout.js` |
| Quota and cost aggregates | IMPLEMENTED (OFFLINE), partial | `quotaAndCost` over `provider_quota_limits` and `production_cost_telemetry` (`sql/051`); no fair-share account of the shared YouTube project quota |
| **Persisted slot record** (`(director_id, slot)`, status, credential ref) | **NOT BUILT** | No table, row, enum or view; only the read-time derivation above |
| Slot-status database enum and its mapping to `sql/003`/`sql/022` | NOT BUILT | Requires an issue and an additive migration (F20) |
| `access_unverified` state | NOT BUILT | Contract only (§10.4.2); not derived by the analytics module |
| 50-card slot grid with `N/6` counter and accessible labels | NOT BUILT | The matrix shows Directors with channels/accounts only; no 50-card grid, no `N/6` |
| Read-only SQL views for the six charts | NOT BUILT | No `CREATE VIEW` anywhere in `sql/` |
| Shared YouTube project quota with per-Director fair share | NOT BUILT | §19.10 G4, §15.3 F2 |
| Per-Director read path for slots (RLS) | NOT BUILT | Dashboard is Owner-authenticated only; RLS base exists, slot scope does not |
| Verified performance per Director | NOT BUILT | No official analytics collector (§16.3) |
| Shorts request through the approval boundary | NOT BUILT | Approval accepts the five destinations only (F26) |

**Conclusion for this section.** What exists is a **contract plus a read-time
matrix**, not a slot system: five of six states are derived from account rows for
whatever Directors have records, and nothing persists a slot. No slot is
configured, no platform is live, and the grid the Owner asked for does not exist.

### 21.10 Future work (F20–F29, not authorised now)

Continues §15.3 (F1–F7) and §20.11 (F8–F19). **Nothing here is implemented by this
revision**; each item needs an issue first (R5) and the Owner's authorisation where
it touches credentials, publishing, spending or the operating model.

| ID | Future task | Notes |
|---|---|---|
| F20 | Persisted slot profile `(owner_id, director_id, slot)` with the six-state status, additive enum and documented mapping to `sql/003`/`sql/022` | Extends F1; never edits an applied migration |
| F21 | Read-only SQL views for the six charts, matching §21.7 field for field | Views only; no write path |
| F22 | 50-card slot grid with `N/6`, six colours, accessible labels and `Unassigned` cards | Consumes F20/F21; no number without a source |
| F23 | Shared YouTube Data API project-quota accounting with fair share, reserved headroom and wait-and-resume | Extends F2 and §19.10 G4 |
| F24 | Per-Director read path for its own slots, with an RLS policy and a cross-Director denial test | Extends the existing RLS set |
| F25 | Slot-level quota and cost attribution, separating YouTube long-form from Shorts | Needs the format/slot reference on usage and receipts |
| F26 | Shorts publishing path once OD-5 is decided — format field on the approval record, or a sixth destination | Depends on the Owner's OD-5 decision |
| F27 | Receipt normalisation to `(platform, format, slot)` so per-slot counts are exact | Feeds charts 1 and 3 |
| F28 | Verified per-Director performance chart from an official collector | Depends on §16.3's missing collector |
| F29 | Unassigned-slot rendering and capacity administration for slots 11–50 | No invented names or statuses |

### 21.11 Sequencing and prohibition

**Now.** JARVIS on **YouTube only** (slot 1). The slot model, the six charts and the
grid layout in this section are **documentation** until a real episode publishes and
a real receipt exists.

**Next.** JARVIS slot 2 (Shorts) once OD-5 is decided and the approval path carries
a format; then JARVIS's remaining slots, one at a time, each only after the previous
one produced a real receipt.

**Later.** A second Director's slot set; then further Directors. 300 slots is
capacity, not a roadmap.

**Prohibited until the Owner approves, in writing:**

1. building the other 299 slots, or any slot for a Director that is not in launch
   order;
2. building the slot grid, its views or its API before a slot source exists;
3. adding Instagram, Facebook, Snapchat or Bilibili adapters or account bindings
   beyond what already exists;
4. inventing an account, handle, credential, receipt or status for any slot or any
   unassigned Director;
5. changing the five-destination constraint, the approval boundary or any applied
   migration to make the six-slot view easier to draw.

### 21.12 Conflicts found and how they were resolved

| # | Conflict | Resolution |
|---|---|---|
| 1 | The Owner counts **six** slots (Shorts separate); the code routes **five** destinations | Both options documented in §21.4 with trade-offs, Option A recommended, recorded as **OD-5**. The five-destination constraint stays authoritative until the Owner decides; no code or schema change |
| 2 | “Slots 10–50 exist as capacity only” vs a registry that already seeds **ten** Directors, the tenth being `BUTTERFLY`, which the launch list does not name | Neither deleted, renamed nor invented: the launch list governs order, the registry governs identity. Slot 10 is left pending Owner confirmation in §21.3 and is not silently called unassigned |
| 3 | “A failure in one slot must never affect another” vs §10.4.5's **shared** YouTube project quota | Distinguished failure from shared capacity: failures, suspensions and credential errors are isolated per slot; quota exhaustion is a shared resource that produces the honest `WAITING_FOR_QUOTA` wait, never a slot failure and never a reason to add projects |
| 4 | The tasking calls the six-status enum “NEW”, while §10.4.2 introduced it in v2.1 and the dashboard already derives five of the six | Recorded precisely: new as a **persisted** record/enum, not new as a contract. `sql/003`/`sql/022` keep their enums; persistence needs an issue and an additive migration (F20) |
| 5 | §10.4.1 models one profile per Director **per platform** (five); §21 models six slots per Director | Slots are the finer operational unit over the same profiles: the YouTube profile backs slots 1 and 2, and no sixth account or credential is invented. §10.4 keeps its full force |
| 6 | §16.1 said “four official adapters”, while the router has supported five since #227 and `sql/047` constrains five | The count was stale: corrected to five. The contract itself is unchanged — still exactly five destinations |
| 7 | `evidenceDashboardAnalytics.js` queries `director_capabilities`, which **no migration creates** | Recorded as an audit finding. `safeQueryRows` swallows the failure and returns empty rows, so the dashboard degrades silently and the derived `suspended` state loses its capability input; no status is fabricated, and the gap is left for F20/F24 rather than patched here |

### 21.13 What this section does not do

- It changes **no** code, schema, migration, credential, workflow or deployment
  configuration, and it does not create a second PR.
- It configures **no** slot and claims **no** live platform: the slot model is
  documentation, and the only charts that exist are the four evidence-ledger charts
  and the derived matrix already in the repository.
- It does **not** decide OD-5, and it does **not** widen the five-destination
  constraint.
- It asserts nothing about ST being operational, monetised or production-ready.

---

*End of canonical blueprint. Implementation status is §16 (and §20.10 for the
marketing line, §21.9 for the slot model); the governing safety law remains
`AGENTS.md`. Nothing in this document asserts that ST is operational, autonomous,
monetised or production-ready.*
