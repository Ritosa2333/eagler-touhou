import test from 'node:test';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {mkdtemp, mkdir, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import {createHash} from 'node:crypto';
import {writeReleaseManifest} from './release-manifest.mjs';
import {NATIVE_BUILD_SCHEMA, packageNativeRuntimes, prepareNativeRuntime} from './native-runtime-release.mjs';

// Contract-only IO fixtures. Actual PE/ELF startup, cross-language identity,
// replay and RTC acceptance use the qualified native installation packages.
async function installedFixtures(root, targets = ['windows-x64', 'linux-x64']) {
  const packages = [];
  const receipt = async (item, product = 'th11mp', protocol) => {
    const bytes = await readFile(join(item.root, item.entry));
    await writeFile(join(item.root, 'native-build.json'), JSON.stringify({schema:NATIVE_BUILD_SCHEMA, product, protocol,
      target:item.target, entry:item.entry, bytes:bytes.length, sha256:createHash('sha256').update(bytes).digest('hex'),
      runtimeReader:2, compiler:{id:'Fixture', version:'0', standard:17}}));
  };
  for (const target of targets) {
    const input = join(root, 'input', target);
    const entry = 'bin/game' + (target.startsWith('windows') ? '.exe' : '');
    await mkdir(join(input, 'bin'), {recursive:true});
    await writeFile(join(input, entry), target + ' code fixture');
    await writeFile(join(input, 'bin', 'libstdc++-fixture.txt'), 'dependency fixture');
    const item = {target, root:input, entry, files:['bin/libstdc++-fixture.txt', entry, 'native-build.json']};
    await receipt(item);
    packages.push(item);
  }
  return {packages, receipt};
}

test('Android room commands use the installed library and verify the multiplayer product', async t => {
  const root = await mkdtemp(join(tmpdir(), 'eagler-android-room-'));
  t.after(() => rm(root, {recursive:true, force:true}));
  const catalog = new URL('../../common/android/assets/android-runtimes.json', import.meta.url);
  const {runtimes} = JSON.parse(await readFile(catalog, 'utf8'));
  const cli = fileURLToPath(new URL('../scripts/prepare-native-runtime.mjs', import.meta.url));
  const {packages, receipt} = await installedFixtures(root, ['windows-x64']);
  const [host] = packages;
  const run = (id, input) => spawnSync(process.execPath,
    [cli, 'android-' + id + '-room', input, host.target], {encoding:'utf8'});
  let previous;
  for (const [id, runtime] of Object.entries(runtimes)) {
    if (runtime.room === 'none') continue;
    const product = runtime.game + 'mp';
    await receipt(host, product);
    const [variant] = await packageNativeRuntimes({product, sources:{fixture:{revision:'room'}}, packages},
      join(root, 'output', id));
    const child = run(id, variant.root);
    assert.equal(child.status, 0, child.stderr);
    const {runtimeGeneration, buildWords} = variant;
    assert.deepEqual(JSON.parse(child.stdout), product === 'th09mp'
      ? {runtimeGeneration, build:runtimeGeneration.slice(0, 24)}
      : {runtimeGeneration, buildWords});
    if (previous && previous.product !== product) {
      const swapped = run(id, previous.root);
      assert.notEqual(swapped.status, 0);
      assert.match(swapped.stderr, /product or generation mismatch/);
    }
    previous = variant;
  }
  for (const id of ['th10', 'th09mp', 'th99mp', 'constructor']) {
    const invalid = run(id, previous.root);
    assert.notEqual(invalid.status, 0);
    assert.match(invalid.stderr, /Unknown Android room runtime/);
  }
});

test('native release selection and immutable group preparation', async t => {
  const root = await mkdtemp(join(tmpdir(), 'eagler-native-release-'));
  t.after(() => rm(root, {recursive:true, force:true}));
  const {packages, receipt} = await installedFixtures(root);
  const recipe = {product:'th11mp', sources:{fixture:{revision:'contract-only'}}, packages};
  const output = join(root, 'output');
  await writeFile(join(packages[0].root, 'bin', 'local.dat'), 'unselected input');
  const prepared = await packageNativeRuntimes(recipe, output);
  assert.equal(prepared.length, 2);
  assert.equal(prepared[0].generation, prepared[1].generation);
  assert.deepEqual(prepared[0].buildWords, prepared[1].buildWords);
  const again = await packageNativeRuntimes({...recipe, packages:[...packages].reverse()}, output);
  assert.deepEqual(again, prepared, 'input enumeration order does not create another group');
  const fromInstall = [];
  for (const item of packages) {
    const installManifest = join(root, item.target + '-install.txt');
    await writeFile(installManifest, item.files.map(path => join(item.root, path)).join('\n') + '\n');
    fromInstall.push({target:item.target, root:item.root, entry:item.entry, installManifest});
  }
  assert.deepEqual(await packageNativeRuntimes({...recipe, packages:fromInstall}, output), prepared,
    'CMake installation manifests select the same installed payload');
  const windows = prepared.find(value => value.target === 'windows-x64');
  await assert.rejects(prepareNativeRuntime(windows.root, {product:'th15mp', target:'windows-x64'}), /product or generation mismatch/);
  await assert.rejects(prepareNativeRuntime(windows.root, {product:'th11mp', target:'linux-x64'}), /target mismatch/);
  await assert.rejects(packageNativeRuntimes({...recipe, sources:{fixture:{revision:'different provenance'}}}, output), /provenance mismatch/);
  await assert.rejects(packageNativeRuntimes({...recipe, packages:[{...packages[0], entry:'bin/not-installed.exe'}]}, output), /build receipt does not match/);
  await assert.rejects(packageNativeRuntimes({...recipe, packages:[{...packages[0], target:'windows-arm64'}]}, output), /build receipt does not match/);
  await assert.rejects(packageNativeRuntimes({...recipe, packages:[{...packages[0], files:['../outside']}]}, output), /Invalid installed native Runtime path/);
  await assert.rejects(packageNativeRuntimes(recipe, packages[0].root), /overlaps an input/);

  const extra = join(windows.root, 'bin', 'local.dat');
  await writeFile(extra, 'unselected output');
  await assert.rejects(prepareNativeRuntime(windows.root, {product:'th11mp', target:'windows-x64'}), /Unexpected release file/);
  await assert.rejects(packageNativeRuntimes(recipe, output), /Unexpected release file/);
  await rm(extra);
  const sibling = join(dirname(windows.root), 'other-product');
  await mkdir(sibling);
  await writeFile(join(sibling, 'native-runtime.json'), 'another product');
  await assert.rejects(packageNativeRuntimes(recipe, output), /Unexpected native Runtime group entry/);
  await rm(sibling, {recursive:true});
  assert.deepEqual(await packageNativeRuntimes(recipe, output), prepared);

  const dependency = join(windows.root, 'bin', 'libstdc++-fixture.txt');
  const original = await readFile(dependency), changed = Buffer.from(original);
  changed[0] ^= 1; await writeFile(dependency, changed);
  await assert.rejects(prepareNativeRuntime(windows.root, {product:'th11mp', target:'windows-x64'}), /release file mismatch/);
  await writeFile(dependency, original);
  assert.equal((await prepareNativeRuntime(windows.root, {product:'th11mp', target:'windows-x64'})).generation, windows.generation);

  const linux = packages.find(value => value.target === 'linux-x64');
  await writeFile(join(linux.root, linux.entry), 'changed peer code fixture');
  await assert.rejects(packageNativeRuntimes(recipe, output), /build receipt does not match/);
  await receipt(linux);
  const updated = await packageNativeRuntimes(recipe, output);
  assert.notEqual(updated[0].generation, prepared[0].generation, 'changing one participating artifact updates the group for every target');
  assert.equal(updated[0].generation, updated[1].generation);
  assert.equal((await prepareNativeRuntime(windows.root, {product:'th11mp', target:'windows-x64'})).generation, windows.generation,
    'a new group does not rewrite the prior installed group');
});

test('declared native gameplay identity survives binary and transport changes only for the selected product', async t => {
  const root = await mkdtemp(join(tmpdir(), 'eagler-native-protocol-'));
  t.after(() => rm(root, {recursive:true, force:true}));
  const {packages, receipt} = await installedFixtures(root);
  const [host, other] = packages, output = join(root, 'output');
  const recipe = {product:'th10mp', sources:{fixture:{revision:'protocol'}}, packages:[host]};
  const marker = 'bin/native-room.json';
  host.files.push(marker);
  await writeFile(join(host.root, marker), '{"webRtc":false}');
  await receipt(host, recipe.product);
  const [legacy] = await packageNativeRuntimes(recipe, output);
  assert.equal(legacy.runtimeGeneration, legacy.generation);

  await receipt(host, recipe.product, 1);
  const [udp] = await packageNativeRuntimes(recipe, output);
  assert.equal(udp.runtimeGeneration, '1ea82b979a6f87bbdc46e3ed9b4d8c3e1ecc86c6c46637fbfff2f256c0f2dfc8');
  assert.deepEqual(udp.buildWords, [514337687, 2591000507, 3695633389, 2605550654]);
  assert.notEqual(udp.generation, legacy.generation);
  await writeFile(join(host.root, marker), '{"webRtc":true}');
  await writeFile(join(host.root, host.entry), 'RTC fixture');
  await assert.rejects(packageNativeRuntimes(recipe, output), /build receipt does not match/);
  await receipt(host, recipe.product, 1);
  const [rtc] = await packageNativeRuntimes(recipe, output);
  assert.notEqual(rtc.generation, udp.generation);
  assert.notEqual(rtc.releaseId, udp.releaseId);
  assert.equal(rtc.runtimeGeneration, udp.runtimeGeneration);
  assert.deepEqual(rtc.buildWords, udp.buildWords);
  await assert.rejects(packageNativeRuntimes({...recipe,
    compatibility:{kind:'native', root:legacy.root, target:legacy.target}}, join(root, 'conflict')), /conflicts/);
  // A valid file inventory alone does not authorize a different gameplay identity.
  const manifest = JSON.parse(await readFile(join(udp.root, 'release-manifest.json'), 'utf8'));
  delete manifest.parameters.nativeBuild.protocol;
  await writeReleaseManifest(udp.root, manifest);
  await assert.rejects(prepareNativeRuntime(udp.root, udp), /compatibility reference mismatch/);
  await writeFile(join(rtc.root, marker), '{"webRtc":false}');
  await assert.rejects(prepareNativeRuntime(rtc.root, rtc), /release file mismatch/);

  await receipt(other, recipe.product);
  await assert.rejects(packageNativeRuntimes({...recipe, packages}, output), /Mixed native/);
  await receipt(other, recipe.product, 1);
  const both = await packageNativeRuntimes({...recipe, packages}, output);
  assert(both.every(item => item.runtimeGeneration === udp.runtimeGeneration));
  await receipt(host, recipe.product, 2);
  await assert.rejects(packageNativeRuntimes({...recipe, packages}, output), /Mixed native/);
  await assert.rejects(packageNativeRuntimes({...recipe,
    compatibility:{kind:'native', root:both[0].root, target:both[0].target}}, output), /conflicts/);
  const [fifthPress] = await packageNativeRuntimes(recipe, output);
  assert.notDeepEqual(fifthPress.buildWords, udp.buildWords);
  await receipt(other, recipe.product, 2);
  const updated = await packageNativeRuntimes({...recipe, packages}, output);
  for (const item of updated) {
    assert.equal(item.runtimeGeneration, fifthPress.runtimeGeneration);
    assert.equal(item.runtimeGeneration, 'e5e03c8c0ba2d9cc26bb97137c183b568c540f0fde65b03b4f2fee714036d34c');
    assert.deepEqual(item.buildWords, [0xe5e03c8c, 0x0ba2d9cc, 0x26bb9713, 0x7c183b56]);
  }
  // A pause-menu retry used to restart the world immediately. It must not
  // share a room identity with the clients that wait for an agreed new run.
  await receipt(host, recipe.product, 3);
  await assert.rejects(packageNativeRuntimes({...recipe, packages}, output), /Mixed native/);
  await assert.rejects(packageNativeRuntimes({...recipe,
    compatibility:{kind:'native', root:updated[0].root, target:updated[0].target}}, output), /conflicts/);
  await receipt(other, recipe.product, 3);
  const voting = await packageNativeRuntimes({...recipe, packages}, output);
  for (const item of voting) {
    assert.equal(item.runtimeGeneration, '17413f4109cf4c6e117715ba3bc61ce2c19ec96e15ac082a33f13931dfc94f61');
    assert.deepEqual(item.buildWords, [0x17413f41, 0x09cf4c6e, 0x117715ba, 0x3bc61ce2]);
  }
  for (const item of [...both, ...updated, ...voting]) assert.deepEqual(await prepareNativeRuntime(item.root, item), item);
  for (const revision of [0, 4, Number.MAX_SAFE_INTEGER, '1', null]) {
    await receipt(host, recipe.product, revision);
    await assert.rejects(packageNativeRuntimes(recipe, output), /Unknown native/);
  }
  for (const product of ['th10', 'th11mp']) {
    await receipt(host, product, 1);
    await assert.rejects(packageNativeRuntimes({...recipe, product}, output), /Unknown native/);
  }
  await receipt(host, 'th09mp', 1);
  const [versus] = await packageNativeRuntimes({...recipe, product:'th09mp'}, output);
  assert.equal(versus.runtimeGeneration, '3c5dd4f8b97290c8d2df6a2947f97beb179e020b1c8c57b201a9486f5ac2f150');
  assert.deepEqual(versus.buildWords.slice(0, 3), [0x3c5dd4f8, 0xb97290c8, 0xd2df6a29]);
});

test('frozen Web agreement survives native dependency updates and added targets', async t => {
  const {writeRuntimeGeneration} = await import('./runtime-generations.mjs');
  const root = await mkdtemp(join(tmpdir(), 'eagler-native-web-release-'));
  t.after(() => rm(root, {recursive:true, force:true}));
  const {packages} = await installedFixtures(root);
  const web = join(root, 'web-input'), site = join(root, 'site');
  await mkdir(web);
  const wasm = Buffer.from([0,97,115,109,1,0,0,0]);
  const execution = createHash('sha256').update(wasm).digest('hex');
  const manifest = {game:'th11', protocol:'eagler-touhou/1', product:'th11mp', variant:'multiplayer', profile:'multiplayer',
    features:{multiplayer:true}, execution:{sha256:execution}};
  await writeFile(join(web, 'th11.html'), '<script type="module" src="./loader.mjs"></script>');
  await writeFile(join(web, 'loader.mjs'), 'fetch("./th11.wasm");');
  await writeFile(join(web, 'th11.wasm'), wasm);
  await writeFile(join(web, 'manifest.json'), JSON.stringify(manifest));
  const generation = await writeRuntimeGeneration({site, root:'runtime/th11/multiplayer/', entry:'th11.html', source:web,
    names:['th11.html','loader.mjs','th11.wasm','manifest.json']});
  const recipe = {product:'th11mp', sources:{fixture:{revision:'contract-only'}}, packages,
    compatibility:{kind:'web', site, generation:generation.generation}};
  const output = join(root, 'output'), prepared = await packageNativeRuntimes(recipe, output);
  const expectedBuild = Array.from({length:4}, (_, i) => Number.parseInt(execution.slice(i*8,i*8+8),16));
  for (const item of prepared) {
    assert.equal(item.runtimeGeneration, generation.generation);
    assert.notEqual(item.runtimeGeneration, item.generation);
    assert.deepEqual(item.buildWords, expectedBuild);
  }
  const linux = packages.find(item => item.target === 'linux-x64');
  await writeFile(join(linux.root,'bin/libstdc++-fixture.txt'), 'updated native device dependency');
  const updated = await packageNativeRuntimes(recipe, output);
  assert.notEqual(updated[0].generation, prepared[0].generation);
  assert.equal(updated[0].runtimeGeneration, prepared[0].runtimeGeneration);
  assert.deepEqual(updated[0].buildWords, prepared[0].buildWords);
  const added = await installedFixtures(join(root,'additional'), ['windows-arm64']);
  const extended = await packageNativeRuntimes({...recipe, packages:[...packages,...added.packages]}, output);
  assert.notEqual(extended[0].generation, updated[0].generation);
  assert(extended.every(item => item.runtimeGeneration === generation.generation));
  assert.deepEqual(await packageNativeRuntimes({...recipe,packages:[...packages,...added.packages]}, output), extended);
  assert.equal((await prepareNativeRuntime(prepared[0].root, {product:'th11mp',target:prepared[0].target})).generation, prepared[0].generation);
  await assert.rejects(packageNativeRuntimes({...recipe,parameters:{compatibilityReference:{}}},output), /prepared from a verified Runtime/);
  const frozen = join(site,'runtime/th11/multiplayer',generation.generation,'th11.wasm');
  await writeFile(frozen,Buffer.from([0,97,115,109,1,0,0,1]));
  await assert.rejects(packageNativeRuntimes(recipe,output), /file mismatch/);
});

test('th09 native compatibility checks the shared Web binary before accepting its handshake', async t => {
  const {writeSyntheticRuntimeRelease} = await import('../tests/support/runtime-release-fixture.mjs');
  const {writeRuntimeGeneration} = await import('./runtime-generations.mjs');
  const {wasmFixture, programFunctions} = await import('../../tests/runtime/sdl-program-fixture.mjs');
  const root = await mkdtemp(join(tmpdir(), 'native-th09-web-'));
  t.after(() => rm(root, {recursive: true, force: true}));
  const {packages, receipt} = await installedFixtures(root, ['linux-x64']);
  await receipt(packages[0], 'th09mp');
  const site = join(root, 'site'), source = join(root, 'web');
  const {games} = await writeSyntheticRuntimeRelease(site, {requiredGames:['th09']});
  const sample = games.th09.runtime;
  const pack = generation => packageNativeRuntimes({
    product:'th09mp', packages, sources:{fixture:{revision:'contract-only'}}, compatibility:{kind:'web', site, generation},
  }, join(root, 'output'));
  const [current] = await pack(sample.generation);
  const build = current.buildWords.slice(0, 3).map(word => word.toString(16).padStart(8, '0')).join('');
  assert.equal(build, sample.files['th09.wasm'].sha256.slice(0, 24));
  const names = Object.keys(sample.files);
  for (const name of names) {
    await mkdir(dirname(join(source, name)), {recursive:true});
    await writeFile(join(source, name), await readFile(join(site, sample.root, name)));
  }
  const wrong = wasmFixture(programFunctions('th10', 'normal'));
  await writeFile(join(source, 'th09.wasm'), wrong);
  await writeFile(join(source, 'version.json'), JSON.stringify({game:'th09',
    build:createHash('sha256').update(wrong).digest('hex').slice(0, 24)}));
  const swapped = await writeRuntimeGeneration({site, source, root:'runtime/th09/', entry:'th09.html', names});
  await assert.rejects(pack(swapped.generation), /Missing game function th09_game_open/);
  assert.deepEqual(await pack(sample.generation), [current]);
});

for (const game of ['th08', 'th10']) {
  test(game + ' native compatibility uses the actual multiplayer Web program', async t => {
    const {writeSyntheticRuntimeRelease} = await import('../tests/support/runtime-release-fixture.mjs');
    const {writeRuntimeGeneration} = await import('./runtime-generations.mjs');
    const {programFunctions, wasmFixture} = await import('../../tests/runtime/sdl-program-fixture.mjs');
    const root = await mkdtemp(join(tmpdir(), 'native-web-program-'));
    t.after(() => rm(root, {recursive: true, force: true}));
    const site = join(root, 'site'), output = join(root, 'output'), product = game + 'mp';
    const {packages, receipt} = await installedFixtures(root, ['linux-x64']);
    await receipt(packages[0], product);
    const {games} = await writeSyntheticRuntimeRelease(site, {requiredGames: [game]});
    const sample = games[game].multiplayerRuntime;
    const pack = generation => packageNativeRuntimes({
      product, packages, sources: {fixture: {revision: 'contract-only'}}, compatibility: {kind: 'web', site, generation},
    }, output);
    const [current] = await pack(sample.generation);
    const source = join(root, 'input-web');
    await mkdir(source);
    const read = path => readFile(join(site, sample.root, path));
    const shell = (await read('shell.mjs')).toString();
    const manifest = JSON.parse(await read('manifest.json'));
    const loader = game + '-sdl.mjs', wasm = game + '-sdl.wasm';
    const files = [];
    for (const name of Object.keys(sample.files)) {
      const path = name === game + '.mjs' ? loader : name === game + '.wasm' ? wasm : name;
      files.push(path);
      await mkdir(dirname(join(source, path)), {recursive: true});
      await writeFile(join(source, path), name === 'shell.mjs'
        ? shell.replaceAll('./' + game + '.', './' + game + '-sdl.') : await read(name));
    }
    const freeze = async () => (await writeRuntimeGeneration({site, source,
      root: 'runtime/' + game + '/multiplayer/', entry: game + '.html', names: files})).generation;
    const [old] = await pack(await freeze());
    assert.notEqual(old.runtimeGeneration, current.runtimeGeneration);
    assert.deepEqual(old.buildWords, current.buildWords);
    await writeFile(join(source, loader), 'export default function previousLoader() {}');
    await assert.rejects(pack(await freeze()), /executable identity/);
    await writeFile(join(source, loader), await read(game + '.mjs'));
    const ordinary = wasmFixture(programFunctions(game, 'normal'));
    manifest.execution.sha256 = createHash('sha256').update(ordinary).digest('hex');
    await writeFile(join(source, wasm), ordinary);
    await writeFile(join(source, 'manifest.json'), JSON.stringify(manifest));
    await assert.rejects(pack(await freeze()), /missing the room HUD/);
    assert.deepEqual(await pack(sample.generation), [current]);
  });
}

test('native compatibility reference needs no Web runtime and binds its verified payload', async t => {
  const root = await mkdtemp(join(tmpdir(), 'eagler-native-reference-'));
  t.after(() => rm(root, {recursive:true, force:true}));
  const {packages} = await installedFixtures(root), output = join(root,'output');
  const recipe = {product:'th11mp', sources:{fixture:{revision:'contract-only'}}, packages};
  const receiptFile = join(packages[0].root,'native-build.json');
  const receipt = JSON.parse(await readFile(receiptFile,'utf8'));
  delete receipt.runtimeReader;
  await writeFile(receiptFile,JSON.stringify(receipt));
  const original = await packageNativeRuntimes(recipe, output), reference = original.find(item => item.target === packages[0].target);
  const compatible = {...recipe, compatibility:{kind:'native',root:reference.root,target:reference.target}};
  await assert.rejects(packageNativeRuntimes(compatible,output), /requires reader 2/);
  receipt.runtimeReader=2;
  await writeFile(receiptFile,JSON.stringify(receipt));
  await writeFile(join(packages[0].root,'bin/libstdc++-fixture.txt'),'new platform dependency');
  const updated = await packageNativeRuntimes(compatible, output);
  assert.notEqual(updated[0].generation, reference.generation);
  assert(updated.every(item => item.runtimeGeneration === reference.runtimeGeneration));
  assert.deepEqual(updated[0].buildWords, reference.buildWords);
  assert.deepEqual(await packageNativeRuntimes(compatible,output),updated);
  const referenceFile = join(reference.root,'bin/libstdc++-fixture.txt');
  await writeFile(referenceFile,'damaged native reference');
  await assert.rejects(packageNativeRuntimes(compatible,output), /release file mismatch/);
});

test('a shared PC-98 directory identifies the gameplay binary independently of rollback helpers', async t => {
  const {writeRuntimeGeneration} = await import('./runtime-generations.mjs');
  const {multiplayerProgram} = await import('../../common/families/pc98/runtime-program.mjs');
  const root = await mkdtemp(join(tmpdir(), 'pc98-web-room-'));
  t.after(() => rm(root, {recursive:true, force:true}));
  const {packages, receipt} = await installedFixtures(root, ['linux-x64']);
  await receipt(packages[0], 'th02mp');
  const site = join(root, 'site'), source = join(root, 'web'), entry = 'th02.html';
  const path = 'native/soew-full.wasm', helper = 'rollback-core.wasm';
  await mkdir(join(source, 'native'), {recursive:true});
  const files = {};
  for (const [name, text] of Object.entries({
    [entry]:'<html></html>', [path]:'game binary', [helper]:'helper binary', 'other.html':'<html></html>',
  })) {
    await writeFile(join(source, name), text);
    files[name] = {bytes:Buffer.byteLength(text), sha256:createHash('sha256').update(text).digest('hex')};
  }
  const manifest = {game:'th02', protocol:'eagler-touhou/1', files, multiplayer:multiplayerProgram('th02', files)};
  const pack = async (body, page = entry) => {
    await writeFile(join(source, 'manifest.json'), JSON.stringify(body));
    const {generation} = await writeRuntimeGeneration({site, root:'runtime/th02/multiplayer/',
      entry:page, source, names:[...Object.keys(files), 'manifest.json']});
    const [prepared] = await packageNativeRuntimes({product:'th02mp', sources:{fixture:{revision:'contract-only'}},
      packages, compatibility:{kind:'web', site, generation}}, join(root, 'output'));
    assert.equal(prepared.runtimeGeneration, generation);
    return prepared;
  };
  const prepared = await pack(manifest);
  assert.equal(prepared.buildWords[0], Number.parseInt(files[path].sha256.slice(0, 8), 16));
  const wrong = /Web (?:Runtime|reference)/;
  await assert.rejects(pack(manifest, 'other.html'), wrong);
  for (const multiplayer of [
    undefined, {...manifest.multiplayer, product:'th03mp'}, {...manifest.multiplayer, entry:'other.html'},
    {...manifest.multiplayer, execution:{path:helper, ...files[helper]}},
    {...manifest.multiplayer, execution:{path, ...files[path], bytes:1}},
    {...manifest.multiplayer, execution:{path, ...files[path], sha256:files[helper].sha256}},
  ]) await assert.rejects(pack({...manifest, multiplayer}), wrong);
  await assert.rejects(pack({...manifest, files:{...files,[helper]:files[path]}}), wrong);
});
