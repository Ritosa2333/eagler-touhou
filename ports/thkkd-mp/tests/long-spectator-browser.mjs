import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {browserRuntime} from './support/browser-runtime.mjs';
import {localRelay} from './support/local-relay.mjs';
import {decodeMultiplayerReplay} from '../web/multiplayer-replay.mjs';
const args=Object.fromEntries(process.argv.slice(2).map(value=>{const at=value.indexOf('=');return [value.slice(2,at),value.slice(at+1)];}));assert.ok(args.recording);
const output=resolve(args.output||'ports/thkkd-mp/build/long-spectator');mkdirSync(output,{recursive:true});
const bytes=readFileSync(args.recording),record=await decodeMultiplayerReplay(bytes),join=Number(args.join||Math.floor(record.count/2)),options=record.header.session;
assert.ok(join>0&&join<record.count);const host=await browserRuntime(),relay=await localRelay(),pages=[],report={category:'T18/T17',scope:'当前自然通关输入从零经真实RTC执行，跨关卡中途旁观、慢观众独立性和完整尾帧',runtime:JSON.parse(readFileSync('ports/thkkd-mp/runtime/manifest.json','utf8')),players:options.count,difficulty:options.difficulty,frames:record.count,joinAt:join,inputSha256:record.sha256};
const wait=async(predicate,label)=>{const until=Date.now()+1800000;let printed=0;while(!await predicate()){for(const page of pages){const error=await page.evaluate(()=>window.__longError);if(error)throw Error(error);}if(Date.now()>until)throw Error(label+' 超时');if(Date.now()-printed>30000){printed=Date.now();console.log(JSON.stringify({phase:label,states:await Promise.all(pages.map(page=>page.evaluate(()=>({frame:__thkkdRuntime.simulation.frame,confirmed:__thkkdRuntime.simulation.confirmedThrough,error:window.__longError,viewer:__thkkdRuntime.network.spectator?.status()}))))}));}await new Promise(resolve=>setTimeout(resolve,100));}};
try{
  for(let i=0;i<options.count+1;i++)pages.push(await host.newPage());const players=pages.slice(0,options.count),viewer=pages.at(-1),room=await relay.room(options.count,options.difficulty,options.selections),sessionId='8976543210';
  await Promise.all(players.map((page,seat)=>page.evaluate(async({url,seat,options,sessionId,record,join})=>{
    const r=__thkkdRuntime,n=r.network;await r.stop();window.__longError=null;window.__longLimit=join;window.__longSamples=0;n.onComplete=()=>{};
    await n.connect({url,sessionId,local:seat,...options,mode:'rollback'});
    window.__longTimer=setInterval(()=>{try{for(let i=0;i<4;i++)if(!n.advance(frame=>{if(frame!==__longSamples++)throw Error('确认输入重演采样跳帧');return record.inputs[frame][seat];},{limit:__longLimit}))break;}catch(error){__longError=String(error.stack||error);clearInterval(__longTimer);}},1);
  },{url:room.urls[seat],seat,options,sessionId,record,join})));
  const sourceAt=async(frame,terminal=false)=>{const states=await Promise.all(players.map(page=>page.evaluate(()=>({frame:__thkkdRuntime.simulation.frame,confirmed:__thkkdRuntime.simulation.confirmedThrough,complete:__thkkdRuntime.network.localResults,error:__longError}))));for(const state of states)assert.equal(state.error,null);return states.every(state=>state.frame===frame&&state.confirmed===frame-1&&(!terminal||state.complete));};
  await wait(()=>sourceAt(join),'真实玩家推进到中途加入帧');const middle=await players[0].evaluate(async()=>({digest:await __thkkdRuntime.simulation.digest(),stage:__thkkdRuntime.core._thkkd_word(0xb3e2ec)}));report.middle=middle;if(options.difficulty!==4)assert.ok(middle.stage>=2,'长局旁观在跨关之后加入');
  const admission=await room.spectate();await viewer.evaluate(async({url,spectatorId,options,sessionId})=>{
    const r=__thkkdRuntime;await r.stop();window.__longError=null;await r.network.connect({url,sessionId,local:0,...options,mode:'rollback',spectatorId});
    window.__longTimer=setInterval(()=>{void r.network.spectator.advance(4096).catch(error=>{__longError=String(error.stack||error);clearInterval(__longTimer);});},1);
  },{url:admission.url,spectatorId:admission.spectatorId,options,sessionId});
  const view=()=>viewer.evaluate(()=>({error:__longError,...__thkkdRuntime.network.spectator.status()}));
  await Promise.all(players.map(page=>page.evaluate(limit=>{__longLimit=limit;},record.count)));
  await wait(async()=>{const status=await view();assert.equal(status.error,null);return status.edge>=join&&status.initialized;},'观众收到跨关卡完整历史，玩家继续推进');
  const control=(action,frame=0)=>viewer.evaluate(({action,frame})=>{const r=__thkkdRuntime,c=r.core,text=JSON.parse(c.UTF8ToString(c._thkkd_sv_state()));if(action==='seek'&&(frame<text.min||frame>text.edge))throw Error('长局旁观定位超出已接收范围');c.HEAPU8.set(new TextEncoder().encode(text.run+'\0'),c._thkkd_sv_text());if(c._thkkd_sv_control(['pause','play','seek','live'].indexOf(action),frame)!==1)throw Error('长局旁观控制失败');r.network.spectator.audio();},{action,frame});
  await control('pause');await control('seek',join);await wait(async()=>{const status=await view();assert.equal(status.error,null);return status.position===join&&!status.seeking;},'观众定位到玩家同帧');assert.equal(await viewer.evaluate(()=>__thkkdRuntime.simulation.digest()),middle.digest);
  await wait(()=>sourceAt(record.count,true),'玩家完成真实对局，观众保持暂停');
  const terminal=await Promise.all(players.map(page=>page.evaluate(async()=>({digest:await __thkkdRuntime.network.terminalDigest,bytes:[...await __thkkdRuntime.network.recording.encode('complete')],terminal:__thkkdRuntime.network.terminal,samples:__longSamples}))));for(const peer of terminal){assert.equal(peer.digest,terminal[0].digest);assert.deepEqual(peer.bytes,terminal[0].bytes);assert.equal(peer.samples,record.count);}assert.deepEqual(Uint8Array.from(terminal[0].bytes),new Uint8Array(bytes));
  await wait(async()=>{const status=await view();assert.equal(status.error,null);return status.ended&&status.received===record.count;},'暂停观众收到全部关卡及确认结束');assert.equal((await view()).position,join);report.slowViewerIndependent=true;
  await control('play');await wait(async()=>{const status=await view();assert.equal(status.error,null);return status.position===record.count&&!status.seeking;},'观众连续播完全部尾帧');assert.equal(await viewer.evaluate(()=>__thkkdRuntime.simulation.digest()),terminal[0].digest);
  const saved=await viewer.evaluate(async()=>[...await __thkkdRuntime.network.spectator.encode()]);assert.deepEqual(saved,terminal[0].bytes);writeFileSync(resolve(output,'spectator.thkkdmpr'),Uint8Array.from(saved));await new Promise(resolve=>setTimeout(resolve,150));assert.equal((await view()).position,record.count);
  report.terminal=terminal[0].terminal;report.digest=terminal[0].digest;report.byteExact=true;report.stoppedAtEnd=true;assert.deepEqual(host.errors,[]);report.result='passed';console.log(JSON.stringify(report));
}catch(error){report.result='failed';report.error=String(error.stack||error);console.error(error);process.exitCode=1;}
finally{report.errors=host.errors;writeFileSync(resolve(output,'result.json'),JSON.stringify(report,null,2)+'\n');await host.close();await relay.close();}
