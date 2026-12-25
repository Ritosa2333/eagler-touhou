import {test} from 'vitest';
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { runtimeFileNames, validateRuntimeReleaseManifest, verifyRuntimeRelease } from "../lib/runtime-release.mjs";
import { PRODUCT_GAMES } from "../lib/contracts/product-catalog.mjs";
import { writeSyntheticRuntimeRelease } from "../tests/support/runtime-release-fixture.mjs";
import {assertRuntimeProtocolSources} from '../lib/runtime-protocol-shell.mjs';

test('published th13 generations accept the previous adapter while new packages require the current one', () => {
  const legacy = Object.fromEntries(PRODUCT_GAMES.th13.runtimeAssets.map(name =>
    [name === 'context-attributes.mjs' ? 'low-latency-canvas.mjs' : name, {}]));
  for (const variant of ['normal', 'multiplayer']) {
    assert.throws(() => runtimeFileNames('th13', legacy, variant), /incomplete directory Runtime/);
    assert.ok(runtimeFileNames('th13', legacy, variant, {published: true}).includes('low-latency-canvas.mjs'));
    const incomplete = {...legacy}; delete incomplete['th13-sdl.wasm'];
    assert.throws(() => runtimeFileNames('th13', incomplete, variant, {published: true}), /incomplete directory Runtime/);
    assert.throws(() => runtimeFileNames('th13', {...legacy, 'th13.dat': {}}, variant, {published: true}), /forbidden directory Runtime file/);
  }
});

test('th155 only accepts the declared compressed layout and root font', () => {
  const files = Object.fromEntries(PRODUCT_GAMES.th155.runtimeAssets.map(name => [name, {}]));
  assert.deepEqual(runtimeFileNames('th155', files), Object.keys(files));
  for (const name of ['data.gz', 'extra.ttc', 'sub/layout.gz', 'sub/msgothic.ttc']) {
    assert.throws(() => runtimeFileNames('th155', {...files, [name]: {}}), /forbidden directory Runtime file/);
  }
});

test('every product rejects generated font pixel banks in Runtime publication',()=>{
  for(const [game,product]of Object.entries(PRODUCT_GAMES)){
    if(product.runtimeFileLayout!=='directory')continue;
    const files=Object.fromEntries(product.runtimeAssets.map(name=>[name,{}]));
    for(const name of ['fonts/original-glyphs.bin','fonts/font0.bin','fonts/font7.bin.gz']){
      assert.throws(()=>runtimeFileNames(game,{...files,[name]:{}}),/glyph banks are forbidden/);
    }
  }
});

test('directory epoch helper stays inside the declared protocol sources', () => {
  const shell = `const navigation=runtimeEpochContract(game,query.get('runtimeEpoch'));
parent.postMessage({protocol,game,...navigation.fields,event:'ready'},location.origin);
window.parent.__eaglerPrepareManagedRuntimeDataV1({game,epoch});`;
  const helper = `function runtimeEpochContract(game,epoch) {
return {fields:{epoch},accepts(message){return message.epoch===epoch}};}`;
  assert.doesNotThrow(() => assertRuntimeProtocolSources([shell, helper], 'th14', 'normal'));
  assert.throws(() => assertRuntimeProtocolSources([shell], 'th14', 'normal'), /navigation epoch protocol contract is missing/);
  assert.throws(() => assertRuntimeProtocolSources([helper], 'th14', 'normal'), /navigation epoch protocol contract is missing/);
});

test('th12 platform tables are publishable while unrelated binary files stay forbidden', () => {
  const files = Object.fromEntries(PRODUCT_GAMES.th12.runtimeAssets.map(name => [name, {}]));
  assert.ok(runtimeFileNames('th12', {...files, 'native-tables.bin': {}}).includes('native-tables.bin'));
  assert.throws(() => runtimeFileNames('th12', {...files, 'other.bin': {}}), /forbidden directory Runtime file/);
  assert.throws(() => runtimeFileNames('th12', {...files, 'th12.dat': {}}), /forbidden directory Runtime file/);
  const th17 = Object.fromEntries(PRODUCT_GAMES.th17.runtimeAssets.map(name => [name, {}]));
  assert.throws(() => runtimeFileNames('th17', {...th17, 'native-tables.bin': {}}), /forbidden directory Runtime file/);
});

