// Run against the object directory of one real paired build. Nothing below
// writes into the game, the source checkout or the supplied build.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {appendFileSync, cpSync, existsSync, mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {join, resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {writeRuntimeGeneration, verifyRuntimeGenerationDirectory} from '../../../launcher/lib/runtime-generations.mjs';
import {th19Program, th19RoomBuild} from '../../../ports/th19/web/sdl-runtime/netplay.mjs';
import {requireReplayBuild} from '../../../ports/th19/web/sdl-runtime/replay-session.mjs';
import {loadBattleFrames} from '../../../ports/th19/web/sdl-runtime/rollback-session.mjs';

const root = resolve(import.meta.dirname, '../../..');
const input = resolve(process.env.TH19_BUILD_DIR || join(root, 'ports/th19/web/artifacts/sdl3'));
const frame = 'th19-frames.wasm';
const read = file => JSON.parse(readFileSync(file));
const hash = file => createHash('sha256').update(readFileSync(file)).digest('hex');

test('normal, multiplayer and standalone TH19 packages keep the matching frame module', async () => {
  const out = mkdtempSync(join(tmpdir(), 'th19-frame-package-'));
  try {
    const owner = join(out, 'ports/th19'), objects = join(out, 'objects');
    function copy(name) { cpSync(join(root, name), join(out, name), {recursive:true}); }
    for (const name of ['scripts', 'web/cpp', 'web/sdl-runtime', 'portable']) copy('ports/th19/' + name);
    copy('common/include');
    copy('common/browser/browser-gamepad-input.hpp');
    copy('common/core/netplay/NetplayCore.cpp');
    for (const name of ['BattleInputs.cpp','WebBattleInputs.cpp','BattleInputs.hpp','Versus.hpp'])
      copy('ports/th19/multiplayer/' + name);
    const programs = ['th19.mjs','th19.wasm',frame,'th19-frames-build.json'];
    for (const name of programs) cpSync(join(input, name), join(objects, name));
    const game = new WebAssembly.Module(readFileSync(join(objects,'th19.wasm')));
    assert.deepEqual(WebAssembly.Module.exports(game).filter(({name}) => name.startsWith('th19_test_')), [],
      'Browser fixture exports are forbidden in the game package');

    function run(destination, multiplayer, inspect = false) {
      const args = [join(owner,'scripts/build-runtime.mjs'), inspect ? '--print-inputs' : '--package-only'];
      if (multiplayer) args.push('--multiplayer');
      const env = {...process.env, EAGLER_COMMON_ROOT:join(out,'common'),
        TH19_BUILD_DIR:objects, TH19_OUTPUT_DIR:join(out, destination)};
      return JSON.parse(execFileSync(process.execPath, args, {env, encoding:'utf8', stdio:'pipe'}));
    }
    const normal = run('normal',false,true), multi = run('multi',true,true);
    for (const file of ['multiplayer/BattleInputs.cpp','multiplayer/WebBattleInputs.cpp','../../common/core/netplay/NetplayCore.cpp']) {
      assert.ok(multi.translationUnits.includes(file) && multi.inputs[file]);
      assert.ok(!normal.translationUnits.includes(file) && !normal.inputs[file]);
    }
    assert.ok(multi.inputs['../../common/include/eagler/netplay/FrameDriver.hpp']);
    for (const [target, mp] of [['normal',false],['multi',true],['ports/th19/runtime',false]]) {
      const {output} = run(target,mp);
      const standalone = target.endsWith('/runtime'), paired = mp || standalone;
      const manifest = read(join(output, 'manifest.json'));
      const inventory = read(join(output, 'runtime-files.json')).files;
      assert.equal(!!inventory[frame], paired);
      assert.equal(existsSync(join(output, frame)), paired);
      assert.equal(manifest.frameId, paired ? hash(join(objects,frame)) : undefined);
      assert.equal(inventory['th19.wasm'].sha256, hash(join(objects,'th19.wasm')));
      assert.equal(!!inventory['th19-multiplayer.html'], standalone);
      assert.equal(manifest.product, mp ? 'th19mp' : 'th19');
      assert.equal(manifest.profile, mp ? 'multiplayer' : 'production');
      assert.equal(manifest.features.multiplayer, mp);
      assert.equal(manifest.execution.sha256, inventory['th19.wasm'].sha256);
      assert.equal(manifest.execution.loaderSha256, inventory['th19.mjs'].sha256);
      const packaged = await import(pathToFileURL(join(output, 'rollback-session.mjs')));
      if (!paired) {
        await assert.rejects(packaged.loadBattleFrames(hash(join(objects, frame)), () => assert.fail('unexpected fetch')),
          /multiplayer is unavailable/);
      } else {
        const module = await packaged.loadBattleFrames(manifest.frameId, url => new Response(readFileSync(url)));
        assert.ok(module instanceof WebAssembly.Module);
      }
      if (!standalone) {
        const root = mp ? 'runtime/th19/multiplayer/' : 'runtime/th19/';
        const site = join(out, 'site');
        const generation = await writeRuntimeGeneration({site, root, source:output, entry:'th19.html',
          names:Object.keys(inventory), expected:inventory});
        await verifyRuntimeGenerationDirectory(site, root, generation);
        if (mp) {
          checkProgram(manifest, root, generation.generation);
          const names = Object.keys(inventory).filter(name => name !== frame);
          await assert.rejects(writeRuntimeGeneration({site, root, source:output, entry:'th19.html', names}),
            /Runtime dependency is not declared/);
        }
      } else {
        const program = th19Program(manifest, 'http://localhost/th19-multiplayer.html', 'http://localhost/netplay.mjs');
        assert.equal(th19RoomBuild(program, new URL('ws://localhost/?room=th19mp-0001')), manifest.buildId);
        assert.throws(() => th19RoomBuild(program, new URL('ws://localhost/?runtimeGeneration=' + manifest.buildId)));
      }
      if (paired) {
        await assert.rejects(loadBattleFrames(manifest.frameId, async () => new Response(new Uint8Array(32))),
          /Wrong TH19 frame module/);
      }
    }
    assert.throws(() => run('multi',false), /separate ordinary/);
    const bad = () => run('bad',true);
    for (const name of programs) {
      const file = join(objects, name);
      rmSync(file);
      assert.throws(bad, /ENOENT|Missing TH19 frame build receipt/);
      cpSync(join(input,name),file);
      if (name.endsWith('.json')) continue;
      appendFileSync(file, 'changed');
      assert.throws(bad, /inventory differs/);
      cpSync(join(input,name),file);
    }
    appendFileSync(join(out,'common/core/netplay/NetplayCore.cpp'), '\n');
    assert.throws(bad, /inventory differs/);
    assert.ok(!existsSync(join(out,'bad')));
    rmSync(join(out,'ports/th19/multiplayer'),{recursive:true});
    run('isolated',false);
    rmSync(join(owner,'runtime'),{recursive:true});
    const solo = run('ports/th19/runtime',false);
    assert.ok(!solo.files.includes(frame) && !solo.files.includes('th19-multiplayer.html'));
  } finally { rmSync(out, {recursive:true,force:true}); }
});

