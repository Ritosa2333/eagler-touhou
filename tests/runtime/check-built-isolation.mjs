import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync, readdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {root, targets} from '../../tools/ports/inputs.mjs';

const game = process.argv[2];
assert.ok(game, 'Pass the game whose ordinary, multiplayer and fixture builds should be checked');
const digest = bytes => createHash('sha256').update(bytes).digest('hex');

function readBuild(variant, profile) {
  const [target] = targets({game, variant});
  const owner = resolve(root, target.directory);
  const folder = resolve(owner, 'web/artifacts', profile);
  const build = JSON.parse(readFileSync(resolve(folder, 'build.json'), 'utf8'));
  const diagnostic = profile === 'multiplayer-fixtures';
  assert.equal(build.game, game);
  assert.equal(build.profile, profile);
  assert.equal(build.diagnostic, diagnostic);
  const binaries = readdirSync(folder).filter(file => file.endsWith('.wasm'));
  assert.equal(binaries.length, 1, folder);
  const bytes = readFileSync(resolve(folder, binaries[0]));
  assert.equal(digest(bytes), build.sha256);
  assert.equal(digest(readFileSync(resolve(folder, binaries[0].replace(/\.wasm$/, '.mjs')))), build.loaderSha256);
  const sources = Object.keys(build.sourceFiles);
  assert.ok(sources.some(name => name.startsWith('web/cpp/game/')), profile);
  for (const name of sources) {
    assert.equal(digest(readFileSync(resolve(owner, name))), build.sourceFiles[name], name);
  }
  assert.equal(sources.includes('portable/multiplayer/FixtureExports.cpp'), diagnostic);
  const wasm = new WebAssembly.Module(bytes);
  const names = WebAssembly.Module.exports(wasm).map(entry => entry.name);
  const fixtures = names.filter(name => name.startsWith('mp_fixture_'));
  const multiplayer = names.filter(name => name.startsWith('multiplayer_'));
  assert.equal(fixtures.length > 0, diagnostic, profile);
  assert.equal(multiplayer.length > 0, variant === 'multiplayer', profile);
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

const normal = readBuild('normal', 'sdl3');
const mp = readBuild('multiplayer', 'multiplayer');
const fixture = readBuild('multiplayer', 'multiplayer-fixtures');
for (const name of mp.multiplayer) assert.ok(fixture.multiplayer.includes(name), name);
if (game === 'th08') {
  for (const name of ['enemy', 'screen', 'pools', 'resources', 'world', 'correction']) {
    const path = 'portable/multiplayer/' + name + (name === 'correction' ? '' : '-journal') + '-fixture.hpp';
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
