import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {layout, root} from '../../tools/ports/inputs.mjs';
import {selectedPaths} from '../../tools/workspace.mjs';
import {readCases, readTap} from './gate.mjs';

const gate = join(import.meta.dirname, 'gate.mjs');

test('the selected mode must match the working directory and the baseline before any tests run', t => {
  const out = mkdtempSync(join(tmpdir(), 'th13-gate-'));
  t.after(() => rmSync(out, {recursive: true, force: true}));
  for (const [variant, port, other] of [['normal', 'th13', 'th13-mp'], ['multiplayer', 'th13-mp', 'th13']]) {
    const paths = selectedPaths('th13', variant);
    const baseline = join(root, layout.repositories.th13Baseline, 'baseline_' + port.replace('-', '_') + '.json');
    assert.ok(paths.includes(layout.repositories.th13Baseline));
    assert.ok(paths.includes('ports/th13'));
    assert.ok(paths.includes('ports/' + port));
    assert.equal(JSON.parse(readFileSync(baseline)).port, port);
    const run = (dir, ...args) => spawnSync(process.execPath, [gate, '--out', join(out, 'report'),
      '--only', 'items', '--compare', baseline, ...args], {cwd: join(root, 'ports', dir), encoding: 'utf8', timeout: 8000});
    assert.match(run(port).stderr, /--variant/);
    assert.match(run(other, '--variant', variant).stderr, /工作目录/);
    const wrong = run(other, '--variant', variant === 'normal' ? 'multiplayer' : 'normal');
    assert.notEqual(wrong.status, 0);
    assert.match(wrong.stderr, /基线/);
    assert.equal(existsSync(join(out, 'report')), false);
  }
});

test('counts executed TAP cases on both hosts, keeping skips separate', () => {
  const lines = ['ok 1 - sent', '# assertions: 7', 'ok 2 - waiting # SKIP missing data', 'not ok 3 - recovered'];
  for (const eol of ['\n', '\r\n']) {
    assert.deepEqual(readTap(lines.join(eol)), {
      passed: ['sent'], failed: ['recovered'], skipped: ['waiting'], assertions: 7,
    });
  }
});

test('a native workflow must account for this run of every requested case', t => {
  const out = mkdtempSync(join(tmpdir(), 'th13-cases-'));
  t.after(() => rmSync(out, {recursive: true, force: true}));
  const file = join(out, 'report.json');
  const passed = {id: 'first', passed: true, assertions: 3};
  const failed = {id: 'last', passed: false, assertions: 1};
  const expected = {file, sourceDigest: 'current', through: 'M9', ids: ['first', 'last']};
  const report = {schema: 'th13/mp-workflow-test/v1', layer: 'native', through: 'M9',
    sourceDigest: 'current', skipped: 0, cases: [passed, failed]};
  assert.throws(() => readCases(expected));
  for (const change of [{layer: 'browser'}, {sourceDigest: 'old'}, {through: 'M8'}, {skipped: 1},
    {cases: []}, {cases: [passed]}, {cases: [passed, passed]}, {cases: [passed, {...failed, passed: 'false'}]}]) {
    writeFileSync(file, JSON.stringify({...report, ...change}));
    assert.throws(() => readCases(expected));
  }
  writeFileSync(file, JSON.stringify(report));
  assert.deepEqual(readCases(expected), {passed: ['first'], failed: ['last'], skipped: [], assertions: 4});
});
