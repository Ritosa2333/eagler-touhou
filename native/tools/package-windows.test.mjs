import assert from 'node:assert/strict';
import {mkdir, mkdtemp, readFile, readdir, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {packageWindows} from './package-windows.mjs';

function image(machine) {
  const bytes = Buffer.alloc(70);
  bytes.write('MZ');
  bytes.writeUInt32LE(64, 60);
  bytes.write('PE', 64);
  bytes.writeUInt16LE(machine, 68);
  return bytes;
}

test('Windows bundle uses catalog targets and publishes only complete builds', async t => {
  const root = await mkdtemp(join(tmpdir(), 'bundle-test-'));
  t.after(() => rm(root, {recursive:true, force:true}));
  const release = join(root, 'Flutter Release');
  const output = join(root, 'client');
  const assets = join(release, 'data/flutter_assets/assets');
  const build = join(root, 'build');
  await mkdir(assets, {recursive:true});
  await mkdir(build);
  await writeFile(join(release, 'touhouonline.exe'), image(0x8664));
  await writeFile(join(release, 'data/app.so'), 'aot');
  const profile = {product:'th12', target:'th12'};
  await writeFile(join(assets, 'game_catalog.json'), JSON.stringify([
    {settings:{nativeLaunch:{single:profile}}},
  ]));
  await writeFile(join(build, 'CMakeCache.txt'), 'CMAKE_BUILD_TYPE:STRING=Release\n');
  await writeFile(join(build, 'cmake_install.cmake'), [
    'file(COPY "${CMAKE_CURRENT_LIST_DIR}/th12.exe" DESTINATION "${CMAKE_INSTALL_PREFIX}/bin")',
  ].join('\n'));
  const input = 'th12=' + build;
  await assert.rejects(packageWindows(release, output, ['other=' + build]), /Invalid/);
  await assert.rejects(packageWindows(release, output, [input, input]), /duplicate/);
  await writeFile(join(build, 'th12.exe'), image(0xaa64));
  await assert.rejects(packageWindows(release, output, [input]), /architecture/);
  assert.deepEqual((await readdir(root)).sort(), ['Flutter Release', 'build']);
  await writeFile(join(build, 'th12.exe'), image(0x8664));
  await packageWindows(release, output, [input]);
  assert.deepEqual(await readFile(join(output, 'native-runtime/th12/bin/th12.exe')), image(0x8664));
  assert.equal(await readFile(join(output, 'data/app.so'), 'utf8'), 'aot');
  await assert.rejects(packageWindows(release, output, [input]), /unused/);
});
