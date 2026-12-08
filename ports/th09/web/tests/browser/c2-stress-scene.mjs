import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdirSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
// Development-only fixture driven by the production frame loop. Exclude the
// requested screenshot window when reporting gameplay frame intervals.
assert.ok(process.env.PC_BUILD&&process.env.TH09_TEST_OUTPUT&&process.env.CHROMIUM_PATH,
 'Set PC_BUILD, TH09_TEST_OUTPUT and CHROMIUM_PATH');
const q=resolve(process.env.TH09_TEST_OUTPUT);mkdirSync(q,{recursive:true});
const {presentationServer}=await import('../../scripts/presentation-server.mjs');
const require=createRequire(new URL('../../../../../launcher/package.json',import.meta.url));
const host=await presentationServer(0,{artifactDirectory:resolve(process.env.PC_BUILD)});
const seconds=Number(process.env.C2_DURATION_SECONDS||30),profile=process.env.C2_PROFILE==='1';
assert.ok(Number.isFinite(seconds)&&seconds>=5&&seconds<=600);
const left=Number(process.env.C2_LEFT||13),right=Number(process.env.C2_RIGHT||13);
const stage=Number(process.env.C2_STAGE||left);
const shotSeconds=Number(process.env.C2_SCREENSHOT_SECONDS||seconds);
const gpuTiming=process.env.C2_GPU_TIMING==='1';
const tracing=process.env.C2_TRACE==='1';
const headless=process.env.C2_HEADLESS!=='0';
const smooth=process.env.C2_SMOOTHING!=='0';
assert.ok(Number.isInteger(left)&&left>=0&&left<16&&Number.isInteger(right)&&right>=0&&right<16);
let browser,progressTimer,traceError=null;
try{
 browser=await require('puppeteer-core').launch({headless,executablePath:process.env.CHROMIUM_PATH,protocolTimeout:(seconds+90)*1000,args:['--enable-gpu','--use-gl=angle','--use-angle=d3d11','--autoplay-policy=no-user-gesture-required']});
 const page=await browser.newPage();await page.setViewport({width:1280,height:960,deviceScaleFactor:1});
 await page.goto(host.url);await page.evaluate(({left,right})=>openProbe(left,right,2,3),{left,right});
 const background=await page.evaluate(stage=>{const value=core._th09_probe_c2_stage(stage);if(!value)throw Error(probeError());return value-1;},stage);
 await page.addStyleTag({content:'body{margin:0}canvas{width:1280px;height:960px;display:block}p,pre{display:none}'});
 if(tracing)await page.tracing.start({path:q+'/trace.json',categories:['devtools.timeline','v8','disabled-by-default-v8.gc','gpu','gpu.angle','blink.user_timing']});
 const playback=page.evaluate(async({seconds,profile,smooth,gpuTiming})=>{
  const c=core;if(!c._th09_probe_c2_stress(0))throw Error("Setup rejected");for(let i=0;i<180;++i)if(!c._th09_probe_rollback_step(0,0,0))throw Error(probeError());
  if(!c._th09_probe_c2_stress(1))throw Error('Stress setup rejected');
  c._th09_probe_performance_enable(+profile);c._th09_probe_performance_reset();
  const schemaPtr=c._th09_probe_performance_schema(),schema=JSON.parse(new TextDecoder().decode(c.HEAPU8.subarray(schemaPtr,c.HEAPU8.indexOf(0,schemaPtr))));
  const fields=6+schema.phases.length*3+schema.counters.length+schema.gauges.length;
  const previousPerf=new Float64Array(fields),slowCalls=[];
  c._th09_motion_smoothing(+smooth);let done=false,lastOk=1,stoppedAt=0;
  const gl=document.querySelector('canvas').getContext('webgl2'),timer=gpuTiming?gl.getExtension('EXT_disjoint_timer_query_webgl2'):null;
  const gpuSamples=[],gpuPending=[];let gpuCurrent=null,gpuArmed=!!timer,gpuCallbacks=0,gpuDisjoint=0;
  const originalDraws=new Map();
  if(timer)for(const name of ['drawArrays','drawElements','drawArraysInstanced','drawElementsInstanced']){
   const original=gl[name];originalDraws.set(name,original);gl[name]=function(...args){
    if(gpuArmed&&!gpuCurrent){gpuCurrent=gl.createQuery();gl.beginQuery(timer.TIME_ELAPSED_EXT,gpuCurrent);gpuArmed=false;}
    return original.apply(this,args);
   };
  }
  const pollGpu=()=>{if(!timer)return;const disjoint=gl.getParameter(timer.GPU_DISJOINT_EXT);
   if(disjoint)++gpuDisjoint;
   while(gpuPending.length&&gl.getQueryParameter(gpuPending[0].query,gl.QUERY_RESULT_AVAILABLE)){
    const entry=gpuPending.shift();if(!disjoint)gpuSamples.push({frame:entry.frame,at:entry.at,ms:gl.getQueryParameter(entry.query,gl.QUERY_RESULT)/1e6});gl.deleteQuery(entry.query);
   }
  };
  const rows=[],longTasks=[],density=[],timerRows=[],visibility=[{at:performance.now(),state:document.visibilityState}];document.addEventListener('visibilitychange',()=>visibility.push({at:performance.now(),state:document.visibilityState}));
  const animationFrames=[];const animationObserver=PerformanceObserver.supportedEntryTypes.includes('long-animation-frame')?new PerformanceObserver(list=>{for(const entry of list.getEntries())animationFrames.push(entry.toJSON());}):null;animationObserver?.observe({type:'long-animation-frame',buffered:false});let lastFrame=-1;
  const observer=profile?new PerformanceObserver(list=>{for(const entry of list.getEntries())longTasks.push({at:entry.startTime,duration:entry.duration});}):null;
  observer?.observe({type:'longtask',buffered:false});
  const info=()=>Array.from(new Float32Array(c.HEAPU8.buffer,c._th09_probe_c2_stress_info(),20));
  c.onGameFrame=(ok,cost)=>{lastOk=ok;const now=performance.now();
   if(gpuCurrent){gl.endQuery(timer.TIME_ELAPSED_EXT);gpuPending.push({query:gpuCurrent,frame:info()[0],at:now});gpuCurrent=null;}
   if(gpuCallbacks%8===0)pollGpu();gpuArmed=!!timer&&(++gpuCallbacks%4===0)&&gpuPending.length<128;
   if(profile){const frame=info()[0],at=c._th09_game_metrics()/4;
    const current=new Float64Array(c.HEAPU8.buffer,c._th09_probe_performance(),fields);
    if(cost>4)slowCalls.push({frame,at:now,cost,delta:Array.from(current,(value,index)=>value-previousPerf[index])});previousPerf.set(current);
    rows.push({at:now,frame,cost,presentations:c.HEAPU32[at+9],extra:c._th09_probe_extra_presentations()});
    if(frame!==lastFrame&&frame%60===0){const at=c._th09_probe_load()/4;density.push({frame,values:Array.from(c.HEAPU32.subarray(at,at+8))});}lastFrame=frame;
   }
   if(profile&&Math.floor((now-started)/1000)!==window.c2Progress?.second)window.c2Progress={second:Math.floor((now-started)/1000),frames:info()[0],cost};
   if(!ok||now-started>=seconds*1000){c._th09_loop_stop();stoppedAt=performance.now();done=true;}
   if(profile)rows[rows.length-1].observerCost=performance.now()-now;};
  const started=performance.mark('c2-start').startTime;window.c2CaptureWindows=[];window.c2StressStarted=started;c._th09_loop_start();
  while(!done){if(performance.now()-started>(seconds+1)*1000){c._th09_loop_stop();stoppedAt=performance.now();done=true;}timerRows.push(performance.now());await new Promise(r=>setTimeout(r,50));}
  observer?.disconnect();animationObserver?.disconnect();
  if(timer){const end=performance.now()+1000;while(gpuPending.length&&performance.now()<end){await new Promise(r=>setTimeout(r,20));pollGpu();}}
  for(const [name,original] of originalDraws)gl[name]=original;
  for(const pending of gpuPending)gl.deleteQuery(pending.query);
  return {started,animationFrames,timerRows,visibility,gpuSamples,gpuDisjoint,gpuTimingAvailable:!!timer,glError:gl.getError(),schema,slowCalls,performance:Array.from(previousPerf),captureWindows:window.c2CaptureWindows,rows,longTasks,density,elapsedMs:(stoppedAt||performance.now())-started,info:info(),status:probeStatus(),error:probeError(),lastOk,errors:testErrors};
 },{seconds,profile,smooth,gpuTiming});
 progressTimer=setInterval(async()=>{try{const progress=await page.evaluate(()=>window.c2Progress??null);if(progress)console.log(JSON.stringify({progress}));}catch{}},60000);
 const capture=(async()=>{
  await page.waitForFunction(()=>Number.isFinite(window.c2StressStarted),{timeout:90000});
  const remaining=await page.evaluate(time=>window.c2StressStarted+time*1000-performance.now(),shotSeconds);
  if(remaining>0)await new Promise(done=>setTimeout(done,remaining));
  if(shotSeconds<seconds){
   const start=await page.evaluate(()=>performance.now());
   await (await page.$('canvas')).screenshot({path:q+'/c2-'+shotSeconds+'s.png'});
   await page.evaluate(start=>window.c2CaptureWindows.push({start,end:performance.now()}),start);
  }
 })();
 const [result]=await Promise.all([playback,capture]);
 writeFileSync(q+'/scene.json',JSON.stringify(result,null,2));
 if(tracing)try{await page.tracing.stop();}catch(error){traceError=String(error);writeFileSync(q+'/trace-error.txt',traceError);}
 clearInterval(progressTimer);progressTimer=null;
 await (await page.$('canvas')).screenshot({path:q+'/eiki-c2-'+seconds+'s.png'});const summary=values=>{values=values.slice().sort((a,b)=>a-b);return {count:values.length,mean:values.reduce((a,b)=>a+b,0)/values.length,p99:values[Math.floor(values.length*.99)],max:values.at(-1),over25:values.filter(v=>v>25).length,over33:values.filter(v=>v>33.34).length,over50:values.filter(v=>v>50).length};};
 const main=[],present=[];let previousMain=null,previousPresent=null,previousFrame=-1,previousCount=-1;
 for(const row of result.rows){if(row.frame!==previousFrame){if(previousMain!==null)main.push({...row,interval:row.at-previousMain});previousMain=row.at;previousFrame=row.frame;}
  if(row.presentations!==previousCount){if(previousPresent!==null)present.push(row.at-previousPresent);previousPresent=row.at;previousCount=row.presentations;}}
 const excluded=main.filter(row=>result.captureWindows.some(window=>row.at-row.interval<=window.end+100&&row.at>=window.start));
 const measured=main.filter(row=>!excluded.includes(row));
 const report={left,right,stage,background,smooth,tracing,traceError,headless,seconds,captureWindows:result.captureWindows,screenshotAffectedIntervals:excluded.length,info:result.info,elapsedMs:result.elapsedMs,logicHz:result.info[0]*1000/result.elapsedMs,
  gpuTimingAvailable:result.gpuTimingAvailable,gpuDisjoint:result.gpuDisjoint,glError:result.glError,gpuCost:summary(result.gpuSamples.map(v=>v.ms)),
  mainIntervals:summary(measured.map(v=>v.interval)),submissionIntervals:summary(present),callbackCost:summary(result.rows.map(v=>v.cost)),observerCost:summary(result.rows.map(v=>v.observerCost)),
  stalls:measured.filter(v=>v.interval>25),animationFrames:result.animationFrames,visibility:result.visibility,longTasks:result.longTasks,slowCalls:result.slowCalls,density:result.density,errors:result.errors};
 writeFileSync(q+'/summary.json',JSON.stringify(report,null,2));console.log(JSON.stringify({...report,stalls:report.stalls.slice(0,12),slowCalls:report.slowCalls.length,density:undefined}));
 if(process.env.C2_FLICKER_CHECK==='1'){
  const checks=await page.evaluate(async()=>{const c=core,canvas=document.querySelector('canvas'),checks=[];
   c._th09_probe_performance_enable(0);
   for(let i=0;i<120&&checks.length<12;++i){
    if(!c._th09_game_tick(1))throw Error(probeError());
    const before=canvas.toDataURL(),hash=c._th09_probe_state_hash();
    await new Promise(requestAnimationFrame);
    if(!c._th09_probe_motion_present(0))continue;
    const after=canvas.toDataURL();checks.push({tick:i,before,after,equal:before===after,worldEqual:hash===c._th09_probe_state_hash()});
   }return checks;});
  for(const [index,check] of checks.entries())for(const kind of ['before','after']){writeFileSync(q+'/flicker-'+index+'-'+kind+'.png',Buffer.from(check[kind].split(',')[1],'base64'));delete check[kind];}
  writeFileSync(q+'/flicker-check.json',JSON.stringify(checks,null,2));console.log(JSON.stringify({flickerChecks:checks.length,unequal:checks.filter(c=>!c.equal).length,worldChanged:checks.filter(c=>!c.worldEqual).length}));
 }
 assert.deepEqual(result.errors,[]);assert.equal(result.error,'');assert.equal(result.lastOk,1);
 assert.ok(result.elapsedMs>=seconds*1000);assert.ok(result.info[0]>seconds*40);assert.equal(result.info[1],22);
 assert.ok(result.info[12]>=Math.floor(seconds/2)-1&&result.info[13]>=Math.floor(seconds/2)-1,'C2 did not repeat every two seconds');
 assert.ok(result.info[6]>=200&&result.info[6]<300&&result.info[7]>=200&&result.info[7]<300,'Release was not C2');
 assert.equal(result.info[8],10);assert.equal(result.info[9],10);
}finally{clearInterval(progressTimer);await browser?.close();host.netplay.close();await new Promise(r=>host.server.close(r));}
