import assert from 'node:assert/strict';
import {readSdlBuild} from '../../common/tools/read-sdl-build.mjs';
import {resolve} from 'node:path';
import {root, targets} from '../../tools/ports/inputs.mjs';

const [game, normalFolder, mpFolder, fixtureFolder] = process.argv.slice(2);
assert.ok(game, 'Pass the game whose ordinary, multiplayer and fixture builds should be checked');
function readBuild(variant, profile, output) {
  const [target] = targets({game, variant});
  const owner = resolve(root, target.directory);
  const folder = output ? resolve(output) : resolve(owner, 'web/artifacts', profile);
  const {build, binary} = readSdlBuild(owner, folder, game, profile);
  const {wasm, fixtures, multiplayer} = binary;
  const sources = Object.keys(build.sourceFiles);
  if (variant === 'multiplayer') {
    const imports = {};
    for (const {module, name} of WebAssembly.Module.imports(wasm)) {
      (imports[module] ??= {})[name] = () => { throw new Error('Unexpected host call: ' + name); };
    }
    const {sdl_files_variant} = new WebAssembly.Instance(wasm, imports).exports;
    assert.deepEqual([0, 1, 2].map(mode => sdl_files_variant(mode)), [0, 1, 0], profile);
  }
  return {profile, sha256: build.sha256, sourceDigest: build.sourceDigest,
    sources, fixtureExports: fixtures, multiplayer};
}

const normal = readBuild('normal', 'sdl3', normalFolder);
const mp = readBuild('multiplayer', 'multiplayer', mpFolder);
const fixture = readBuild('multiplayer', 'multiplayer-fixtures', fixtureFolder);
for (const name of mp.multiplayer) assert.ok(fixture.multiplayer.includes(name), name);
if (game === 'th08') {
  for (const name of ['enemy', 'screen', 'pools', 'resources', 'world', 'correction']) {
    const path = '../../tests/th08/multiplayer/' + name + (name === 'correction' ? '' : '-journal') + '-fixture.hpp';
    assert.ok(fixture.sources.includes(path), path);
    assert.ok(!normal.sources.includes(path) && !mp.sources.includes(path), path);
  }
  for (const name of ['spectator_connect', 'spectator_status', 'session_build', 'wire_apply',
    'session_ready', 'capture_local', 'capture_input', 'input_build', 'netplay_status', 'connect',
    'network_poll', 'network_error', 'driver_status', 'reconcile', 'canonical_state']) {
    assert.ok(mp.multiplayer.includes('multiplayer_' + name), name);
  }
  for (const name of ['die', 'place', 'power', 'status', 'items', 'item_status', 'enemy_journal',
    'screen_journal', 'pools_journal', 'resources_journal', 'world_journal', 'native_correction',
    'audio_clock', 'audio_routing', 'spectator_diagnostics', 'spectator_checkpoint_info']) assert.ok(fixture.fixtureExports.includes('mp_fixture_' + name), name);
}
if (game === 'th10') {
  for (const name of ['prepare', 'draw_state_oracle', 'collision_oracle']) {
    assert.ok(fixture.fixtureExports.includes('mp_fixture_' + name), name);
  }
}
const profiles = [normal, mp, fixture].map(({profile, sha256, sourceDigest, fixtureExports, multiplayer}) =>
  ({profile, sha256, sourceDigest, fixtureExports, multiplayerExportCount: multiplayer.length}));
console.log(JSON.stringify({game, passed: true, profiles}, null, 2));
