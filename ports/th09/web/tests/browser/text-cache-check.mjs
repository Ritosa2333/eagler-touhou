// Compare actual replay frames against a pre-change build. Manual stepping
// verifies world summaries and pixels; timings do not measure display pacing.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {presentationServer} from '../../scripts/presentation-server.mjs';
import {launchBrowser} from '../../../../../tools/browser/launch.mjs';

const reference=process.env.TH09_REFERENCE_BUILD,candidate=process.env.PC_BUILD,replay=process.env.TH09_REPLAY_FILE;
assert.ok(reference&&candidate&&replay,'Set TH09_REFERENCE_BUILD, PC_BUILD and TH09_REPLAY_FILE');
const output=resolve(process.env.TH09_TEST_OUTPUT||'ports/th09/web/artifacts/multiplayer-tests');
mkdirSync(output,{recursive:true});
const bytes=readFileSync(replay),sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const browser=await launchBrowser(),runs=[];
try{
 for(const build of [reference,candidate]){
  const host=await presentationServer(0,{artifactDirectory:resolve(build)});let page;
  try{
   page=await browser.newPage();
   await page.goto(host.url);await page.evaluate(()=>openProbe(1,15,2,3,true));
   const result=await page.evaluate(async bytes=>{
    const c=core;c.HEAPU8.set(bytes,c._th09_import_buffer(bytes.length));
    if(!c._th09_probe_replay(bytes.length,9))throw Error(probeError());
    c._th09_probe_performance_enable(1);c._th09_probe_performance_reset();
    const trace=new Int32Array(5400*48),images=[],sample=document.createElement('canvas');
    sample.width=640;sample.height=480;const paint=sample.getContext('2d');
    paint.globalCompositeOperation='copy';
    const digest=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');
    for(let frame=0;frame<5400;++frame){
     if(!c._th09_game_tick(1))throw Error(probeError());
     const at=c._th09_probe_world()/4;trace.set(c.HEAP32.subarray(at,at+48),frame*48);
     if(frame%30===29){
      paint.drawImage(document.querySelector('canvas'),0,0);
      // Wall-clock FPS is a deliberate HUD addition, separate from game pixels.
      paint.clearRect(278,464,110,16);
      const image=sample.toDataURL();
      images.push({frame,sha256:await digest(new TextEncoder().encode(image))});
     }
    }
    const schemaAt=c._th09_probe_performance_schema(),schema=JSON.parse(new TextDecoder().decode(c.HEAPU8.subarray(schemaAt,c.HEAPU8.indexOf(0,schemaAt))));
    const perf=new Float64Array(c.HEAPU8.buffer,c._th09_probe_performance(),6+schema.phases.length*3);
    const at=6+schema.phases.indexOf('textRender')*3;
    return {worldTrace:await digest(trace),images,textRender:{calls:perf[at],milliseconds:perf[at+1]},status:sessionStatus(),errors:testErrors};
   },Array.from(bytes));
   runs.push({wasm:sha(readFileSync(resolve(build,'th09-presentation.wasm'))),...result});
  }finally{try{await page?.close();}finally{host.netplay.close();await new Promise(r=>host.server.close(r));}}
 }
 assert.deepEqual(runs[1].errors,[]);assert.deepEqual(runs[0].errors,[]);
 assert.equal(runs[1].worldTrace,runs[0].worldTrace,'Replay world summaries differ');
 assert.deepEqual(runs[1].status,runs[0].status,'Replay end state differs');
 for(let i=0;i<runs[0].images.length;++i)assert.equal(runs[1].images[i]?.sha256,runs[0].images[i].sha256,
  'Replay framebuffer differs at frame '+runs[0].images[i].frame);
 assert.ok(new Set(runs[0].images.map(image=>image.sha256)).size>20,'Framebuffer samples did not exercise changing game pictures');
 assert.ok(runs[1].textRender.calls>0,'Replay did not exercise text rendering');
 assert.equal(runs[1].textRender.calls,runs[0].textRender.calls,'Text events differ');
 const report={passed:true,replaySha256:sha(bytes),frames:5400,framebuffers:runs[0].images.length,
  scope:'Actual supplied replay; every-frame world summaries and 30-frame framebuffer samples; dynamic FPS rectangle excluded; not a full-state hash or display timing acceptance',
  excludedHudRectangle:{x:278,y:464,width:110,height:16},runs};
 writeFileSync(resolve(output,'text-cache-check.json'),JSON.stringify(report,null,2));
 console.log(JSON.stringify({passed:true,frames:report.frames,framebuffers:report.framebuffers,textRender:runs.map(r=>r.textRender)}));
}finally{await browser.close();}
