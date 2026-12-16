import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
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
  const shared = {product:'th09mp', target:'th09'};
  const profile = {product:'th12', target:'th12'};
  await writeFile(join(assets, 'game_catalog.json'), JSON.stringify([
    {id:'th12',settings:{nativeLaunch:{single:profile}}},
    {id:'th09',settings:{nativeLaunch:{single:shared,multiplayer:shared}}},
  ]));
  await writeFile(join(build, 'CMakeCache.txt'), 'CMAKE_BUILD_TYPE:STRING=Release\n');
  await writeFile(join(build, 'cmake_install.cmake'), [
    'file(COPY "${CMAKE_CURRENT_LIST_DIR}/th12.exe" DESTINATION "${CMAKE_INSTALL_PREFIX}/bin")',
    'if(EXISTS "${CMAKE_CURRENT_LIST_DIR}/native-build.json")',
    '  file(COPY "${CMAKE_CURRENT_LIST_DIR}/native-build.json" DESTINATION "${CMAKE_INSTALL_PREFIX}")',
    'endif()',
  ].join('\n'));
  const input = 'th12=' + build;
  await assert.rejects(packageWindows(release, output, ['other=' + build]), /Invalid/);
  await assert.rejects(packageWindows(release, output, [input, input]), /duplicate/);
  await assert.rejects(packageWindows(release, output, ['th09=' + build, 'th09mp=' + build]), /duplicate/);
  await writeFile(join(build, 'th12.exe'), image(0xaa64));
  await assert.rejects(packageWindows(release, output, [input]), /architecture/);
  assert.deepEqual((await readdir(root)).sort(), ['Flutter Release', 'build']);
  await writeFile(join(build, 'th12.exe'), image(0x8664));
  const receipt = {schema:'eagler-touhou/native-build/1', product:'th12',
    target:'windows-x64', entry:'bin/th12.exe', bytes:70, sha256:createHash('sha256').update(image(0x8664)).digest('hex')};
  const receiptPath = join(build, 'native-build.json');
  await writeFile(receiptPath, JSON.stringify({...receipt, product:'th15'}));
  await assert.rejects(packageWindows(release, output, [input]), /identity differs/);
  await writeFile(receiptPath, JSON.stringify(receipt));
  await packageWindows(release, output, [input]);
  assert.deepEqual(await readFile(join(output, 'native-runtime/th12/bin/th12.exe')), image(0x8664));
  assert.equal(await readFile(join(output, 'data/app.so'), 'utf8'), 'aot');
  await assert.rejects(packageWindows(release, output, [input]), /unused/);
});
