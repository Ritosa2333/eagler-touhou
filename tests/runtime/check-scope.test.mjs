import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync} from 'node:fs';
import {presentationCases} from './presentation-cases.mjs';
import {root, targets} from '../../tools/ports/inputs.mjs';
import {checkRuntimeSource, protocolOwners, runtimeSources} from '../../tools/ports/runtime-contracts.mjs';
import {STATUS_SCHEMA, checkStates, validateStatusReport} from '../../tools/ports/status.mjs';
import {checkRuns, selectedDirectories, selectedSources, workspaceRuns} from '../../tools/ports/shared-checks.mjs';

const sample = targets().filter(({game}) => ['th05', 'th06', 'th12'].includes(game));
const runs = checkRuns(sample);
const select = id => runs.filter(run => run.gate.id === id);
const keys = group => group.map(({game, variant}) => game + '/' + variant).sort();

const workspace = workspaceRuns();

test('protocol checks visit distinct owners and both PC-98 launch modes', () => {
  const groups = (games, variant) => protocolOwners({
    EAGLER_PORT_CHECK_GAMES: JSON.stringify(games), EAGLER_PORT_CHECK_VARIANT: variant,
  }).map(keys).sort();
  assert.deepEqual(groups(['th03', 'th06', 'th12']), [
    ['th03/multiplayer'], ['th03/normal'], ['th06/multiplayer', 'th06/normal'],
    ['th12/multiplayer'], ['th12/normal'],
  ]);
  assert.deepEqual(groups(['th03', 'th12'], 'multiplayer'), [['th03/multiplayer'], ['th12/multiplayer']]);
  assert.throws(() => groups(['th03', 'th20'], 'multiplayer'), /runtime protocol.*th20/);
});

test('a requested source check cannot silently disappear', async () => {
  const [target] = targets({game: 'th06', variant: 'normal'});
  const options = {...target, root, nativeFiles: [], runtime: runtimeSources(target)};
  const records = await checkRuntimeSource(options, ['runtime-protocol']);
  assert.deepEqual(records.map(({id, status}) => [id, status]), [['runtime-protocol', 'passed']]);
  await assert.rejects(checkRuntimeSource(options, ['runtime-protocol', 'missing']), /missing check missing/);
  await assert.rejects(checkRuntimeSource(options, []), /nonempty/);
});

test('every runtime Vitest file has a workspace check', () => {
  const runs = workspace.filter(({gate}) => gate.runner === 'vitest');
  const registered = new Set(runs.flatMap(({gate}) => gate.files));
  const names = readdirSync(import.meta.dirname, {recursive:true});
  for (const name of names.filter(name => name.endsWith('.vitest.mjs'))) {
    assert.ok(registered.has('tests/runtime/' + name.replaceAll('\\', '/')), name);
  }
});

test('each workspace check runs its file once per game and mode, even across groups', () => {
  const seen = new Set();
  const labels = new Set();
  for (const {label, gate, targets: group} of workspace) {
    assert.ok(!labels.has(label), label);
    labels.add(label);
    for (const file of gate.files) {
      for (const key of keys(group)) {
        const sample = file + ' ' + key;
        assert.ok(!seen.has(sample), sample);
        seen.add(sample);
      }
    }
  }
});

test('each presentation case runs against its own ordinary build', () => {
  const expected = targets({variant:'normal'}).filter(({game}) => Object.hasOwn(presentationCases, game));
  for (const {game, directory} of expected) {
    const entry = presentationCases[game];
    const files = entry.kind === 'standalone' ? entry.scripts.map(name => directory + '/' + name)
      : ['launcher/tests/test-presentation-contract-coverage.mjs'];
    for (const file of files) {
      const groups = workspace.filter(run => run.gate.files.includes(file) && run.targets.some(t => t.game === game));
      assert.deepEqual(groups.map(run => keys(run.targets)), [[game + '/normal']], file + ' ' + game);
    }
  }
});

test('a clock failure belongs to the game that ran it', () => {
  const clocks = select('normal-presentation');
  assert.deepEqual(clocks.map(run => keys(run.targets)).sort(), [['th06/normal'], ['th12/normal']]);
  for (const {targets: [target], env} of clocks) {
    assert.deepEqual(JSON.parse(env.EAGLER_PORT_CHECK_GAMES), [target.game]);
  }
  assert.deepEqual(select('th05-normal-presentation').map(run => keys(run.targets)), [['th05/normal']]);
});

