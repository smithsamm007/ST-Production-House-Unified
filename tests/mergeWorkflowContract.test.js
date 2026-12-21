import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import {
  closingIssueNumbers,
  evaluateMergeEligibility,
  findDuplicateClaimants
} from '../.github/scripts/merge-eligibility.mjs';

const root = process.cwd();
const workflowDir = path.join(root, '.github', 'workflows');

function workflow(name) {
  return fs.readFileSync(path.join(workflowDir, name), 'utf8');
}

function workflowNames() {
  return fs
    .readdirSync(workflowDir)
    .filter((name) => name.endsWith('.yml') || name.endsWith('.yaml'))
    .sort();
}

test('every workflow that merges a pull request declares contents: write', () => {
  const merging = workflowNames().filter((name) => workflow(name).includes('gh pr merge'));

  assert.ok(merging.length > 0, 'expected at least one merging workflow');

  for (const name of merging) {
    assert.match(
      workflow(name),
      /^ {2}contents: write$/m,
      `${name} calls gh pr merge but does not declare contents: write; ` +
        'an omitted scope in a permissions block is none, so the merge would 403'
    );
  }
});

test('every workflow that arms or merges declares pull-requests: write', () => {
  for (const name of workflowNames()) {
    const text = workflow(name);
    if (!text.includes('gh pr merge')) continue;
    assert.match(
      text,
      /^ {2}pull-requests: write$/m,
      `${name} manipulates a pull request but does not declare pull-requests: write`
    );
  }
});

test('the referee verifies and reports, and cannot merge', () => {
  const text = workflow('autonomous-merge.yml');

  assert.doesNotMatch(
    text,
    /gh pr merge/,
    'the referee must never merge: exact-head-merge.yml is the only merge path'
  );
  assert.doesNotMatch(
    text,
    /--auto\b/,
    'native auto-merge obeys branch-protection required checks, so a red job that is not a ' +
      'required check is merged anyway (observed 2026-11-13, PR #279)'
  );
  assert.doesNotMatch(text, /gh pr ready/, 'drafts must be rejected, never silently promoted');
  assert.match(text, /REFEREE_VERIFIED/, 'the referee must report a stable verification result');
  assert.match(text, /AUTONOMOUS_MERGE_HEAD_MOVED/, 'a moved head must fail the referee');
  assert.match(text, /duplicate-claim-check\.mjs/, 'the referee must refuse duplicate claims');
  assert.doesNotMatch(
    text,
    /^ {2}contents: write$/m,
    'a verifying referee must not hold merge rights'
  );
});

test('exactly one workflow merges, and it pins the re-read exact head', () => {
  const merging = workflowNames().filter((name) => workflow(name).includes('gh pr merge'));
  assert.deepEqual(merging, ['exact-head-merge.yml'], 'exactly one merge path may exist');

  const text = workflow('exact-head-merge.yml');

  assert.match(
    text,
    /pulls\/\$PR_NUMBER" --jq '\.head\.sha'/,
    'the live head must be re-read from the API immediately before merging'
  );
  assert.match(text, /--match-head-commit "\$EXPECTED_HEAD"/, 'the merge must be pinned to the exact head');
  assert.match(text, /MERGE_HEAD_MOVED/, 'a moved head must fail the controller');
});

test('the exact-head controller confirms the merge from GitHub state and merge commit', () => {
  const text = workflow('exact-head-merge.yml');

  assert.match(text, /--match-head-commit "\$EXPECTED_HEAD"/);
  assert.match(text, /\.merge_commit_sha/);
  assert.match(text, /MERGE_VERIFIED/);
  assert.match(text, /MERGE_NOT_CONFIRMED/);
  assert.match(text, /MERGE_REQUEST_FAILED/);
});

test('main historical CI is recorded but never blocks a merge', () => {
  const text = workflow('exact-head-merge.yml');

  assert.match(text, /MAIN_BASELINE_GREEN/);
  assert.match(text, /MAIN_BASELINE_MISSING/);
  assert.match(text, /MAIN_BASELINE_RED/);

  const start = text.indexOf('main_sha=');
  const end = text.indexOf('for attempt in 1 2 3 4 5 6');
  assert.ok(start !== -1 && end > start, 'the main-baseline observation is present');

  const baseline = text.slice(start, end);
  assert.doesNotMatch(
    baseline,
    /found=false/,
    'a red main must not stop the controller: main is only repaired by merging a verified pull request'
  );
  assert.doesNotMatch(baseline, /exit 0/, 'the baseline must not short-circuit the merge decision');
});

test('neither merge path deletes the head branch', () => {
  for (const name of ['autonomous-merge.yml', 'exact-head-merge.yml']) {
    assert.doesNotMatch(
      workflow(name),
      /--delete-branch/,
      `${name} must leave branch cleanup to the owner`
    );
  }
});

