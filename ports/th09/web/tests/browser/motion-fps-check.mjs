// Actual replay playback: FPS HUD, high-refresh GPU backpressure and unchanged
// world summaries. The busy case deliberately withholds GPU fence readiness.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {presentationServer} from '../../scripts/presentation-server.mjs';
import {launchBrowser} from '../../../../../tools/browser/launch.mjs';

const build=process.env.PC_BUILD,replay=process.env.TH09_REPLAY_FILE;
assert.ok(build&&replay,'Set PC_BUILD and TH09_REPLAY_FILE');
const output=resolve(process.env.TH09_TEST_OUTPUT||'ports/th09/web/artifacts/multiplayer-tests');
mkdirSync(output,{recursive:true});
const bytes=readFileSync(replay),host=await presentationServer(0,{artifactDirectory:resolve(build)});
const browser=await launchBrowser(),runs=[];
try{
 for(const mode of ['off','smooth','busy','redraw']){
  const page=await browser.newPage();
  try{
   await page.goto(host.url);await page.evaluate(()=>openProbe(1,15,2,3,true));
   const result=await page.evaluate(async({bytes,mode})=>{
    const c=core;c.HEAPU8.set(bytes,c._th09_import_buffer(bytes.length));
    if(!c._th09_probe_replay(bytes.length,9))throw Error(probeError());
    c._th09_motion_smoothing(+(mode==='smooth'||mode==='busy'));
    for(let i=0;i<3300;++i)if(!c._th09_game_tick(0))throw Error(probeError());
    const canvas=document.querySelector('canvas'),gl=canvas.getContext('webgl2');
    const originalWait=gl.clientWaitSync;let polls=0,finished=false,image=null;
    if(mode==='busy')gl.clientWaitSync=function(){++polls;return gl.TIMEOUT_EXPIRED;};
    const start=sessionStatus()[1],end=3470,samples=[],refresh=[],steps={};
    const nativeRaf=requestAnimationFrame.bind(window);let previousRaf=null,previousFrame=start;
    window.requestAnimationFrame=callback=>nativeRaf(time=>{
     if(previousRaf!==null)refresh.push(time-previousRaf);
     previousRaf=time;callback(time);
    });
    const began=performance.now();
    c.onGameFrame=ok=>{
     if(!ok)throw Error(probeError());
     if(mode==='redraw'){c._th09_game_draw();c._th09_game_draw();}
     const frame=sessionStatus()[1],at=c._th09_probe_frame_rate();
     const count=frame-previousFrame;steps[count]=(steps[count]||0)+1;previousFrame=frame;
     const label=new TextDecoder().decode(c.HEAPU8.subarray(at,c.HEAPU8.indexOf(0,at)));
     if(performance.now()-began>1000&&label)samples.push(Number.parseFloat(label));
     if(frame>=end-4){finished=true;c._th09_loop_stop();}
    };
    try{
     c._th09_loop_start();
     while(!finished){
      if(performance.now()-began>15000)throw Error('FPS playback timeout');
      await new Promise(r=>setTimeout(r,50));
     }
     while(sessionStatus()[1]<end)if(!c._th09_game_tick(0))throw Error(probeError());
     c._th09_game_draw();
     image=canvas.toDataURL();
     const at=c._th09_probe_world()/4,world=Array.from(c.HEAP32.subarray(at,at+48));
     const sample=document.createElement('canvas');sample.width=640;sample.height=480;
     const paint=sample.getContext('2d');paint.globalCompositeOperation='copy';paint.drawImage(canvas,0,0);
     paint.clearRect(278,464,110,16);
     const canonicalPixels=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',
      new TextEncoder().encode(sample.toDataURL()))),v=>v.toString(16).padStart(2,'0')).join('');
     samples.sort((a,b)=>a-b);
     refresh.sort((a,b)=>a-b);
     return {mode,start,end:sessionStatus()[1],world,canonicalPixels,image,polls,extra:c._th09_probe_extra_presentations(),
      refreshMs:refresh[Math.floor(refresh.length/2)],steps,
      fps:{samples:samples.length,median:samples[Math.floor(samples.length/2)],max:samples.at(-1)},
      elapsed:performance.now()-began,glError:gl.getError(),errors:testErrors};
    }finally{c._th09_loop_stop();gl.clientWaitSync=originalWait;}
   },{bytes:Array.from(bytes),mode});
   writeFileSync(resolve(output,'motion-fps-'+mode+'.json'),JSON.stringify({...result,image:undefined},null,2));
   assert.ok(result.fps.samples>50,'FPS label did not update');
   assert.ok(result.fps.median>50&&result.fps.median<70,'Unexpected game FPS '+JSON.stringify({mode,fps:result.fps,elapsed:result.elapsed}));
   assert.ok(result.fps.max<80,'Midpoint presents inflated FPS');
   assert.equal(result.glError,0);assert.deepEqual(result.errors,[]);
   if(mode==='smooth'&&result.refreshMs<14)assert.ok(result.extra>0,'High-refresh midpoint path not exercised');
   else if(mode==='smooth')assert.equal(result.extra,0,'A 60Hz display must not add high-refresh midpoint frames');
   else assert.equal(result.extra,0,'Off/busy GPU must not submit midpoint frames');
   if(mode==='busy'&&result.refreshMs<14)assert.ok(result.polls>0,'GPU completion gate not exercised');
   assert.ok(result.image,'Scene screenshot missing');
   writeFileSync(resolve(output,'motion-fps-'+mode+'.png'),Buffer.from(result.image.split(',')[1],'base64'));
   delete result.image;runs.push(result);
  }finally{await page.close();}
 }
 for(const run of runs.slice(1)){
  assert.deepEqual(run.world,runs[0].world,'GPU pacing changed replay world summary');
 }
 // Motion capture already uses subpixel ship geometry; the ordinary path
 // rounds it. Fractional positions need same-style image comparisons.
 for(const [reference,variant] of [['off','redraw'],['smooth','busy']])
  assert.equal(runs.find(r=>r.mode===variant).canonicalPixels,runs.find(r=>r.mode===reference).canonicalPixels,
   'GPU pacing changed same-style base-frame pixels outside FPS');
 const page=await browser.newPage();let logicalOnly;
 try{
  await page.goto(host.url);await page.evaluate(()=>openProbe(1,15,2,3,true));
  logicalOnly=await page.evaluate(async bytes=>{
   const c=core;c.HEAPU8.set(bytes,c._th09_import_buffer(bytes.length));
   if(!c._th09_probe_replay(bytes.length,9))throw Error(probeError());
   for(let i=0;i<3300;++i)if(!c._th09_replay_view_step(0))throw Error(probeError());
   const before=c.HEAPU32[c._th09_game_metrics()/4+9],start=sessionStatus()[1];
   let last=null,credit=0;const began=performance.now(),samples=[];
   while(performance.now()-began<2500){
    const now=await new Promise(requestAnimationFrame);
    credit+=last===null?0:(now-last)*.06;last=now;
    while(credit>=1){if(!c._th09_replay_view_step(0))throw Error(probeError());--credit;}
    if(performance.now()-began>1000){const at=c._th09_probe_frame_rate();samples.push(parseFloat(new TextDecoder().decode(c.HEAPU8.subarray(at,c.HEAPU8.indexOf(0,at)))));}
   }
   samples.sort((a,b)=>a-b);
   return {frames:sessionStatus()[1]-start,presentations:c.HEAPU32[c._th09_game_metrics()/4+9]-before,
    median:samples[Math.floor(samples.length/2)],errors:testErrors};
  },Array.from(bytes));
  assert.equal(logicalOnly.presentations,0,'Logic-only case submitted a picture');
  assert.ok(logicalOnly.frames>120,'Logic-only case did not advance');
  assert.ok(logicalOnly.median>50&&logicalOnly.median<70,'Logical FPS depends on drawing');
  assert.deepEqual(logicalOnly.errors,[]);
 }finally{await page.close();}
 const replayMotion=[];
 for(const variant of ['smooth','busy']){
  const seekPage=await browser.newPage();
  try{
   await seekPage.goto(host.url);await seekPage.evaluate(()=>openProbe(1,15,2,3,true));
   const result=await seekPage.evaluate(async({bytes,variant})=>{
    const {createReplayPlayer}=await import('/app/replay-player.mjs');
    const c=core,gl=document.querySelector('canvas').getContext('webgl2'),wait=ms=>new Promise(r=>setTimeout(r,ms));
    c._th09_motion_smoothing(1);
    const originalWait=gl.clientWaitSync;let polls=0;
    if(variant==='busy')gl.clientWaitSync=()=>{++polls;return gl.TIMEOUT_EXPIRED;};
    const samples=[],refresh=[];let done=false,error='',previous=null;
    const player=createReplayPlayer({core:c,onError:e=>{error=String(e);done=true;},onFrame:()=>{
     const state=player.state();if(state.seeking)return;
     const now=performance.now();if(previous!==null)refresh.push(now-previous);previous=now;
     const at=c._th09_probe_frame_rate(),label=new TextDecoder().decode(c.HEAPU8.subarray(at,c.HEAPU8.indexOf(0,at)));
     if(label)samples.push(parseFloat(label));
     if(!done&&state.frame>=3450){done=true;player.control('pause');}
    }});
    const began=performance.now();
    try{
     player.play('fps-seek.rpy',new Uint8Array(bytes));player.control('seek',3300);
     while(!done){if(performance.now()-began>15000)throw Error('Seek FPS timeout');await wait(25);}
     player.control('pause');
     const paused={frame:player.state().frame,extra:c._th09_probe_extra_presentations()};
     await wait(150);
     const afterPause={frame:player.state().frame,extra:c._th09_probe_extra_presentations()};
     // Align both variants at the same native frame and inspect a base picture.
     while(player.state().frame<3470)if(!c._th09_replay_view_step(1))throw Error(probeError());
     const at=c._th09_probe_world()/4,world=Array.from(c.HEAP32.subarray(at,at+48));
     const image=document.createElement('canvas');image.width=640;image.height=480;
     const paint=image.getContext('2d');paint.drawImage(document.querySelector('canvas'),0,0);paint.clearRect(278,464,110,16);
     const canonicalPixels=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(image.toDataURL()))),v=>v.toString(16).padStart(2,'0')).join('');
     samples.sort((a,b)=>a-b);refresh.sort((a,b)=>a-b);
     return {variant,max:samples.at(-1),median:samples[Math.floor(samples.length/2)],samples:samples.length,
      refreshMs:refresh[Math.floor(refresh.length/2)],extra:paused.extra,polls,paused,afterPause,world,canonicalPixels,error,errors:testErrors};
    }finally{player.close();gl.clientWaitSync=originalWait;}
   },{bytes:Array.from(bytes),variant});
   writeFileSync(resolve(output,'replay-motion-'+variant+'.json'),JSON.stringify(result,null,2));
   assert.equal(result.error,'');assert.deepEqual(result.errors,[]);assert.deepEqual(result.paused,result.afterPause,'Paused replay changed frame or extra presentation');
   assert.ok(result.samples>30,'No real-time FPS sample after seeking');
   assert.ok(result.max<90,'Seek throughput leaked into gameplay FPS');
   assert.ok(result.median>50&&result.median<70,'Incorrect real-time FPS after seeking');
   if(result.refreshMs<14){
    if(variant==='smooth')assert.ok(result.extra>0,'Production replay did not present high-refresh midpoint frames');
    else {assert.equal(result.extra,0);assert.ok(result.polls>0,'Production replay skipped GPU completion gate');}
   }
   replayMotion.push(result);
  }finally{await seekPage.close();}
 }
 assert.deepEqual(replayMotion[0].world,replayMotion[1].world,'Replay extra presentation changed world summary');
 assert.equal(replayMotion[0].canonicalPixels,replayMotion[1].canonicalPixels,'Replay GPU pacing changed base-frame pixels');
 const report={passed:true,gpuGateExercised:runs.find(run=>run.mode==='busy').polls>0,
  replaySha256:createHash('sha256').update(bytes).digest('hex'),
  scope:'Supplied replay near logical frame 3300; real browser loop and production replay seeking; busy fence is a controlled condition, not a performance measurement',runs,logicalOnly,replayMotion};
 writeFileSync(resolve(output,'motion-fps-check.json'),JSON.stringify(report,null,2));
 console.log(JSON.stringify({passed:true,runs:runs.map(({world,...r})=>r)}));
}finally{await browser.close();host.netplay.close();await new Promise(r=>host.server.close(r));}