test('check each sound build separately, each touch source once and the launcher once', () => {
  const sound = select('immediate-sfx-routing');
  assert.equal(sound.length, sample.length);
  assert.throws(() => selectedSources('immediate-sfx-routing', {EAGLER_PORT_CHECK_GAMES:'"th12"'}));
  assert.deepEqual(keys(sound.flatMap(run => run.targets)), keys(sample));
  for (const id of ['immediate-sfx-routing', 'held-touch-continuity']) {
    for (const {gate, env, targets: group} of select(id)) {
      assert.deepEqual(keys(selectedSources(gate.id, env)), keys(group));
    }
  }
  assert.deepEqual(select('held-touch-continuity').map(run => keys(run.targets)).sort(), [
    ['th05/multiplayer'], ['th05/normal'], ['th06/multiplayer', 'th06/normal'], ['th12/multiplayer'], ['th12/normal'],
  ]);
  assert.deepEqual(select('package-store').map(run => keys(run.targets)), [keys(sample)]);
});

test('a shared replay directory runs once and only for the selected game', () => {
  const [run] = select('preload-replay-storage');
  assert.deepEqual(keys(run.targets), ['th06/multiplayer', 'th06/normal']);
  assert.deepEqual(selectedDirectories(run.gate.id, run.env), [{game:'th06', directory:'ports/th06'}]);
});

test('an available source cannot hide an unavailable game or mode in the same selection', () => {
  const select = (games, variant = 'both', id = 'sdl-web-audio') => selectedSources(id, {
    EAGLER_PORT_CHECK_GAMES: JSON.stringify(games), EAGLER_PORT_CHECK_VARIANT: variant,
  });
  assert.deepEqual(keys(select(['th07', 'th06'], 'normal')), ['th06/normal', 'th07/normal']);
  assert.throws(() => select(['th06', 'th12']), /sdl-web-audio.*th12/);
  assert.throws(() => select(['th06', 'th99']), /sdl-web-audio.*th99/);
  assert.throws(() => select(['th06', 'th06']), /distinct/);
  assert.throws(() => select(['th06', 'th20'], 'multiplayer', 'immediate-sfx-routing'), /th20/);
});

test('playback checks follow the two bundled SDL samples across build changes', () => {
  const switched = targets().filter(({game}) => ['th06', 'th08', 'th09'].includes(game)).map(target => ({
    ...target, recipe: {...target.recipe, kind: target.recipe.kind === 'cmake' ? 'node' : 'cmake'},
  }));
  const selected = checkRuns(switched).filter(({gate}) => gate.id === 'sdl-web-audio');
  assert.deepEqual(selected.map(run => keys(run.targets)), [['th06/multiplayer', 'th06/normal']]);
});

test('the shell, audio and replay samples run for each bundled source, covering both modes', () => {
  for (const id of ['web-shell-protocol', 'sdl-web-audio', 'preload-replay-storage']) {
    const runs = workspace.filter(run => run.gate.id === id);
    for (const game of ['th06', 'th07']) {
      const applicable = runs.filter(run => run.targets.some(target => target.game === game));
      assert.equal(applicable.length, 1, id + ' ' + game);
      const [run] = applicable;
      assert.deepEqual(keys(run.targets), [game + '/multiplayer', game + '/normal']);
      assert.deepEqual(keys(selectedSources(id, run.env)), keys(run.targets));
    }
  }
  assert.throws(() => selectedSources('sdl-web-audio', {EAGLER_PORT_CHECK_GAMES:'["th12"]'}));
});

test('a broken SDL channel fails the module without changing the immediate sound result', () => {
  const [run] = select('sdl-web-audio');
  const [target] = run.targets;
  const routing = select('immediate-sfx-routing').find(item => item.targets.includes(target));
  const passed = {...routing.gate, status: 'passed'};
  const failed = {...run.gate, status: 'failed', error: 'left and right swapped'};
  const state = gates => checkStates({port: target, variant: target.variant,
    checks: [{id: 'AUDIO-07'}], gates, notApplicableFor: () => null});
  assert.deepEqual(state([passed, failed]), state([passed]));
  const report = {schema: STATUS_SCHEMA, targets: [
    {...target, sourceDigest: 'a'.repeat(64), gates: [passed, failed]},
  ]};
  assert.deepEqual(validateStatusReport(report, {expectedTargets: [target]}), []);
});

test('asking for one mode never runs the other mode under its name', () => {
  for (const target of sample) {
    const runs = checkRuns([target]);
    for (const {gate, env} of runs.filter(run => !run.gate.runner)) {
      assert.deepEqual(keys(selectedSources(gate.id, env)), keys([target]));
    }
    if (target.variant === 'multiplayer') {
      assert.ok(!runs.some(({gate}) => gate.id.endsWith('normal-presentation')));
    }
  }
});
