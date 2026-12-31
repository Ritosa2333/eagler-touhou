import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import http from 'node:http';
import { start, safePath } from './router.mjs';
assert.equal(safePath('/language-updates/th075/en.zip'),false);
const root = await mkdtemp(join(tmpdir(), 'eagler-router-'));
for (let i=6;i<14;i++) {
 const name=`th${String(i).padStart(2,'0')}`;
 await writeFile(join(root,`${name}.package.json`),JSON.stringify({files:{'game-data':{source:`games/${name}/${name}.data`,sha256:'a'.repeat(64),bytes:1}}}));
}
await writeFile(join(root,'deployment.json'),JSON.stringify({files:[]}));
const original=globalThis.fetch;
let calls=0,active=0,peak=0;
globalThis.fetch=async(url,options)=>{
 calls++;active++;peak=Math.max(peak,active);
 try {
  await new Promise(r=>setTimeout(r,15));
  if(url.endsWith('runtime-font-inventory.json'))return Response.json({files:[]});
  const match=/\/(th\d+)\.package\.json$/.exec(url);
  if(match)return Response.json({files:{'game-data':{source:`games/${match[1]}/${match[1]}.data`,sha256:'a'.repeat(64),bytes:1}}});
  assert.equal(options.headers.Range,'bytes=0-0');
  return new Response('x',{status:206,headers:{'content-range':'bytes 0-0/1','access-control-allow-origin':'*'}});
 } finally {active--;}
};
let service;
try {
 const pool={root,nodes:[{id:'node',origin:'https://resources.example',weight:1}]};
 service=await start({port:0,sites:{'site.example':pool,'test.site.example':pool,'beta.site.example':pool}});
 const status=await new Promise((resolve,reject)=>http.get(`http://127.0.0.1:${service.server.address().port}/_status`,r=>{let text='';r.on('data',b=>text+=b);r.on('end',()=>resolve(JSON.parse(text)));}).on('error',reject));
 assert.equal(calls,17,'three sites share metadata and wildcard-CORS range probes');
 assert.ok(peak<=4,'all node probes respect the concurrency bound');
 for(const site of Object.values(status)){assert.equal(site.nodes[0].eligibleFiles,8);assert.deepEqual(site.nodes[0].errors,[]);}
 console.log('shared inventory and bounded probes verified');
} finally {globalThis.fetch=original;service?.close();}

const inventoryFile=join(root,'verified-inventory.json');
const inventory={};
for(let i=6;i<14;i++){const name=`th${String(i).padStart(2,'0')}`;inventory[`/games/${name}/${name}.data`]={sha256:(i===13?'b':'a').repeat(64),bytes:1};}
await writeFile(inventoryFile,JSON.stringify(inventory));
globalThis.fetch=()=>{throw new Error('verified publication must not depend on network probes');};
try {
 service=await start({port:0,sites:{'site.example':{root,nodes:[{id:'published',origin:'https://resources.example',weight:1,inventoryFile}]}}});
 const status=await new Promise((resolve,reject)=>http.get(`http://127.0.0.1:${service.server.address().port}/_status`,r=>{let text='';r.on('data',b=>text+=b);r.on('end',()=>resolve(JSON.parse(text)));}).on('error',reject));
 assert.equal(status['site.example'].nodes[0].eligibleFiles,7,'published inventory retains exact content identity gating');
 console.log('verified deployment inventory and mismatch exclusion verified');
} finally {globalThis.fetch=original;service?.close();}

await writeFile(join(root,'th075.package.json'),JSON.stringify({files:{language:{source:'/language/th075/en.zip',sha256:'c'.repeat(64),bytes:4}}}));
const otherInventory=join(root,'other-inventory.json');
const manifestLanguage='/games/th14/language/lang_en-versioned.zip';
const pack={url:manifestLanguage.slice(1),sha256:'d'.repeat(64),bytes:9};
const versionedData='/games/th02/pr201/abcd.data';
const versionedFile={source:versionedData.slice(1),sha256:'e'.repeat(64),bytes:120};
await writeFile(join(root,'th02-pr201.package.json'),JSON.stringify({files:{data:versionedFile}}));
const discoveredData='/games/th01/pr201/new.data';
const discoveredFile={source:discoveredData.slice(1),sha256:'f'.repeat(64),bytes:121};
await writeFile(join(root,'th01-pr201.package.json'),JSON.stringify({files:{data:discoveredFile}}));
const alphabeticFiles = Object.fromEntries(['thsss','hsob'].map(game => [game,
 {source:`games/${game}/${game}.dat`,sha256:'7'.repeat(64),bytes:99}]));
