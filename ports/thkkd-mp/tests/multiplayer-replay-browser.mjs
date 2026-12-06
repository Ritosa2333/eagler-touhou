import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {browserRuntime} from './support/browser-runtime.mjs';
const output=resolve('ports/thkkd-mp/build/multiplayer-replay');mkdirSync(output,{recursive:true});
const host=await browserRuntime(),page=await host.newPage(),report={category:'T17',build:JSON.parse(readFileSync('ports/thkkd-mp/runtime/manifest.json','utf8')),rows:[]};
try{
  for(const count of [2,3])for(const difficulty of [1,4]){
    const row=await page.evaluate(async({count,difficulty})=>{
      const {MultiplayerRecording,MultiplayerPlayback,decodeMultiplayerReplay,encodeMultiplayerReplay}=await import('./multiplayer-replay.mjs');
      const r=__thkkdRuntime,s=r.simulation,p=r.platform,ensure=(ok,label)=>{if(!ok)throw Error(label);};
      s.start({count,host:1,difficulty,seed:987654321,selections:[0,4,8]});const recording=new MultiplayerRecording(s),checkpoints={};
      for(let f=0;f<600;f++){s.step(Array.from({length:count},(_,i)=>16|(Math.floor(f/37+i)%2?1:2)|(f===120&&i===1?32:0)));if([99,299,599].includes(f))checkpoints[f+1]=await s.digest();}
      for(let f=0;f<6;f++)s.step(Array(count).fill(0),{confirm:false});const bytes=await recording.encode(),decoded=await decodeMultiplayerReplay(bytes);ensure(decoded.count===600,'保存只能包含确认输入');
      const corrupted=bytes.slice();corrupted[corrupted.length-40]^=1;let checksum=false;try{await decodeMultiplayerReplay(corrupted);}catch{checksum=true;}ensure(checksum,'损坏输入必须拒绝');
      let mismatched=false;try{await decodeMultiplayerReplay(await encodeMultiplayerReplay({...decoded.header,version:'0.99'},decoded.inputs));}catch{mismatched=true;}ensure(mismatched,'不同联机版本必须拒绝');
      const playback=new MultiplayerPlayback(s),fileEvents=[],realFile=p.onConfirmedFile;p.onConfirmedFile=(...args)=>fileEvents.push(args);
      try{
        await playback.open(bytes);for(let i=0;i<300;i++)ensure(playback.step(),'顺序播放');ensure(await s.digest()===checkpoints[300],'实时与录像同帧状态');
        await playback.seek(100);ensure(await s.digest()===checkpoints[100],'后向定位状态');await playback.seek(600);ensure(await s.digest()===checkpoints[600],'前向定位末帧状态');ensure(playback.state().ended&&!playback.step(),'末帧后停止');ensure(!fileEvents.length,'录像不写入通关文件');
      }finally{p.onConfirmedFile=realFile;}
      const path=`replay/test-${count}-${difficulty}.thkkdmpr`;await r.command({command:'write',path,bytes});await r.command({command:'sync'});const exported=(await r.command({command:'read',path})).bytes;
      ensure(exported.length===bytes.length&&exported.every((v,i)=>v===bytes[i]),'多人录像原字节导出');
      return {count,difficulty,frames:decoded.count,sha256:decoded.sha256,bytes:bytes.length,path,terminalDigest:checkpoints[600],confirmedOnly:true,realTimeMatchesReplay:true,forwardBackwardSeek:true,stoppedAtEnd:true,readOnly:true,byteExactExport:true};
    },{count,difficulty});report.rows.push(row);console.log(JSON.stringify(row));
  }
  const last=report.rows.at(-1);
  await page.reload();await page.waitForFunction(()=>globalThis.__thkkdRuntime?.status().first||document.querySelector('#error')?.textContent,{timeout:120000,polling:50});
  assert.equal(await page.$eval('#error',node=>node.textContent),'');
  const persisted=await page.evaluate(async path=>{const r=__thkkdRuntime;await r.stop();const bytes=(await r.command({command:'read',path})).bytes;await r.command({command:'playback',action:'open',path});await r.command({command:'playback',action:'pause'});return {bytes:bytes.length,frame:r.simulation.frame};},last.path);
  assert.equal(persisted.bytes,last.bytes);const paused=persisted.frame;await new Promise(resolve=>setTimeout(resolve,150));assert.equal(await page.evaluate(()=>__thkkdRuntime.simulation.frame),paused);
  await page.evaluate(()=>__thkkdRuntime.command({command:'playback',action:'seek',value:600}));await page.waitForFunction(()=>__thkkdRuntime.simulation.frame===600,{timeout:30000,polling:50});assert.equal(await page.evaluate(()=>__thkkdRuntime.simulation.digest()),last.terminalDigest);
  report.runtimeControls={reloadPersisted:true,pauseStops:true,seekToEnd:true};assert.deepEqual(host.errors,[]);report.result='passed';
}catch(error){report.result='failed';report.error=String(error.stack||error);console.error(error);process.exitCode=1;}
finally{report.errors=host.errors;writeFileSync(resolve(output,'result.json'),JSON.stringify(report,null,2)+'\n');await host.close();}
