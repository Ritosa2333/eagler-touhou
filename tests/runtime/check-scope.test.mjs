import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync} from 'node:fs';
import {targets} from '../../tools/ports/inputs.mjs';
import {STATUS_SCHEMA, checkStates, validateStatusReport} from '../../tools/ports/status.mjs';
import {checkRuns, selectedDirectories, selectedSources, workspaceRuns} from '../../tools/ports/shared-checks.mjs';

const sample = targets().filter(({game}) => ['th05', 'th06', 'th12'].includes(game));
const runs = checkRuns(sample);
const select = id => runs.filter(run => run.gate.id === id);
const keys = group => group.map(({game, variant}) => game + '/' + variant).sort();

test('all runtime Vitest files have a workspace check and run once per selected group', () => {
  const runs = workspaceRuns();
  const registered = new Set(runs.flatMap(({gate}) => gate.files));
  const names = readdirSync(import.meta.dirname, {recursive:true});
  for (const name of names.filter(name => name.endsWith('.vitest.mjs'))) {
    assert.ok(registered.has('tests/runtime/' + name.replaceAll('\\', '/')), name);
  }
  assert.equal(new Set(runs.map(run => run.label)).size, runs.length);
  for (const {label, gate} of runs) assert.equal(new Set(gate.files).size, gate.files.length, label);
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

test('playback checks follow the two bundled SDL samples across build changes', () => {
  const switched = targets().filter(({game}) => ['th06', 'th08', 'th09'].includes(game)).map(target => ({
    ...target, recipe: {...target.recipe, kind: target.recipe.kind === 'cmake' ? 'node' : 'cmake'},
  }));
  const selected = checkRuns(switched).filter(({gate}) => gate.id === 'sdl-web-audio');
  assert.deepEqual(selected.map(run => keys(run.targets)), [['th06/multiplayer', 'th06/normal']]);
});

test('playback checks each selected SDL source once', () => {
  const audio = workspaceRuns().filter(run => run.gate.id === 'sdl-web-audio');
  for (const game of ['th06', 'th07']) {
    const applicable = audio.filter(run => run.targets.some(target => target.game === game));
    assert.equal(applicable.length, 1);
    const [run] = applicable;
    assert.deepEqual(keys(run.targets), [game + '/multiplayer', game + '/normal']);
    assert.deepEqual(keys(selectedSources(run.gate.id, run.env)), keys(run.targets));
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
