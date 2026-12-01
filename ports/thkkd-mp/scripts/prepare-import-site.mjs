import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {createPublicationHostSeed} from '../../../launcher/lib/publication-host-seed.mjs';
const root=new URL('../',import.meta.url), output=new URL('build/site-inputs/',root);
const data=JSON.parse(await readFile(new URL('data-reference.json',root),'utf8'));
const runtime=JSON.parse(await readFile(new URL('runtime/manifest.json',root),'utf8'));
const normal=JSON.parse(await readFile(new URL('../thkkd/runtime/manifest.json',root),'utf8'));
const relay=new URL(process.argv.find(value=>value.startsWith('--relay='))?.slice(8)||'ws://127.0.0.1:8175/');
if(!['ws:','wss:'].includes(relay.protocol)||relay.username||relay.password||relay.hash)throw Error('Relay 地址无效');
const manifest=createPublicationHostSeed('web-validation-thkkd-original',['thkkd']);
manifest.schema='eagler-touhou/site-manifest/1';
manifest.shared={resourceMode:'import',netplayRelay:relay.href};
Object.assign(manifest.games.thkkd,{multiplayerRuntime:`runtime/thkkd/multiplayer/thkkd.html?hosted=1&v=${runtime.buildId}`,
  runtime:`runtime/thkkd/thkkd.html?hosted=1&v=${normal.buildId}`,
  gameData:data,features:{thprac:false,focusHitbox:false},music:{midi:{files:[],supported:false}},
  offlineCompatibility:{schema:'eagler-touhou/offline-game-pack/1',runtimeCompatibility:{protocol:manifest.protocol,dataLayout:data.layout,versionSource:'offline-pack'},requiredShared:[],languages:{source:'offline-pack',baseline:['ja']}}});
await mkdir(output,{recursive:true});
await writeFile(new URL('import-site.json',output),JSON.stringify(manifest,null,2)+'\n');
await writeFile(new URL('server-features.json',output),JSON.stringify({schema:'eagler-touhou/server-features/1',resourceMode:'import',netplayRelay:relay.href,games:{thkkd:{thprac:false}}},null,2)+'\n');
console.log(JSON.stringify({manifest:fileURLToPath(new URL('import-site.json',output)),resources:'user-import'}));
