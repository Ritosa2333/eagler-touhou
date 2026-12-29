import assert from 'node:assert/strict';
import test from 'node:test';
import {verifyResults} from './check-results.mjs';
import {integrationBase} from './integration-base.mjs';

const [a, b, c, d, other] = Array.from('abcde', id => id.repeat(40));
const context = {branch: 'topic', repo: 'owner/project', event: 'push', head: d, before: c};
const run = (id, conclusion = 'success') => ({head_sha: id, event: 'push', head_branch: context.branch,
  head_repository: {full_name: context.repo}, status: 'completed', conclusion});
const plan = (runs, overrides, valid = () => true) => integrationBase({...context, ...overrides}, runs,
  (from, to) => from <= to, valid);

test('pending C is covered by D, including B after a failure or cancellation', () => {
  for (const result of ['failure', 'cancelled', 'skipped'])
    assert.equal(plan([run(b, result), run(a)]).base, a);
  assert.equal(plan([run(a), run(b)]).base, b);
  assert.equal(plan([run(b), run(a)]).base, b);
});

test('foreign, rewritten, incomplete and old-policy runs cannot establish a baseline', () => {
  const runs = [run(other), {...run(c), event: 'pull_request'}, {...run(c), head_branch: 'main'},
    {...run(b), head_repository: null}, {...run(b), status: 'in_progress'}, run(a)];
  assert.equal(plan(runs, {}, sha => sha !== a).mode, 'full');
  assert.equal(plan([run(b)], {event: 'workflow_dispatch'}).base, null);
  assert.equal(plan([], {before: '0'.repeat(40)}).history, d);
});

test('unsuccessful bootstrap leaves subsequent deltas explicitly unverified', () => {
  assert.equal(plan([]).mode, 'full');
  assert.deepEqual(plan([run(b, 'failure')]), {mode: 'provisional', base: c, history: c});
  assert.equal(plan([run(b, 'failure')], {before: other}).mode, 'full');
});

test('a skipped or absent required job and a provisional pass cannot certify a commit', () => {
  const ok = {result: 'success'};
  const scope = {...ok, outputs: {mode: 'full', required: '["frontend"]'}};
  const results = {scope, 'source-history': ok, 'source-publication': ok, relay: {result: 'skipped'}};
  assert.throws(() => verifyResults(results), /frontend/);
  for (const result of ['failure', 'cancelled', 'skipped'])
    assert.throws(() => verifyResults({...results, frontend: {result}}), /frontend/);
  verifyResults({...results, frontend: ok});
  scope.outputs.mode = 'provisional';
  assert.throws(() => verifyResults({...results, frontend: ok}), /baseline/);
});
