import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdirSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {presentationServer} from '../../scripts/presentation-server.mjs';
const require=createRequire(new URL('../../../../../launcher/package.json',import.meta.url));
const output=resolve(process.env.TH09_TEST_OUTPUT);mkdirSync(output,{recursive:true});
const browser=await require('puppeteer-core').launch({headless:true,executablePath:process.env.CHROMIUM_PATH,protocolTimeout:180000,args:['--enable-gpu','--use-gl=angle','--use-angle=d3d11','--autoplay-policy=no-user-gesture-required']});
const runs=[];
try{for(const build of [process.env.TH09_REFERENCE_BUILD,process.env.PC_BUILD]){
 const host=await presentationServer(0,{artifactDirectory:resolve(build)}),page=await browser.newPage();
 try{await page.goto(host.url);await page.evaluate(()=>openProbe(13,13,2,3));
 const run=await page.evaluate(async()=>{
  const c=core;if(!c._th09_probe_c2_stage(13)||!c._th09_probe_c2_stress(0))throw Error(probeError());
  for(let i=0;i<180;++i)if(!c._th09_game_tick(1))throw Error(probeError());
  if(!c._th09_probe_c2_stress(1))throw Error('Stress setup');
  const pool=c.eaglerSfxOutput;if(!pool)throw Error('WebSfx pool missing');
  const voices=Array.from(pool.voices.values()),events=[],counts={stop:0,start:0,gains:0,connect:0,disconnect:0};
  for(const name of ['stop','start','gains']){const original=pool[name];pool[name]=function(...args){++counts[name];if(name==='start'){const v=args[0];events.push([voices.indexOf(v),v.volume,v.pan,v.offset,v.speed,v.loop]);}return original.apply(this,args);};}
  for(const voice of voices)for(const name of ['connect','disconnect']){const original=voice.merge[name];voice.merge[name]=function(...args){++counts[name];return original.apply(this,args);};}
  for(let i=0;i<1200;++i){if(!c._th09_game_tick(1))throw Error(probeError());if(i%120===119)await new Promise(requestAnimationFrame);}
  const worldHash=c._th09_probe_state_hash(),ptr=c._th09_probe_hash_parts();return {counts,events,worldHash,parts:new TextDecoder().decode(c.HEAPU8.subarray(ptr,c.HEAPU8.indexOf(0,ptr))),world:Array.from(c.HEAP32.subarray(c._th09_probe_world()/4,c._th09_probe_world()/4+48)),status:sessionStatus(),errors:testErrors};
 });runs.push(run);
 }finally{await page.close();host.netplay.close();await new Promise(r=>host.server.close(r));}
}
writeFileSync(output+'/audio-restart-check.json',JSON.stringify({runs}));
assert.deepEqual(runs[1].events,runs[0].events,'Audible effect sequence changed');
// Platform snapshots also contain the wall-time FPS HUD; compare the full
// named game-world snapshot instead of that presentation-dependent checksum.
assert.equal(runs[1].parts,runs[0].parts,'Game-world snapshot changed');
assert.deepEqual(runs[1].world,runs[0].world,'World summary changed');
assert.deepEqual(runs[0].errors,[]);assert.deepEqual(runs[1].errors,[]);
assert.ok(runs[1].counts.stop<runs[0].counts.stop);assert.ok(runs[1].counts.connect<runs[0].counts.connect);
console.log(JSON.stringify({passed:true,events:runs[0].events.length,worldSnapshotEqual:true,counts:runs.map(r=>r.counts)}));
}finally{await browser.close();}
