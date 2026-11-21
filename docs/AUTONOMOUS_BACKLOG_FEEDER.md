# Autonomous Backlog Feeder

> Status: implemented (deterministic planner + governed runner). This slice
> closes the loop between the roadmap and the autonomous coding lanes. It
> performs no provider calls, no media generation, and no publication.

## Problem it solves

The repository already ships the full autonomous machinery — three-lane Night
Shift coder, Awake Resume controller, CI + PR Gate + Autonomous Merge Referee,
and the Jules bridge/watchdogs. A 2026-09 audit found the loop was **starved**:
Night Shift's scheduled runs completed in ~20 seconds with "Ready queue empty"
because nothing converted the roadmap backlog into `ready` + lane-labeled
issues. Two latent first-dispatch failures were also found (missing
`in-progress`/`autopilot` labels; no coding-credential preflight).

## Components

| Component | Role |
|---|---|
| `automation/backlog/slices.json` | Machine-readable governed slice backlog (source of truth for what the loop may pick up) |
| `src/automation/backlogFeeder.js` | Pure module: manifest validation, deterministic promotion planning, issue payload construction. Offline, no I/O |
| `.github/scripts/backlog-feeder.mjs` | The ONLY component with GitHub side effects: creates/promotes/re-feeds slice issues idempotently |
| `.github/workflows/backlog-feeder.yml` | Runs the feeder every 3 hours and on every issue close (the closed-loop trigger) |
| `automation/backlog/lifecycle.json` | Append-only record of completed slice ids (created on first completion) |
| `night-shift.yml` (patched) | Truthful credential preflight; governance labels ensured before first dispatch |

### Delivery-status fields on manifest slices

Every slice records its delivery truth for readers, so nobody has to re-audit
the repository to learn whether a slice is done: `status` (one of `delivered`,
`implemented-awaiting-ci-evidence`, `acceptance-incomplete`, `owner-gated`,
`not-implemented`), `deliveredBy` (`commit`, `pullRequest`), and
`acceptanceGap` when acceptance evidence is still outstanding. These fields are
**documentation only**: promotion decisions are still made exclusively from
`lifecycle.json`, so a status label can neither skip unimplemented work nor
re-promote a completed slice.

## Promotion rules (fail-closed)

1. **Owner-gated slices are never auto-promoted.** Slices with
   `ownerGated: true` (live provider credentials, OAuth, publishing
   enablement, analytics) are surfaced on a `[BACKLOG]` tracking issue as
   `OWNER_ACTION_REQUIRED`. This encodes AGENTS.md Rules 7, 16, and 17.
2. **Deterministic planning.** Identical observed state produces identical
   promotion decisions. No clocks or randomness in the planner.
3. **Lane concurrency.** At most one in-flight slice per lane and a bounded
   total of open ready issues (`limits` block of the manifest).
4. **Dependency gating.** A slice is promotable only when every `dependsOn`
   slice is recorded as completed in `lifecycle.json`. Forward references are
   structurally impossible (dependencies must be declared earlier in the
   manifest), so cycles cannot be expressed.
5. **Idempotency without stale-state freezing.** Issues carry a `[S-XX-NN]`
   title tag; the runner detects existing tagged issues before creating
   duplicates, including a re-check immediately before creation to survive
   schedule/event races. Detection means "never duplicate the issue", never
   "freeze stale state": when the planner declares a slice promotable but
   its existing issue has lost `ready` (e.g. a night-shift claim whose PR
   was closed without merge), the runner re-applies `ready` and the lane
   label and logs `BACKLOG_SLICE_RELABELED_READY`. The decision is made by
   the pure `classifyExistingIssueForRelabel` contract (issue #137), which
   never relabels closed issues, `in-progress`/`blocked` claims, or issues
   referenced by an OPEN pull request (one canonical PR per slice), and
   normalises the observed state first (`normalizeIssueState`): the CLI emits
   `OPEN`/`CLOSED` from GraphQL while REST emits `open`/`closed`, and comparing
   the raw value against lowercase made every relabel decision throw
   `BACKLOG_ISSUE_STATE_INVALID` and stall the promotion loop. Any value that is
   not a real issue state still fails closed, and the runner logs the raw
   observation as `BACKLOG_ISSUE_OBSERVED` before classifying; and
   never relabels owner-gated slices.
6. **Honest close handling.** On issue close:
   - `completed` → the slice id is appended to `lifecycle.json` (dependents
     become eligible) and the change is committed by the workflow.
   - any other close reason → the issue is re-labeled `ready` with a comment;
     **no dependency credit is recorded** and nothing is claimed complete.
7. **Rule 15.** Internal agent names are rejected in promotable issue text.
8. **Rule 17.** The manifest and payloads never carry secrets or locators.

## Workflow loop (end-to-end)

```
backlog-feeder (cron 3h / issue closed)
  → validates manifest
  → observes open ready+lane issues, existing tagged issues, lifecycle
  → creates governed issues for promotable slices
  → night-shift lane claims a ready issue (credential preflight first)
  → aider implements → npm test + npm run verify on the exact tree
  → draft PR opened ready, lane + autopilot labels
  → ci.yml + pr-gate.yml + autonomous-merge.yml (exact-head)
  → merge referee merges after all gates pass
  → issue auto-closes (Closes #N) → issue-closed event re-triggers feeder
  → feeder records completion in lifecycle.json → dependents become eligible
```

## Lifecycle file

`automation/backlog/lifecycle.json` is written by the runner when a slice
issue closes as completed. It is append-only in spirit: the runner only adds
ids. If the file is absent, the loop starts with an empty history (no slice
is treated as completed without the closed-issue evidence).

### Durability contract (S-AUT-01)

Completion credit is durable git state, not run-local state. When a close
event records a new slice id, the runner:

1. Writes `automation/backlog/lifecycle.json` in the workspace.
2. Commits it with a `chore(automation): record slice completion in lifecycle`
   message naming the slice ids.
3. Pushes `HEAD:refs/heads/<default branch>` before any further GitHub state
   changes (issue creation, digests).

- Unchanged lifecycle → honest no-op (`BACKLOG_LIFECYCLE_UNCHANGED` logged,
  zero git calls).
- Failed commit/push → loud, non-zero exit with
  `BACKLOG_LIFECYCLE_PUSH_FAILED`; the run is marked failed and completion
  credit is never silently dropped or fabricated.
- Idempotent re-recording of an already-recorded id logs
  `BACKLOG_SLICE_ALREADY_RECORDED` and changes nothing.

The runner only auto-executes when invoked directly; importing it in tests
triggers no GitHub or git side effects, and `persistLifecycleToGit` accepts
an injected `runGit` for deterministic unit testing.

Provenance note: the seeded lifecycle contains only ids backed by a merged PR
and an issue closed as completed (S-M21-01 → PR #116, issue #115).

## Verification

- `node --test tests/backlogFeeder.test.js` — 13 unit tests
- `npm test` — full suite green (465 tests at merge time)
- `npm run verify`, `npm run lint`, `npm run plan:check` — pass
