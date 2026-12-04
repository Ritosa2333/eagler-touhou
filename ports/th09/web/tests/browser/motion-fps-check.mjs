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
 for(const mode of ['off','smooth','busy']){
  const page=await browser.newPage();
  try{
   await page.goto(host.url);await page.evaluate(()=>openProbe(1,15,2,3,true));
   const result=await page.evaluate(async({bytes,mode})=>{
    const c=core;c.HEAPU8.set(bytes,c._th09_import_buffer(bytes.length));
    if(!c._th09_probe_replay(bytes.length,9))throw Error(probeError());
    c._th09_motion_smoothing(+(mode!=='off'));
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
  assert.equal(run.canonicalPixels,runs[0].canonicalPixels,'GPU pacing changed base-frame pixels outside FPS');
 }
 const report={passed:true,gpuGateExercised:runs.find(run=>run.mode==='busy').polls>0,
  replaySha256:createHash('sha256').update(bytes).digest('hex'),
  scope:'Supplied Marisa/Eiki replay near 00:57; real browser loop; busy fence is a controlled condition, not a performance measurement',runs};
 writeFileSync(resolve(output,'motion-fps-check.json'),JSON.stringify(report,null,2));
 console.log(JSON.stringify({passed:true,runs:runs.map(({world,...r})=>r)}));
}finally{await browser.close();host.netplay.close();await new Promise(r=>host.server.close(r));}
