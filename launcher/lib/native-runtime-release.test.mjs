import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, mkdir, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {NATIVE_BUILD_SCHEMA, packageNativeRuntimes, prepareNativeRuntime} from './native-runtime-release.mjs';

// Contract-only IO fixtures. Actual PE/ELF startup, cross-language identity,
// replay and RTC acceptance use the qualified native installation packages.
async function installedFixtures(root, targets = ['windows-x64', 'linux-x64']) {
  const packages = [];
  const receipt = async item => {
    const bytes = await readFile(join(item.root, item.entry));
    await writeFile(join(item.root, 'native-build.json'), JSON.stringify({schema:NATIVE_BUILD_SCHEMA, product:'th11mp',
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

test('native release selection and immutable group preparation', async t => {
  const root = await mkdtemp(join(tmpdir(), 'eagler-native-release-'));
  t.after(() => rm(root, {recursive:true, force:true}));
  const {packages, receipt} = await installedFixtures(root);
  const recipe = {product:'th11mp', sources:{fixture:{revision:'contract-only'}}, packages};
  const output = join(root, 'output');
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
