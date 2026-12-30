// Exercise an actual CMake installation without executing a foreign target.
// All changes are confined to private copies of the prepared package.
import assert from 'node:assert/strict';
import {appendFile,copyFile,cp,mkdtemp,readFile,readdir,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {DEFAULT_MULTIPLAYER_PRODUCT_ID,isGameId,multiplayerProductIdForGame} from '../../common/contracts/product-catalog.mjs';
import {packageNativeRuntimes,prepareNativeRuntime} from '../../launcher/lib/native-runtime-release.mjs';

const [product,installation,manifest,...extra]=process.argv.slice(2);
assert(isGameId(product) && installation && manifest && !extra.length,
    'Usage: node tests/runtime/native-solo-install.mjs GAME_ID INSTALL install_manifest_NativeRuntime.txt');
const root=resolve(installation), installManifest=resolve(manifest);
const receipt=join(root,'native-build.json');
const build=JSON.parse(await readFile(receipt,'utf8'));
const {target,entry}=build;
assert.equal(build.product,product);
assert.match(target,/^(windows|linux)-/);
const windows=target.startsWith('windows-');
assert.equal(entry,'bin/'+product+(windows?'.exe':''));
assert(!('runtimeReader' in build || 'protocol' in build),'Solo host declared a room reader or protocol');

const work=await mkdtemp(join(tmpdir(),product+'-solo-'));
try {
    const output=join(work,'packages'), candidate=join(work,'candidate');
    const prepare=variant=>packageNativeRuntimes({product,sources:{native:build},packages:[variant]},output);
    const [installed]=await prepare({root,target,entry,installManifest});
    const verify=()=>prepareNativeRuntime(installed.root,{product,target});
    assert.deepEqual(await verify(),installed);
    const otherProduct=multiplayerProductIdForGame(product) ?? DEFAULT_MULTIPLAYER_PRODUCT_ID;
    await assert.rejects(prepareNativeRuntime(installed.root,{product:otherProduct,target}),/product or generation mismatch/);

    // Use only the published payload as a candidate. A modified executable
    // must fail against its CMake receipt before a new generation appears.
    const metadata=JSON.parse(await readFile(join(installed.root,'native-runtime.json'),'utf8'));
    const files=metadata.variants[0].files.map(file=>file.path);
    assert(!('compatibility' in metadata));
    await cp(installed.root,candidate,{recursive:true});
    await copyFile(receipt,join(candidate,'native-build.json'));
    await appendFile(join(candidate,entry),Buffer.of(0));
    await assert.rejects(prepare({root:candidate,target,entry,files}),/build receipt does not match/);
    assert.deepEqual(await readdir(output),[installed.generation]);

    // Linux hosts use system SDL. Check a bundled font, engine or license.
    const payload=windows?'bin/SDL3.dll':
        files.find(path=>path==='bin/fonts/blend.bin') ??
        files.find(path=>path!==entry && path.startsWith('bin/')) ??
        files.find(path=>path.startsWith('licenses/'));
    assert(files.includes(payload));
    const damaged=join(work,'damaged');
    await cp(installed.root,damaged,{recursive:true});
    const bytes=await readFile(join(damaged,payload));
    assert(bytes.length);
    bytes[0]^=1;
    await writeFile(join(damaged,payload),bytes);
    await assert.rejects(prepareNativeRuntime(damaged,{product,target}),error=>error.message.includes(payload));
    assert.deepEqual(await verify(),installed);
    assert.deepEqual(await prepare({root,target,entry,installManifest}),[installed]);
    console.log(product,target,'retained',installed.generation,'after rejecting changes to',entry,'and',payload);
} finally {
    await rm(work,{recursive:true,force:true});
}
