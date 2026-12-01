import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {browserRuntime} from './support/browser-runtime.mjs';
import {installDiversityProbe} from './support/ai-diversity.mjs';
const args=Object.fromEntries(process.argv.slice(2).map(v=>{const i=v.indexOf('=');return [v.slice(2,i),v.slice(i+1)];}));assert.ok(args.runs);
const output=resolve(args.output||'ports/thkkd-mp/build/long-replay');mkdirSync(output,{recursive:true});
const host=await browserRuntime({protocolTimeout:1200000}),page=await host.newPage(),report={category:'T03/T17/T19',scope:'当前玩法自然通关输入在正式 Runtime 连续重播、同帧摘要及定位',runtime:JSON.parse(readFileSync('ports/thkkd-mp/runtime/manifest.json','utf8')),rows:[]};
try{
  await page.exposeFunction('__replayProgress',value=>console.log(JSON.stringify(value)));
  for(const directory of args.runs.split(',')){
    const run=JSON.parse(readFileSync(resolve(directory,'result.json'),'utf8'));assert.equal(run.result,'passed');const bytes=readFileSync(resolve(directory,'player-0.thkkdmpr'));console.log(JSON.stringify({directory,status:'playing',frames:run.peers[0].state.terminal.frame+1}));
    await page.evaluate(installDiversityProbe);
    const observed=await page.evaluate(async({bytes,seek})=>{
      const r=__thkkdRuntime,{MultiplayerPlayback}=await import('./multiplayer-replay.mjs'),playback=new MultiplayerPlayback(r.simulation),writes=[],write=r.platform.onConfirmedFile;
      const files=async()=>{const {files}=await r.command({command:'list'});return Promise.all(files.map(async file=>({path:file.path,bytes:(await r.command({command:'read',path:file.path})).bytes})));},before=await files();
      r.platform.onConfirmedFile=(...args)=>{writes.push(args[0]);write(...args);};let steps=0,midpointDigest;
      try{
        await playback.open(Uint8Array.from(bytes));const count=playback.record.count,midpoint=Math.floor(count/2),stages=[];let previous=-1;
        while(playback.position<count){const frame=playback.position;if(!playback.step()||playback.position!==frame+1)throw Error('多人录像未连续执行');__aiDiversity.sample(frame,playback.record.inputs[frame]);steps++;const stage=r.core._thkkd_word(0xb3e2ec);if(stage!==previous){stages.push({frame:playback.position,stage});previous=stage;}if(playback.position===midpoint)midpointDigest=await r.simulation.digest();if(steps%6000===0)await __replayProgress({phase:'continuous',frame:steps,total:count});if(steps%240===0)await new Promise(resolve=>setTimeout(resolve,0));}
        const digest=await r.simulation.digest();if(playback.step()||playback.position!==count)throw Error('录像结束后仍推进');
        if(seek){await __replayProgress({phase:'seek-midpoint',target:midpoint});await playback.seek(midpoint);if(await r.simulation.digest()!==midpointDigest)throw Error('长录像向后定位状态不同');await __replayProgress({phase:'seek-end',target:count});await playback.seek(count);if(await r.simulation.digest()!==digest)throw Error('长录像定位尾帧不同');}
        if(writes.length)throw Error('只读重播提交了原生存档');const after=await files();if(JSON.stringify(before)!==JSON.stringify(after))throw Error('只读重播改写用户文件');
        return {count,steps,digest,stages,diversity:__aiDiversity.report(),readOnly:true,ended:true,stopped:true,seeked:seek};
      }finally{r.platform.onConfirmedFile=write;}
    },{bytes:[...bytes],seek:run.count===2});
    assert.equal(observed.digest,run.peers[0].digest);assert.equal(observed.count,run.peers[0].state.terminal.frame+1);assert.equal(observed.steps,observed.count);
    if(args.diversity==='1')assert.ok(observed.diversity.length===run.count*(run.count-1)/2&&observed.diversity.every(row=>row.frames>6000&&row.overlapRate<.25&&row.meanDistance>40&&row.differentMovement>1000),'完整对局中各席位独立走位');
    report.rows.push({players:run.count,difficulty:run.difficulty,recordingSha256:createHash('sha256').update(bytes).digest('hex'),...observed,result:'passed'});writeFileSync(resolve(output,'progress.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report.rows.at(-1)));
  }
  assert.deepEqual(host.errors,[]);report.result='passed';
}catch(error){report.result='failed';report.error=String(error.stack||error);console.error(error);process.exitCode=1;}
finally{report.errors=host.errors;writeFileSync(resolve(output,'result.json'),JSON.stringify(report,null,2)+'\n');await host.close();}
