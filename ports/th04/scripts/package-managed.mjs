import {coopFiles,practicePointer} from '../../../common/browser/pc98-native/pack-pc98-native.mjs';
import {mkdir,readFile,writeFile,copyFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {managedMeshFiles} from '../../../common/browser/pack-managed-mesh.mjs';
import {REQUIRED,encodeContent} from '../../../common/formats/th04-content.mjs';

const root=resolve(import.meta.dirname,'..');
const arg=name=>process.argv.find(v=>v.startsWith('--'+name+'='))?.slice(name.length+3);
const out=resolve(arg('runtime-output')||resolve(root,'build-eagler'));
const runtime=resolve(root,process.env.TH04_OUTPUT??'artifacts/runtime');
const sha=b=>createHash('sha256').update(b).digest('hex');
const files={};
await mkdir(out,{recursive:true});
async function put(name,path){
    const bytes=await readFile(path);
    await copyFile(path,resolve(out,name));
    files[name]={bytes:bytes.length,sha256:sha(bytes)};
}
for(const name of ['th04.mjs','th04.wasm','th04-opna.wasm','NOTICE.txt'])await put(name,resolve(runtime,name));
for(const name of ['managed-shell.mjs','clock.mjs','managed-room.mjs','managed-replay.mjs','data.mjs','font-cells.mjs','runtime-fonts.mjs','audio.mjs','opna-worklet.mjs','storage.mjs'])
    await put(name,resolve(root,'web',name));
await put('th04-content.mjs',resolve(root,'../../common/formats/th04-content.mjs'));
await put('th04.html',resolve(root,'web/managed.html'));
for(const name of ['rollback-client.mjs','rollback-core.wasm'])
    await put(name,resolve(root,'../../common/pc98',name));
for(const name of ['local-replay.mjs','directory-keyboard.mjs','keyboard-input-bridge.mjs','keyboard-owners.mjs','direct-input-bridge.mjs',
    'pc98-spectator-publisher.mjs','pc98-spectator-channel.mjs','pc98-local-spectator.mjs','pc98-match-index.mjs',
    'managed-transport.mjs','input-transport.mjs',...managedMeshFiles])await put(name,resolve(root,'../../common/browser',name));
for(const name of [practicePointer,...coopFiles])
    await put(name,resolve(root,'../../common/browser/pc98-native',name));
const manifest=Buffer.from(JSON.stringify({game:'th04',protocol:'eagler-touhou/1',features:{thprac:false,languages:false,focusHitbox:false},files},null,2));
await writeFile(resolve(out,'manifest.json'),manifest);
files['manifest.json']={bytes:manifest.length,sha256:sha(manifest)};
await writeFile(resolve(out,'runtime-files.json'),JSON.stringify({schema:'eagler-touhou/runtime-directory/1',files},null,2));
if(!arg('runtime-output') && (arg('assets') || existsSync(resolve(root,'resources')))){
    const source=arg('assets') ? resolve(arg('assets')) : resolve(root,'resources');
    const entries=await Promise.all(REQUIRED.map(async name=>[name,await readFile(resolve(source,name))]));
    await mkdir(resolve(root,'content'),{recursive:true});
    await writeFile(resolve(root,'content/th04.data'),await encodeContent(entries));
}