test('the referee and the single merge path both consult the duplicate-claim guard', () => {
  for (const name of ['autonomous-merge.yml', 'exact-head-merge.yml']) {
    assert.match(workflow(name), /duplicate-claim-check\.mjs/, `${name} must refuse duplicate claims`);
  }

  const guard = fs.readFileSync(path.join(root, '.github', 'scripts', 'duplicate-claim-check.mjs'), 'utf8');
  assert.match(guard, /AUTONOMOUS_MERGE_DUPLICATE_CLAIM/);
  assert.match(guard, /AUTONOMOUS_MERGE_CLAIM_UNIQUE/);
});

test('the controller requires owner authorship or owner approval, and approves sensitive paths separately', () => {
  const text = workflow('exact-head-merge.yml');

  assert.match(text, /pull_request_review:/, 'owner approval must re-trigger the controller');
  assert.match(text, /OWNER_REVIEW_REQUIRED_SENSITIVE_PATHS/);
  assert.match(text, /OWNER_REVIEW_REQUIRED/);
  assert.match(text, /OWNER_GATE_PASSED/);
  assert.match(text, /\^\\\.github\//, 'the .github/ path is sensitive');
});

test('workflows that execute PR code keep a read-only token', () => {
  for (const name of ['ci.yml', 'continuous-development.yml', 'continuous-pipeline.yml']) {
    const text = workflow(name);
    assert.match(text, /persist-credentials: false/, `${name} must not persist credentials`);
    assert.doesNotMatch(
      text,
      /^permissions:\n(?: {2}.+\n)* {2}contents: write/m,
      `${name} must not give contents: write to jobs that execute PR code`
    );
  }
});

test('autodev is owner-dispatched, has no PAT secret and pins the coding agent', () => {
  const text = workflow('autodev.yml');

  assert.match(text, /^ {2}workflow_dispatch:/m);
  assert.doesNotMatch(text, /issues:\n {4}types: \[labeled\]/);
  assert.doesNotMatch(text, /secrets\.AUTODEV_TOKEN/);
  assert.match(text, /if: github\.actor == github\.repository_owner/);
  assert.match(text, /aider-chat==\d+\.\d+\.\d+/);
});

test('the eligibility controller prints a stable machine-readable verdict', () => {
  const text = fs.readFileSync(path.join(root, '.github', 'scripts', 'merge-controller.mjs'), 'utf8');
  assert.match(text, /MERGE_ELIGIBILITY eligible=/);
});

test('closing keywords are parsed, never inferred', () => {
  assert.deepEqual(closingIssueNumbers('Closes #263'), [263]);
  assert.deepEqual(closingIssueNumbers('closes #12 and fixes #7'), [7, 12]);
  assert.deepEqual(closingIssueNumbers('Closes #263\nCloses #263'), [263]);
  assert.deepEqual(closingIssueNumbers('see #263 for context'), []);
  assert.deepEqual(closingIssueNumbers(undefined), []);
});

test('two open pull requests claiming one issue are duplicates', () => {
  const pullRequest = { number: 266, body: 'Closes #263' };
  const openPullRequests = [
    pullRequest,
    { number: 265, body: 'Closes #263' },
    { number: 267, body: 'Closes #262' },
    { number: 268, body: 'No issue reference' }
  ];

  assert.deepEqual(findDuplicateClaimants({ pullRequest, openPullRequests }), [265]);
  assert.deepEqual(findDuplicateClaimants({ pullRequest, openPullRequests: [pullRequest] }), []);
});

test('eligibility refuses a merge while a duplicate claim exists', () => {
  const head = 'a'.repeat(40);
  const pullRequest = {
    number: 266,
    state: 'open',
    draft: false,
    mergeable: true,
    base: { ref: 'main' },
    head: { sha: head },
    body: 'Closes #263'
  };
  const workflowRuns = ['ST Production House CI', 'PR Gate', 'Autonomous Merge Referee'].map((name) => ({
    name,
    event: 'pull_request',
    status: 'completed',
    conclusion: 'success',
    head_sha: head,
    updated_at: '2026-01-01T00:00:00Z'
  }));

  const alone = evaluateMergeEligibility({ pullRequest, expectedHeadSha: head, workflowRuns, openPullRequests: [pullRequest] });
  assert.deepEqual(alone, { eligible: true, reasons: [] });

  const contested = evaluateMergeEligibility({
    pullRequest,
    expectedHeadSha: head,
    workflowRuns,
    openPullRequests: [pullRequest, { number: 265, body: 'Closes #263' }]
  });
  assert.equal(contested.eligible, false);
  assert.deepEqual(contested.reasons, ['duplicate_claim:265']);
});
