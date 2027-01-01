import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {cp, mkdir, mkdtemp, realpath, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {dirname, join, resolve, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import test from 'node:test';

const checkout = fileURLToPath(new URL('../../../', import.meta.url));
const script = 'ports/th09/web/scripts/build-sdl.mjs';
function run(cwd, flag) {
  return spawnSync(process.execPath, [script, flag, '--print-inputs'], {
    cwd, encoding:'utf8', maxBuffer:4 * 1024 * 1024,
    env:{...process.env, EAGLER_COMMON_ROOT:join(cwd, 'common'), TH09_OUTPUT:join(cwd, 'out')},
  });
}
function plan(cwd, flag) {
  const result = run(cwd, flag);
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

test('TH09 standalone compiler inputs survive removal of the room world, transport and HUD', async t => {
  const shared = plan(checkout, '--release'), solo = plan(checkout, '--standalone');
  assert.ok(shared.translationUnits.includes('web/cpp/sdl/SharedPeerTransport.cpp'));
  assert.ok(solo.translationUnits.includes('web/cpp/game/GameSession.cpp'));
  assert.ok(solo.compilerFlags.includes('-DTH09_WEB_STANDALONE=1'));
  for (const file of ['web/cpp/sdl/Application.cpp', 'web/cpp/game/GameSession.hpp', 'web/cpp/sdl/WebFrameCadence.hpp']) {
    assert.ok(solo.inputs[file]);
    assert.deepEqual(solo.inputs[file], shared.inputs[file]);
  }
  const root = await mkdtemp(join(await realpath(tmpdir()), 'th09-standalone-'));
  t.after(() => rm(root, {recursive:true, force:true}));
  await cp(join(checkout, 'tools/build'), join(root, 'tools/build'), {recursive:true});
  await mkdir(dirname(join(root, script)), {recursive:true});
  await cp(join(checkout, script), join(root, script));
  for (const name of Object.keys(solo.inputs)) {
    assert.doesNotMatch(name, /\/(?:multiplayer|netplay|overlay)\/|SharedPeerTransport|NetworkInput|RoomHud/i);
    const file = resolve(root, 'ports/th09', name);
    assert.ok(file.startsWith(root + sep));
    await mkdir(dirname(file), {recursive:true});
    await cp(resolve(checkout, 'ports/th09', name), file);
  }
  assert.deepEqual(plan(root, '--standalone').inputs, solo.inputs);
  assert.notEqual(run(root, '--release').status, 0, 'the shared target still needs the room sources');
});
