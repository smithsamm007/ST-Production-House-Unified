# Workflow Hardening Pending (H3/H4) — Owner Gate

Status: **OPEN** (2026-12-21). The 11 hardened `.github/workflows/*` files
(ci, autodev, exact-head-merge, continuous-pipeline, continuous-development,
autonomous-merge, jules-command-files, operations-health, pr-gate,
rehearsal-evidence, repo-health) cannot be pushed by the Muse GitHub App:
GitHub returns 403, the App has no `workflows` permission, and the owner
cannot grant it (App permissions are set by the App developer).

Until the owner uploads the 11 files (zip `STPH-11-workflow-files.zip` ->
GitHub `.github/workflows` -> new branch -> PR -> merge), the H3/H4 tests in
`tests/workflowHardening.test.js` skip loudly with an explicit reason.
A skip is **not** a pass: CI write-token and AutoDev PAT risks remain open.

When the files land, marker detection re-activates the tests automatically;
they must pass, and this document should be deleted in that PR.
