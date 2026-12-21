import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

// Audit H3/H4 (2026-12-20): CI supply-chain + AutoDev hardening contract.
// These tests pin the security properties of the workflow files so a
// future edit cannot silently re-grant a write token to PR code,
// re-enable unreviewed auto-merge, or resurrect the AutoDev PAT path.

const workflowDir = path.join(process.cwd(), '.github', 'workflows');
const workflow = (name) => fs.readFileSync(path.join(workflowDir, name), 'utf8');

// The 11 hardened workflow files landed on 2026-12-21. These tests now run
// unconditionally: a missing hardening marker fails the suite instead of
// skipping, so H3/H4 cannot silently reopen.

test('H3: ci.yml runs PR code with a read-only token', () => {
  const text = workflow('ci.yml');
  assert.match(text, /^permissions:\n {2}contents: read$/m);
  assert.doesNotMatch(text, /^ {2}contents: write$/m);
  assert.doesNotMatch(text, /^ {2}issues: write$/m);
  // The single write scope is the summary comment job, which must not
  // check out the repository (no PR code with a write token).
  const summary = text.slice(text.indexOf('  ci-summary:'));
  assert.match(summary, /^ {6}pull-requests: write$/m);
  assert.doesNotMatch(summary, /actions\/checkout/);
  // Every checkout that remains refuses to persist credentials.
  const checkouts = text.match(/actions\/checkout@v4/g) ?? [];
  const persisted = text.match(/persist-credentials: false/g) ?? [];
  assert.equal(persisted.length, checkouts.length);
});

test('H3: no pull_request_target anywhere (PR code never runs in base context)', () => {
  for (const name of fs.readdirSync(workflowDir).filter((n) => n.endsWith('.yml'))) {
    assert.doesNotMatch(workflow(name), /pull_request_target/, name);
  }
});

test('H3: exact-head merge requires owner authorship or owner approval', () => {
  const text = workflow('exact-head-merge.yml');
  assert.match(text, /OWNER_REVIEW_REQUIRED/);
  assert.match(text, /OWNER_REVIEW_REQUIRED_SENSITIVE_PATHS/);
  assert.match(text, /OWNER_GATE_PASSED/);
  // Sensitive paths are enumerated, not vibes.
  for (const fragment of ['\\.github/', '^sql/', 'docker-compose', 'Dockerfile', 'ownerAuthentication']) {
    assert.ok(text.includes(fragment), `sensitive-path pattern missing: ${fragment}`);
  }
  // The gate runs before the merge step, and an approval can re-trigger it.
  assert.ok(text.indexOf('OWNER_GATE_PASSED') < text.indexOf('gh pr merge'));
  assert.match(text, /pull_request_review:/);
  assert.match(text, /persist-credentials: false/);
});

test('H3: PR-code workflows continuous-pipeline/development are read-only', () => {
  for (const name of ['continuous-pipeline.yml', 'continuous-development.yml']) {
    const text = workflow(name);
    const topPermissions = text.slice(text.indexOf('permissions:'), text.indexOf('jobs:'));
    assert.doesNotMatch(topPermissions, /: write/, `${name} top-level permissions must be read-only`);
    const checkouts = text.match(/actions\/checkout@v4/g) ?? [];
    const persisted = text.match(/persist-credentials: false/g) ?? [];
    assert.equal(persisted.length, checkouts.length, name);
  }
});

test('H4: autodev has no automatic trigger, no PAT, and is owner-gated', () => {
  const text = workflow('autodev.yml');
  assert.doesNotMatch(text, /^\s+issues:\s*$/m, 'labelled-issue trigger must stay disabled');
  assert.match(text, /workflow_dispatch:/);
  assert.doesNotMatch(text, /secrets\.AUTODEV_TOKEN/, 'PAT secret must not be referenced');
  assert.match(text, /if: github\.actor == github\.repository_owner/);
  assert.match(text, /AUTODEV_ISSUE_VALIDATED/);
  assert.match(text, /persist-credentials: false/);
  // aider is version-pinned, never a floating install.
  assert.match(text, /pipx install aider-chat==\d+\.\d+\.\d+/);
  assert.doesNotMatch(text, /pipx install aider-chat\s*$/m);
  // Verify-before-publish and draft-only PR remain (issue #90 contract).
  assert.ok(text.indexOf('Verify before publishing') < text.indexOf('gh pr create'));
  assert.match(text, /gh pr create --draft/);
});
