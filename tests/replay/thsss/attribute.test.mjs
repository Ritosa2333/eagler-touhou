import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import {test} from 'node:test';
import {pathToFileURL} from 'node:url';
import {common, readTraceFile} from './inputs.mjs';
import {attribute} from './attribute.mjs';
import {frameAt, writeTraceFromRaw} from './observation.mjs';
import {comparePhysics} from './compare-physics.mjs';

const {compareTraces} = await import(pathToFileURL(resolve(common, 'testkit/replay-verifier/compare.mjs')));

const identity = {
  game: 'thsss',
  profile: 'retail-1.01/post-mainmenu-replay-v1',
  replaySha256: 'b'.repeat(64),
  executableSha256: 'c'.repeat(64),
  resourceSha256: 'd'.repeat(64),
  stateSchema: 'thsss/authoritative-state/v1',
  traceCodec: 'jsonl/v1',
  digestAlgorithm: 'sha256-truncated-128/canonical-json-v1',
};

function row(name, rngShape = 'framework') {
  const categories = {
    clocks: {timeMain: 1, timeTotal: '1', realTimeTotal: '1', stageId: 1, difficulty: 0, stageName: name},
    input: {held: 0},
    rng: {ranValue: 1, shape: rngShape, inext: 0, inextp: 21, seed: [1]},
    player: {x: 1, y: 2, life: 2, score: '0'},
    economy: {continueTimes: 0, slowMode: 0, clearCheck: '0'},
    boss: {present: 0},
    entities: {bullets: [], myBullets: [], enemies: [], items: [], spells: []},
    draw: {effects: 3},
  };
  return {
    record: true,
    stageName: name,
    stageId: 1,
    appliedInput: 0,
    clocks: categories.clocks,
    scalars: {stageId: 1, difficulty: 0, stageName: name},
    categories,
  };
}

const end = {record: false, ended: true, complete: true, reason: 'replay-complete'};

function capture(t) {
  const dir = mkdtempSync(resolve(tmpdir(), 'thsss-verify-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  return (name, rows) => {
    const path = resolve(dir, name + '.raw.jsonl');
    writeFileSync(path, rows.map(item => JSON.stringify(item)).join('\n'));
    return path;
  };
}

test('splash frames stay outside the required trace', async t => {
  const raw = capture(t)('sample', [{record: false, stageName: 'Splash'}, row('St1'), end]);
  const path = raw + '.trace';
  const written = await writeTraceFromRaw(raw, path, {identity, provider: 'thsss/retail-proton-inject'});
  assert.equal(written.ticks, 1);
  const text = readFileSync(path, 'utf8');
  assert.equal(text.includes('Splash'), false);
  assert.match(text, /post-mainmenu-replay/);
});

test('a known player-field change is reported as a web divergence', async t => {
  const write = capture(t);
  const left = row('St1'), right = row('St1');
  right.categories.player.life--;
  const expected = write('original', [{record: false}, row('Intro'), left, end]);
  const actual = write('candidate', [row('Intro'), right, end]);
  await writeTraceFromRaw(expected, expected + '.trace', {identity, provider: 'thsss/retail-proton-inject'});
  await writeTraceFromRaw(actual, actual + '.trace', {identity, provider: 'thsss/diagnostic-wasm'});
  const result = await compareTraces(readTraceFile(expected + '.trace'), readTraceFile(actual + '.trace'));
  assert.equal(result.comparedTicks, 1);
  const judged = attribute(result, await frameAt(expected, result.comparedTicks), await frameAt(actual, result.comparedTicks));
  assert.equal(result.status, 'DIVERGED');
  assert.equal(result.reason, 'category-digest');
  assert.equal(result.firstDifference.category, 'player');
  assert.equal(judged.attributionHint, 'web');
  assert.deepEqual(judged.fieldDiff, {path: 'player.life', expected: 2, actual: 1});
  assert.equal((await comparePhysics(expected, actual)).status, 'FAIL');
});

test('lockstep requires nonempty complete captures on both sides', async t => {
  const write = capture(t);
  const frames = [row('St1')];
  const complete = write('complete', [...frames, end]);
  const empty = write('empty', [end]);
  const partial = write('partial', [...frames, {...end, complete: false, reason: 'frame-budget'}]);
  assert.equal((await comparePhysics(complete, write('other', [...frames, end]))).status, 'PASS');
  for (const [left, right] of [[empty, empty], [complete, partial], [partial, complete]]) {
    assert.equal((await comparePhysics(left, right)).status, 'FAIL');
  }
});

test('framework versus core rng is not called a capture error', () => {
  const expected = row('St1', 'framework');
  const actual = row('St1', 'core');
  const judged = attribute({status: 'DIVERGED', reason: 'category-digest', comparedTicks: 0, firstDifference: {category: 'rng'}}, expected, actual);
  assert.equal(judged.attributionHint, 'rng-runtime');
  assert.equal(judged.fieldDiff.path, 'rng.shape');
});