await writeFile(join(root,'thsss-live.package.json'),JSON.stringify({files:{data:alphabeticFiles.thsss}}));
await writeFile(join(root,'hsob.package.json'),JSON.stringify({files:{data:alphabeticFiles.hsob}}));
await writeFile(join(root,'site-manifest.json'),JSON.stringify({games:{th14:{languages:[{pack}]},
  thsss:{package:{descriptor:'thsss-live.package.json'}},
  th01:{package:{descriptor:'th01-pr201.package.json'}},
  th02:{package:{descriptor:'th02-pr201.package.json'}}}}));
const matching={...inventory,...Object.fromEntries(Object.values(alphabeticFiles).map(file=>['/'+file.source,file])),
 [manifestLanguage]:pack,[versionedData]:versionedFile,[discoveredData]:discoveredFile,'/language/th075/en.zip':{sha256:'c'.repeat(64),bytes:4}};
await writeFile(otherInventory,JSON.stringify(matching));
const th08='/games/th08/th08.data',th09='/games/th09/th09.data';
const extraPrimary=join(root,'extra-primary.json'),extraBackup=join(root,'extra-backup.json');
await writeFile(inventoryFile,JSON.stringify({...matching,[th09]:{...matching[th09],bytes:2}}));
await writeFile(extraPrimary,JSON.stringify({[th08]:matching[th08]}));
await writeFile(extraBackup,JSON.stringify({[th08]:matching[th08],[th09]:matching[th09]}));
const siteFont='assets/fonts/ume-gothic-46b4748d44e90388.ttc';
await writeFile(join(root,'th06.package.json'),JSON.stringify({files:{
 'game-data':{source:'games/th06/th06.data',sha256:'a'.repeat(64),bytes:1},
 font:{source:siteFont,target:'/msgothic.ttc',sha256:'f'.repeat(64),bytes:4},
}}));
try {
 service=await start({port:0,sites:{'play.example':{root,packageGames:['th02'],nodes:[
  {id:'a',origin:'https://a.example',weight:1,inventoryFile},
  {id:'b',origin:'https://b.example',weight:1,emergency:true,inventoryFile:otherInventory},
  {id:'c',origin:'https://c.example',weight:1,inventoryFile:extraPrimary},
  {id:'d',origin:'https://d.example',weight:1,emergency:true,inventoryFile:extraBackup},
 ]}}});
 const request=path=>new Promise((resolve,reject)=>http.get({hostname:'127.0.0.1',port:service.server.address().port,path,
  headers:{'X-Resource-Site':'play.example','X-Resource-Client':'client'}},response=>{
   let body='';response.on('data',chunk=>body+=chunk);response.on('end',()=>resolve({status:response.statusCode,headers:response.headers,body}));
  }).on('error',reject));
 const regular=await request('/games/th06/th06.data?v=abc');assert.equal(regular.status,307);
 const health=JSON.parse((await request('/_status')).body);
 assert.equal(health['play.example'].error,null,'a site-local font must not abort the package and language refresh');
 const discovered=await request('/_eagler/resource-routes?path='+encodeURIComponent(discoveredData));
 assert.equal(discovered.status,200,'active versioned packages are discovered without a per-game configuration entry');
 assert.equal(JSON.parse(discovered.body).sources.length,2);
 for(const file of Object.values(alphabeticFiles)) {
  const response=await request('/_eagler/resource-routes?path='+encodeURIComponent('/'+file.source));
  assert.equal(response.status,200,'alphabetic game IDs work in both active and legacy package discovery');
  assert.equal(JSON.parse(response.body).sources.length,2);
 }
 assert.equal((await request('/_eagler/resource-routes?path='+encodeURIComponent('/'+siteFont))).status,404,
  'the static site owns its font instead of the download router');
 const routes=await request('/_eagler/resource-routes?path='+encodeURIComponent('/games/th06/th06.data?v=abc'));assert.equal(routes.status,200);
 const value=JSON.parse(routes.body);assert.equal(value.sources[0],regular.headers.location);
 assert.equal(value.primaryCount,1);
 assert.equal(value.bytes,1);assert.equal(value.sha256,'a'.repeat(64));assert.equal(value.sources.length,2);
 assert(value.sources.every(url=>url.endsWith('/games/th06/th06.data?v=abc')));
 const now=Date.now, rankingTime=now();
 try {
  Date.now=()=>rankingTime;
  for(const [path,primary,backup] of [
   [th08,['a','c'],['b','d']],
   [th09,[],['b','d']],
   ['/games/th13/th13.data',[],[]],
  ]) {
   const target=path+'?v=abc';
   const discovery=await request('/_eagler/resource-routes?path='+encodeURIComponent(target));
   const redirect=await request(target);
   const {sources,primaryCount}=JSON.parse(discovery.body);
   const address=id=>'https://'+id+'.example'+target;
   assert.equal(primaryCount,primary.length,path);
   assert.deepEqual(sources.slice(0,primaryCount).sort(),primary.map(address),path);
   assert.deepEqual(sources.slice(primaryCount).sort(),backup.map(address),path);
   const available=primary.length+backup.length>0;
   assert.equal(discovery.status,available?200:503,path);
   assert.equal(redirect.status,available?307:503,path);
   assert.equal(redirect.headers.location,sources[0],path);
  }
 } finally {Date.now=now;}
 const language=await request('/_eagler/resource-routes?path='+encodeURIComponent('/language/th075/en.zip'));assert.equal(language.status,200);
 assert.equal(JSON.parse(language.body).sources.length,2);
 const versionedLanguage=await request('/_eagler/resource-routes?path='+encodeURIComponent(manifestLanguage));
 assert.equal(versionedLanguage.status,200);
 assert.deepEqual(JSON.parse(versionedLanguage.body).sources,[
  'https://a.example'+manifestLanguage,'https://b.example'+manifestLanguage,
 ]);
 assert.equal((await request(manifestLanguage)).headers.location,'https://a.example'+manifestLanguage);
 const versioned=await request('/_eagler/resource-routes?path='+encodeURIComponent(versionedData+'?v=1'));
 assert.equal(versioned.status,200);
 assert.equal(JSON.parse(versioned.body).sha256,versionedFile.sha256);
 assert.deepEqual(JSON.parse(versioned.body).sources,[
  'https://a.example'+versionedData+'?v=1','https://b.example'+versionedData+'?v=1',
 ]);
 assert.equal((await request('/_eagler/resource-routes?path='+encodeURIComponent('/games/missing/file.data'))).status,404);
 assert.equal((await request('/_eagler/resource-routes?path='+encodeURIComponent('/games/%2e%2e/private'))).status,404);
 console.log('per-file primary and emergency tiers, 307/503 consistency, version and language paths verified');
 service.close();
 const languageIndex='/games/th128/languages/9d39f22da6c2e84e/language.package.json';
 const languagePart='/games/th128/languages/9d39f22da6c2e84e/objects/00/'+ '0'.repeat(64)+'.bin';
 const originalPart='/games/th128/original/version/objects/11/'+ '1'.repeat(64)+'.bin';
 const support={bytes:4,sha256:'2'.repeat(64),original:false};
 const originalPartFile={bytes:5,sha256:'3'.repeat(64),original:true};
 const catalogFile=join(root,'resource-catalog.json');
 const catalog={schema:'eagler-touhou/resource-publication/1',releaseId:'release-1',files:{
  [languageIndex]:support,[languagePart]:support,[originalPart]:originalPartFile,
 }};
 await writeFile(join(root,'release-manifest.json'),JSON.stringify({releaseId:'release-1'}));
 await writeFile(catalogFile,JSON.stringify(catalog));
 await writeFile(inventoryFile,JSON.stringify({...matching,...catalog.files}));
 await writeFile(otherInventory,JSON.stringify({...matching,[languageIndex]:support,[languagePart]:support}));
 service=await start({port:0,sites:{'play.example':{root,catalogFile,nodes:[
  {id:'a',origin:'https://a.example',weight:1,inventoryFile},
  {id:'b',origin:'https://b.example',weight:1,emergency:true,inventoryFile:otherInventory},
 ]}}});
 for(const path of [languageIndex,languagePart]) {
  const response=await request('/_eagler/resource-routes?path='+encodeURIComponent(path));
  assert.equal(response.status,200);
  assert.deepEqual(JSON.parse(response.body).sources,['https://a.example'+path,'https://b.example'+path],
   'chunked language metadata and bytes use the same verified fallback pool');
 }
 const originalRoutes=JSON.parse((await request('/_eagler/resource-routes?path='+encodeURIComponent(originalPart))).body);
 assert.equal(originalRoutes.primaryCount,1);
 assert.deepEqual(originalRoutes.sources,['https://a.example'+originalPart],
  'support-only mirrors cannot serve original game parts');
 catalog.releaseId='stale-release';await writeFile(catalogFile,JSON.stringify(catalog));await service.refresh();
 const stale=JSON.parse((await request('/_status')).body);
 assert.match(stale['play.example'].error,/does not match the active release/);
 console.log('authoritative chunk catalog, fallback eligibility and release mismatch verified');
} finally {service?.close();await rm(root,{recursive:true,force:true});}
