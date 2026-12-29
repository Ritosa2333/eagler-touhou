// Run against the object directory of one real paired build. Nothing below
// writes into the game, the source checkout or the supplied build.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {appendFileSync, cpSync, existsSync, mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {loadBattleFrames} from '../../ports/th19/web/sdl-runtime/rollback-session.mjs';

const root = resolve(import.meta.dirname, '../..');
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
      copy('ports/th19-mp/' + name);
    const programs = ['th19.mjs','th19.wasm',frame,'th19-frames-build.json'];
    for (const name of programs) cpSync(join(input, name), join(objects, name));

    function run(destination, multiplayer, inspect = false) {
      const args = [join(owner,'scripts/build-runtime.mjs'), inspect ? '--print-inputs' : '--package-only'];
      if (multiplayer) args.push('--multiplayer');
      const env = {...process.env, EAGLER_COMMON_ROOT:join(out,'common'),
        TH19_BUILD_DIR:objects, TH19_OUTPUT_DIR:join(out, destination)};
      return JSON.parse(execFileSync(process.execPath, args, {env, encoding:'utf8', stdio:'pipe'}));
    }
    const normal = run('normal',false,true), multi = run('multi',true,true);
    for (const file of ['../th19-mp/BattleInputs.cpp','../th19-mp/WebBattleInputs.cpp','../../common/core/netplay/NetplayCore.cpp']) {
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
    rmSync(join(out,'ports/th19-mp'),{recursive:true});
    run('isolated',false);
    rmSync(join(owner,'runtime'),{recursive:true});
    const solo = run('ports/th19/runtime',false);
    assert.ok(!solo.files.includes(frame) && !solo.files.includes('th19-multiplayer.html'));
  } finally { rmSync(out, {recursive:true,force:true}); }
});