function checkProgram(manifest, root, generation) {
  const base = 'https://example.invalid/nested/' + root + generation + '/';
  const entry = base + 'th19.html?managedData=1&runtimeEpoch=11';
  const source = base + 'netplay.mjs';
  const program = th19Program(manifest, entry, source);
  const room = new URL('wss://example.invalid/?room=th19mp-1234&run=1&player=0');
  assert.notEqual(manifest.buildId, generation);
  assert.throws(() => th19RoomBuild(program, room));
  room.searchParams.set('runtimeGeneration', manifest.buildId);
  assert.throws(() => th19RoomBuild(program, room));
  room.searchParams.set('runtimeGeneration', generation);
  assert.equal(th19RoomBuild(program, room), generation);
  room.searchParams.append('runtimeGeneration', generation);
  assert.throws(() => th19RoomBuild(program, room));
  assert.throws(() => th19Program(manifest, entry.replace(generation, manifest.buildId), source));
  assert.throws(() => th19Program(manifest, entry, 'https://example.invalid/netplay.mjs'));
  assert.throws(() => th19Program({...manifest, product:'th19'}, entry, source));
  const accept = (build, kind = 'versus') => requireReplayBuild({build, kind}, program.build, program.buildId);
  accept(generation);
  accept(manifest.buildId);
  assert.throws(() => accept(generation, 'normal'));
  assert.throws(() => accept('0'.repeat(64)));
}
