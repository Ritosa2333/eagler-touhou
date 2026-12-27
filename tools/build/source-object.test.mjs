import assert from 'node:assert/strict';
import {test} from 'node:test';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {createObjectCompiler} from './object-compiler.mjs';
import {dirname,resolve} from 'node:path';
import {sourceObjectPath} from './source-object.mjs';

test('absolute and parent-directory shared inputs stay inside the object cache',()=>{
  const workspace=resolve('ports/th08'),objects=resolve(workspace,'web/artifacts/sdl3/objects');
  const inputs=[resolve('common/third_party/imgui/imgui.cpp'),resolve(workspace,'web/cpp/game/Player.cpp'),
    resolve(workspace,'../../common/third_party/imgui/imgui_draw.cpp')];
  const outputs=inputs.map(source=>sourceObjectPath(objects,workspace,source));
  for(const output of outputs)assert.equal(dirname(output),objects);
  assert.equal(new Set(outputs).size,inputs.length);
  assert.notEqual(sourceObjectPath(objects,workspace,resolve('common/a.cpp')),
    sourceObjectPath(objects,workspace,resolve('common/nested/a.cpp')));
});

test('incremental compilation follows actual includes and links exactly those objects', async t => {
  const workspace = mkdtempSync(resolve(tmpdir(), 'game objects '));
  t.after(() => rmSync(workspace, {recursive: true, force: true}));
  const objects = resolve(workspace, 'cache');
  const output = resolve(workspace, process.platform === 'win32' ? 'value.exe' : 'value');
  const sources = ['audio.cpp', 'game.cpp'];
  const gain = resolve(workspace, 'shared gain.inc');
  const header = resolve(workspace, 'audio.hpp');
  writeFileSync(header, '#include "shared gain.inc"\n');
  writeFileSync(gain, '#define GAIN 12\n');
  writeFileSync(resolve(workspace, 'audio.cpp'), '#include "audio.hpp"\nint volume() { return GAIN; }\n');
  writeFileSync(resolve(workspace, 'game.cpp'), 'int volume();\nint main() { return volume() + LEVEL; }\n');

  const start = () => createObjectCompiler({
    command: [process.env.CXX || 'g++'], workspace, cwd: workspace, objects, sources, headers: [header],
  });
  async function check(level, expected) {
    const build = start();
    const paths = await build.compileAll(sources, ['-DLEVEL=' + level]);
    const inventory = await build.link([...paths, '-o', output]);
    assert.equal(spawnSync(output, [], {windowsHide: true}).status, expected);
    assert.equal(inventory['shared gain.inc'], createHash('sha256').update(readFileSync(gain)).digest('hex'));
    const rebuilt = paths.filter(path => statSync(path).mtimeMs !== 100000);
    for (const path of paths) utimesSync(path, 100, 100);
    return rebuilt;
  }

  const [audio, game] = await check(1, 13);
  assert.ok(audio && game && audio !== game);
  assert.deepEqual(await check(1, 13), []);
  writeFileSync(gain, '#define GAIN 19\n');
  assert.deepEqual(await check(1, 20), [audio]);
  writeFileSync(gain, '#define GAIN 12\n');
  assert.deepEqual(await check(1, 13), [audio]);
  assert.deepEqual(await check(2, 14), [audio, game]);

  writeFileSync(game, 'invalid object');
  assert.deepEqual(await check(2, 14), [game]);
  rmSync(audio + '.d');
  assert.deepEqual(await check(2, 14), [audio]);

  const interrupted = start();
  const paths = await interrupted.compileAll(sources, ['-DLEVEL=9']);
  writeFileSync(gain, '#define GAIN 5\n');
  await assert.rejects(interrupted.link([...paths, '-o', output]), /Source changed/);
  for (const path of paths) utimesSync(path, 100, 100);
  assert.deepEqual(await check(9, 14), [audio, game]);
});
