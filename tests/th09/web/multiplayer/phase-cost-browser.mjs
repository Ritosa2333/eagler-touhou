// Frozen desktop comparison: base simulation, then 8-tick correction bursts.
// No network waits, CPU throttling, or hash/readback work inside timed regions.
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {presentationServer} from '../scripts/presentation-server.mjs';
import {launchBrowser} from '../../../../tools/browser/launch.mjs';
const root=fileURLToPath(new URL('../../../../ports/th09/web/',import.meta.url));
const artifactDirectory=resolve(process.env.PC_BUILD||resolve(root,'artifacts/sdl3'));
const label=process.env.RUN_LABEL||'pc-phase';
const out=resolve(process.env.TH09_TEST_OUTPUT||resolve(root,'artifacts/multiplayer-tests'));mkdirSync(out,{recursive:true});
const stress=process.env.C2_STRESS==='1',warmup=Number(process.env.C2_WARMUP_FRAMES||14400);
const multiCheckpoint=process.env.C2_MULTI_CHECKPOINT==='1';
assert.ok(!multiCheckpoint||stress,'Multi-checkpoint lane requires the dense fixture');
const characters=(process.env.CHARACTERS||(stress?'13,13':'0,1')).split(',').map(Number);
const stage=Number(process.env.C2_STAGE||13);
assert.ok(characters.length===2&&characters.every(n=>Number.isInteger(n)&&n>=0&&n<16));
assert.ok(Number.isInteger(warmup)&&warmup>=0&&warmup<=18000);
const {server,netplay,url}=await presentationServer(0,{artifactDirectory});
const hardware=process.env.NATIVE_GPU==='1';
const browser=await launchBrowser({args:[...(hardware?['--enable-gpu','--use-gl=angle','--use-angle=d3d11']:['--enable-unsafe-swiftshader']),'--autoplay-policy=no-user-gesture-required']});
const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.stack));
try{
 await page.goto(url);await page.evaluate(characters=>openProbe(...characters,2,3),characters);
 const cpuProfile=process.env.CPU_PROFILE==='1'?await page.context().newCDPSession(page):null;
 if(cpuProfile){await cpuProfile.send('Profiler.enable');await cpuProfile.send('Profiler.setSamplingInterval',{interval:100});await cpuProfile.send('Profiler.start');}
 const result=await page.evaluate(async({stress,warmup,stage,multiCheckpoint})=>{
  const c=core,canvas=document.querySelector('canvas'),gl=canvas.getContext('webgl2')||canvas.getContext('webgl');
  const ext=gl.getExtension('WEBGL_debug_renderer_info'),renderer=ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER);
  const phases={base:[],forward:[],resim:[]};let phase=null;
  const step=(f,render)=>{const left=(sessionStatus()[0]===1&&f%8<4?1:0)|(f<180?256:0),right=(sessionStatus()[0]===1?1:0)|((Math.floor(f/80)%2)?64:128);if(!c._th09_probe_rollback_step(left,right,+render))throw Error(probeError());if(phase){const at=c._th09_probe_tick_cost();phases[phase].push(Array.from(new Float64Array(c.HEAPU8.buffer,at,2)));}};
  const timed=fn=>{const start=performance.now();fn();return performance.now()-start;};
  const samples={baseEightTicks:[],capture:[],restore:[],forwardEightTicks:[],resimEightTicks:[],correction:[]},audits=[];
  const memoryBeforeWarm=c.HEAPU8.length;
  if(stress&&!c._th09_probe_c2_stage(stage))throw Error('Stress stage');
  for(let f=0;f<180;++f)step(f,f%8===7);
  if(stress){
   if(!c._th09_probe_c2_stress(1))throw Error('Stress preset');
   for(let f=0;f<warmup;++f){step(f,f%8===7);if(f%120===119)await new Promise(requestAnimationFrame);}
   // Freeze the fixture's external driver before checkpoint/restore. Each
   // correction starts from the same dense world, including its real timers.
   if(!c._th09_probe_c2_stress(0))throw Error('Stress preset stop');
  }
  const canonicalState=()=>{const hash=c._th09_probe_state_hash();if(!stress)return hash;const p=c._th09_probe_hash_parts();return new TextDecoder().decode(c.HEAPU8.subarray(p,c.HEAPU8.indexOf(0,p)));};
  const image=()=>{if(!stress)return canvas.toDataURL();const sample=document.createElement('canvas');sample.width=640;sample.height=480;const paint=sample.getContext('2d');paint.drawImage(canvas,0,0);paint.clearRect(278,464,110,16);return sample.toDataURL();};
  // Base control: no checkpoint, network session or historical replay.
  phase='base';
  for(let f=180;f<(stress?212:500);f+=8)samples.baseEightTicks.push(timed(()=>{for(let n=0;n<8;++n)step(f+n,n===7);}));
  const origin=stress?canonicalState():null;
  const memoryAfterWarm=c.HEAPU8.length;let bytes=0,memoryAfterCold=0;
  for(let f=500;f<2100;f+=8){
   let captures=0;
   const eight=()=>{for(let n=0;n<8;++n){
    if(multiCheckpoint)captures+=timed(()=>assertCheckpoint(c._th09_probe_checkpoint_slot(n,0)));
    step(f+n,n===7);
    if(multiCheckpoint)captures+=timed(()=>{const b=c._th09_probe_seal_slot(n);assertCheckpoint(b);bytes=Math.max(bytes,b);});
   }};
   if(!multiCheckpoint)captures=timed(()=>{const b=c._th09_probe_checkpoint(0);assertCheckpoint(b);bytes=Math.max(bytes,b);});
   phase='forward';const forward=timed(eight),capture=captures;
   if(f===500)memoryAfterCold=c.HEAPU8.length;
   const expected=canonicalState(),pixels=image();
   const restoreAll=()=>{if(multiCheckpoint){if(c._th09_probe_restore_slots){if(!c._th09_probe_restore_slots(8))throw Error('restore chain');}else for(let n=7;n>=0;--n)if(!c._th09_probe_restore_slot(n))throw Error('restore slot '+n);}else if(!c._th09_probe_restore())throw Error('restore failed');};
   const restore=timed(restoreAll);
   // Restore consumes the journal. Rearm it before the second execution so
   // the dense fixture can return to its original world after the audit.
   if(stress&&!multiCheckpoint&&!c._th09_probe_checkpoint(0))throw Error('Dense scene rearm');
   phase='resim';const resim=timed(eight);
   if(canonicalState()!==expected)throw Error('state divergence at '+f);
   if(image()!==pixels)throw Error('framebuffer divergence at '+f);
   const at=c._th09_probe_world()/4;audits.push(Array.from(c.HEAP32.subarray(at,at+48)));
   samples.capture.push(capture);samples.restore.push(restore);samples.forwardEightTicks.push(forward);samples.resimEightTicks.push(resim);samples.correction.push((multiCheckpoint?0:capture)+restore+resim);
   if(stress){restoreAll();if(canonicalState()!==origin)throw Error('Original dense world changed at '+f);}
  }
  function assertCheckpoint(b){if(!b)throw Error('checkpoint failed');}
  const summarize=a=>{const s=a.slice().sort((a,b)=>a-b);return {count:s.length,total:a.reduce((a,b)=>a+b,0),p50:s[Math.floor(s.length*.5)],p95:s[Math.floor(s.length*.95)],p99:s[Math.floor(s.length*.99)],max:s.at(-1)};};
  return {phases:Object.fromEntries(Object.entries(phases).map(([k,v])=>[k,{ticks:v.length,updateMs:v.reduce((n,x)=>n+x[0],0),drawMs:v.reduce((n,x)=>n+x[1],0)}])),renderer,frames:sessionStatus()[1],bytes,restoreChain:multiCheckpoint&&!!c._th09_probe_restore_slots,memory:{beforeWarm:memoryBeforeWarm,afterWarm:memoryAfterWarm,afterCold:memoryAfterCold,afterCorrections:c.HEAPU8.length},parts:stress?canonicalState():null,framebuffer:image(),summary:Object.fromEntries(Object.entries(samples).map(([k,v])=>[k,summarize(v)])),samples,audits};
 },{stress,warmup,stage,multiCheckpoint});
 if(cpuProfile){const {profile}=await cpuProfile.send('Profiler.stop');writeFileSync(resolve(out,label+'.cpuprofile'),JSON.stringify(profile));await cpuProfile.detach();}
 const picture=Buffer.from(result.framebuffer.split(',')[1],'base64');writeFileSync(resolve(out,label+'.png'),picture);result.framebuffer=createHash('sha256').update(picture).digest('hex');
 assert.equal(errors.length,0,errors.join('\n'));
 if(hardware)assert.doesNotMatch(result.renderer,/swiftshader|llvmpipe|microsoft basic render/i,'hardware lane fell back to software');
 const wasm=createHash('sha256').update(readFileSync(resolve(artifactDirectory,'th09-presentation.wasm'))).digest('hex');
 const report={passed:true,wasm,browser:browser.version(),hardwareRequested:hardware,cpuProfile:!!cpuProfile,fixture:{stress,warmup,characters,stage,multiCheckpoint},scope:'Full semantic Draw, 200 8-tick corrections; CPU cost excludes oracle/readback. Multi-checkpoint lane saves/seals every tick and restores eight records in reverse order. Its correction cost includes restore and replay with fresh checkpoints. Dense fixture compares full named game-world snapshots and masks the wall-time FPS HUD in pixels. Not live network latency.',result,errors};
 writeFileSync(resolve(out,label+'-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({wasm,browser:report.browser,renderer:result.renderer,summary:result.summary,phases:result.phases}));
}catch(e){writeFileSync(resolve(out,label+'-failure.json'),JSON.stringify({error:e.stack,errors},null,2));throw e;}
finally{await browser.close();netplay.close();await new Promise(r=>server.close(r));}
