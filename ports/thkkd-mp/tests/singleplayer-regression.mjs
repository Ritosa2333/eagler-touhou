import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {spawn} from 'node:child_process';
import {productionBrowser} from '../../thkkd/tests/production-driver.mjs';
import {nativeReplay} from '../../thkkd/web/replay.mjs';
const args=Object.fromEntries(process.argv.slice(2).map(v=>{const at=v.indexOf('=');return [v.slice(2,at),v.slice(at+1)];}));
const output=resolve(args.output||'ports/thkkd-mp/build/spectator-validation/T01'),url=args.url||'http://127.0.0.1:19027/',profile=resolve(args.profile||'ports/thkkd/build/r9-category-validation/profile-prepared');mkdirSync(output,{recursive:true});
const expected=JSON.parse(readFileSync('ports/thkkd/runtime/manifest.json','utf8')),runtimeHash=createHash('sha256').update(readFileSync('ports/thkkd/runtime/thkkd.wasm')).digest('hex');
const samples=[['corpus-02',110374,'406072dd472da4d00db2b8d279ce09e5eb312c651873d9a8fc2fc67a4244df7b'],['corpus-13',74806,'e165e1118d272f8b219829ff1d40d2a127c0f211e52f177ee1874ab1ac0ef212'],['corpus-14',73458,'f54ed8e517bb9f73842bfbc7984678094a49a348aebb221baf2563505a0b43c5'],['corpus-15',72884,'eee206c719c6d9160c23653f14da57e8544682dd2941e4f59c98b6a00947dc43'],['corpus-16',110282,'d82f94aabc9bcbc82406a7144e8c0ff3b01f184c158620698312b9c5d9bf8bcf'],['corpus-17',84397,'7e5bb1a7cb330b205c24f005b755a9550fbebd57365c90518ca97ffb7b82e30f']];
for(const [id,count,sha]of samples){const bytes=readFileSync(`ports/thkkd/build/replay-completion-inputs/${id}.rpy`);assert.equal(createHash('sha256').update(bytes).digest('hex'),sha);assert.equal(nativeReplay(bytes).count,count);}
const preflight={category:'T01',expected,wasmSha256:runtimeHash,samples:samples.map(([id,count,sha256])=>({id,count,sha256}))},driver=await productionBrowser({url,report:preflight,profile});
try{
  await driver.page.setBypassServiceWorker(true);await driver.page.goto(url);await driver.page.evaluate(async()=>{for(const registration of await navigator.serviceWorker.getRegistrations())await registration.unregister();for(const name of await caches.keys())await caches.delete(name);});
  await driver.library();await driver.start({expectedBuildId:expected.buildId});assert.equal(preflight.runtime.manifest.buildId,expected.buildId);assert.ok(preflight.loads.some(row=>row.sha256===runtimeHash));
}finally{await driver.browser.close();writeFileSync(resolve(output,'identity-preflight.json'),JSON.stringify(preflight,null,2)+'\n');}
console.log(JSON.stringify({category:'T01',preflight:'passed',buildId:expected.buildId,wasmSha256:runtimeHash}));
const presentation=args['unlimited-presentation']==='1'?['--unlimited-presentation=1']:[],deadline=args['case-timeout']?[`--case-timeout=${args['case-timeout']}`]:[];
const child=spawn(process.execPath,['ports/thkkd/tests/replay-completion-browser.mjs',`--url=${url}`,'--replays=ports/thkkd/build/replay-completion-inputs',`--cases=${samples.map(s=>s[0]).join(',')}`,`--output=${output}`,...presentation,...deadline],{windowsHide:true,stdio:'inherit',env:{...process.env,THKKD_TEST_PROFILE:profile}});
const code=await new Promise((resolve,reject)=>{child.once('error',reject);child.once('exit',resolve);});assert.equal(code,0);
const result=JSON.parse(readFileSync(resolve(output,'result.json'),'utf8'));assert.equal(result.runtime.manifest.buildId,expected.buildId);assert.ok(result.loads.some(row=>row.sha256===runtimeHash));assert.equal(result.result,'passed');
for(const [id,count,sha]of samples){const row=result.cases.find(row=>row.id===id);assert.ok(row);assert.equal(row.inputSha256,sha);assert.equal(row.count,count);assert.equal(row.steps,count-1);assert.ok(row.continuous&&row.ended&&row.stoppedAtEnd);}
writeFileSync(resolve(output,'identity-verified.json'),JSON.stringify({result:'passed',buildId:expected.buildId,wasmSha256:runtimeHash,inputs:526201,steps:526195},null,2)+'\n');