test("runtime release", async () => {
/** L2 artifact contract. Builds a synthetic all-products Runtime Release and
 * proves exact-file-set, hash, path and original-resource leak rejection.
 * Does not prove any Runtime executes in a browser. */







const root = await mkdtemp(join(tmpdir(), "eagler-runtime-release-"));
const manifest = await writeSyntheticRuntimeRelease(root);
await verifyRuntimeRelease(root);
assert.deepEqual(manifest.games.th09.multiplayerRuntime, manifest.games.th09.runtime);
const wrongAlias = structuredClone(manifest);
wrongAlias.games.th09.multiplayerRuntime = structuredClone(wrongAlias.games.th09.runtime);
wrongAlias.games.th09.multiplayerRuntime.files["th09.wasm"].bytes++;
assert.throws(() => validateRuntimeReleaseManifest(wrongAlias), /invalid shared Runtime identity/);
const legacyRoot = await mkdtemp(join(tmpdir(), "eagler-runtime-release-legacy-"));
try {
  const legacy = await writeSyntheticRuntimeRelease(legacyRoot, {legacyTh09: true});
  assert.notEqual(legacy.games.th09.multiplayerRuntime.root, legacy.games.th09.runtime.root);
  await verifyRuntimeRelease(legacyRoot);
} finally {
  await rm(legacyRoot, {recursive: true, force: true});
}

const wasmName = Object.keys(manifest.games.th08.runtime.files).find(name => name.endsWith('.wasm'));
assert.ok(wasmName);
const normalWasm = resolve(root, manifest.games.th08.runtime.root, wasmName);
const multiplayerWasm = resolve(root, manifest.games.th08.multiplayerRuntime.root, wasmName);
const normalBytes = await readFile(normalWasm), multiplayerBytes = await readFile(multiplayerWasm);
try {
  await rm(normalWasm);
  await assert.rejects(() => verifyRuntimeRelease(root), error => error.code === 'ENOENT' && resolve(error.path) === normalWasm);
} finally {await writeFile(normalWasm, normalBytes);}
try {
  await writeFile(normalWasm, multiplayerBytes);
  await writeFile(multiplayerWasm, normalBytes);
  await assert.rejects(() => verifyRuntimeRelease(root), /generation file mismatch/);
} finally {
  await writeFile(normalWasm, normalBytes);
  await writeFile(multiplayerWasm, multiplayerBytes);
}
await verifyRuntimeRelease(root);

const staleShellPath = resolve(root, manifest.games.th08.runtime.root, "shell.mjs");
const staleShell = await readFile(staleShellPath, "utf8");
await writeFile(staleShellPath, staleShell.replaceAll("runtimeEpoch", "legacyRuntimeToken"));
await assert.rejects(() => verifyRuntimeRelease(root), /navigation epoch protocol contract is missing|generation file mismatch/);
await writeFile(staleShellPath, staleShell);

await writeFile(resolve(root, "runtime", "th06", "th06.data"), "private game data");
await assert.rejects(() => verifyRuntimeRelease(root), /unexpected=.*th06\.data/);
await rm(resolve(root, "runtime", "th06", "th06.data"));

await writeFile(resolve(root, "runtime", "th06", "hitbox.png"), "derived original artwork");
await assert.rejects(() => verifyRuntimeRelease(root), /unexpected=.*hitbox\.png/);
await rm(resolve(root, "runtime", "th06", "hitbox.png"));

const badPath = structuredClone(manifest);
badPath.games.th06.runtime.root = "C:\\private\\runtime";
assert.throws(() => validateRuntimeReleaseManifest(badPath), /invalid Runtime root/);

const badLayout = structuredClone(manifest);
badLayout.games.th07.dataLayout = `sha256-${"f".repeat(64)}`;
await writeFile(resolve(root, "runtime-release.json"), `${JSON.stringify(badLayout, null, 2)}\n`);
await assert.rejects(() => verifyRuntimeRelease(root), /DATA layout does not match declared content/);

console.log("Runtime Release closed-set contract: PASS");
});
