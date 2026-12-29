import assert from 'node:assert/strict';
import {execFileSync, spawnSync} from 'node:child_process';
import {resolve} from 'node:path';
import {test} from 'node:test';
import {inspectInputs, root, targets} from '../../tools/ports/inputs.mjs';

function plan(target, ...flags) {
  const cwd = resolve(root, target.directory);
  const args = [...target.recipe.build, '--print-plan', ...flags];
  return JSON.parse(execFileSync(process.execPath, args, {cwd, encoding: 'utf8', windowsHide: true}));
}

function comparableFlags({flags, outputDirectory}, game, diagnostic) {
  const fixtureInclude = '-I' + resolve(root, 'tests', game, 'multiplayer');
  assert.equal(flags.filter(flag => flag === fixtureInclude).length, Number(diagnostic && game === 'th08'),
    'Only the TH08 fixture build uses its private headers, once');
  const header = '-I' + outputDirectory;
  assert.ok(flags.includes(header), 'Use the quick-chat header generated for this build');
  return flags.filter(flag => flag !== header && flag !== fixtureInclude && flag !== '-DTH_MULTIPLAYER_FIXTURES=1');
}

for (const game of ['th08', 'th10']) {
  const [solo] = targets({game, variant: 'normal'});
  const [mp] = targets({game, variant: 'multiplayer'});
  test(game + ' ships separate ordinary and multiplayer builds', () => {
    const normal = inspectInputs(solo);
    const online = inspectInputs(mp);
    assert.notEqual(solo.directory, mp.directory);
    assert.ok(!normal.compilerFlags.some(flag => /TH_ENABLE_(MULTIPLAYER_GAMEPLAY|NETPLAY)/.test(flag)));
    assert.ok(!normal.translationUnits.some(path => /\/(multiplayer|netplay)\//.test(path)));
    assert.ok(online.compilerFlags.includes('-DTH_ENABLE_MULTIPLAYER_GAMEPLAY=1'));
    assert.ok(online.compilerFlags.includes('-DTH_ENABLE_NETPLAY=1'));
    assert.ok(!online.translationUnits.some(path => path.endsWith('/WebSocketTransport.cpp')));
    for (const build of [normal, online]) {
      assert.ok(!build.translationUnits.some(path => path.endsWith('/FixtureExports.cpp')));
      assert.ok(!build.compilerFlags.includes('-DTH_MULTIPLAYER_FIXTURES=1'));
    }
  });

  test(game + ' diagnostic build adds fixture controls to the multiplayer game', () => {
    const production = plan(mp);
    const fixture = plan(mp, '--multiplayer-fixtures');
    assert.equal(production.variant, 'multiplayer');
    assert.equal(production.profile, 'multiplayer');
    const sources = production.sources.map(path => resolve(root, mp.directory, 'web', path));
    for (const file of ['core/netplay/NetplayCore.cpp', 'core/netplay/NetplayProtocol.cpp',
      'core/netplay/NetplaySession.cpp', 'core/netplay/RollbackJournal.cpp', 'platform/web/netplay/BrowserPeerTransport.cpp']) {
      assert.equal(sources.filter(path => path === resolve(root, 'common', file)).length, 1, file);
    }
    assert.equal(fixture.profile, 'multiplayer-fixtures');
    assert.notEqual(production.outputDirectory, fixture.outputDirectory);
    assert.ok(production.linkFlags.includes('-lwebsocket'));
    assert.deepEqual(fixture.linkFlags, production.linkFlags);
    assert.deepEqual(comparableFlags(fixture, game, true), comparableFlags(production, game, false));
    const extra = `../../../tests/${game}/multiplayer/FixtureExports.cpp`;
    assert.equal(fixture.sources.filter(path => path === extra).length, 1);
    assert.deepEqual(fixture.sources.filter(path => path !== extra), production.sources);
    assert.equal(fixture.flags.includes('-DTH_MULTIPLAYER_FIXTURES=1'), game === 'th08');
    if (game === 'th08') {
      for (const name of ['NetplayRuntime', 'EnemyJournal', 'PoolsJournal', 'ResourcesJournal',
        'WorldJournal', 'AudioEvents', 'FileEvents', 'TextureJournal', 'RollbackDriver',
        'NetworkConnection', 'CanonicalExports', 'AnalogMovement']) {
        assert.ok(production.sources.includes('cpp/multiplayer/' + name + '.cpp'), name);
      }
    }
  });

  test(game + ' refuses to mix display diagnostics into multiplayer', () => {
    const {status, stderr} = spawnSync(process.execPath,
      [...mp.recipe.build, '--print-plan', '--presentation-lab'],
      {cwd: resolve(root, mp.directory), encoding: 'utf8', windowsHide: true});
    assert.equal(status, 1);
    assert.match(stderr, /separate build variants/);
  });
}

test('th10 rejects another title or a fixture without an explicit multiplayer build', () => {
  const [mp] = targets({game: 'th10', variant: 'multiplayer'});
  for (const flags of [['--multiplayer-fixtures'], ['--th08', '--multiplayer', '--multiplayer-fixtures'],
    ['--th08'], ['--th07', '--multiplayer']]) {
    const result = spawnSync(process.execPath, [mp.recipe.build[0], '--print-plan', ...flags],
      {cwd: resolve(root, mp.directory), encoding: 'utf8', windowsHide: true});
    assert.equal(result.status, 1);
    assert.match(result.stderr, /TH10 fixture builds require|supports th10 only/);
  }
});
