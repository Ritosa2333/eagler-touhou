import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {browserRuntime} from './support/browser-runtime.mjs';
import {localRelay} from './support/local-relay.mjs';
const output=resolve('ports/thkkd-mp/build/network-disconnect');mkdirSync(output,{recursive:true});
const relay=await localRelay(),host=await browserRuntime(),pages=[],report={category:'T07/T16/T17/T18',build:JSON.parse(readFileSync('ports/thkkd-mp/runtime/manifest.json','utf8')),rows:[]};
const control=(page,action,frame=0)=>page.evaluate(({action,frame})=>{const r=__thkkdRuntime,report=JSON.parse(r.core.UTF8ToString(r.core._thkkd_sv_state()));return r.command({command:'spectator-playback',run:report.run,action,frame});},{action,frame});
try{
  for(let i=0;i<3;i++)pages.push(await host.newPage());
  for(const route of ['rtc','relay']){
    const room=await relay.room(2),players=pages.slice(0,2),viewer=pages[2];
    const options=(url,seat,spectatorId=null)=>({netplayMode:'lan',netplayUrl:url,netplayPlayer:seat,netplayPlayerCount:2,netplaySeed:45678,netplayDifficulty:1,netplayAdonisMode:0,netplayAllowWebsocketFallback:route==='relay',netplaySpectator:!!spectatorId,netplaySpectatorId:spectatorId,netplayLoadouts:room.selections.slice(0,2).map(v=>({character:Math.floor(v/3),shot:v%3}))});
    await Promise.all(players.map((page,seat)=>page.evaluate(async({options,route,seat})=>{
      const r=__thkkdRuntime;await r.stop();if(!window.__realRTC)window.__realRTC=RTCPeerConnection;window.RTCPeerConnection=route==='relay'?undefined:__realRTC;
      if(!r.network.testAdvance)r.network.testAdvance=r.network.advance.bind(r.network);r.network.advance=()=>r.network.testAdvance(frame=>16|(Math.floor(frame/60+seat)%2?1:2),{limit:r.network.status().disconnected?Infinity:600});
      window.__exit=null;if(!window.__exitListener){window.__exitListener=true;addEventListener('message',event=>{if(event.data?.event==='exit'&&event.data.status==='failure')__exit=event.data;});}
      await r.command({command:'configure',music:'ogg',options});await r.command({command:'launch'});
    },{options:options(room.urls[seat],seat),route,seat})));
    await Promise.all(players.map(page=>page.waitForFunction(()=>__thkkdRuntime.network.started&&__thkkdRuntime.simulation.frame===600&&__thkkdRuntime.simulation.confirmedThrough===599,{timeout:45000})));
    const expected=await players[0].evaluate(async()=>({digest:await __thkkdRuntime.simulation.digest(),bytes:[...await __thkkdRuntime.network.recording.encode('disconnected')]}));
    const admission=await room.spectate();await viewer.evaluate(async options=>{const r=__thkkdRuntime;await r.stop();await r.command({command:'configure',music:'ogg',options});await r.command({command:'launch'});},options(admission.url,0,admission.spectatorId));
    await viewer.waitForFunction(()=>__thkkdRuntime.network.spectator?.status().position===510,{timeout:30000});await control(viewer,'pause');
    assert.equal(await viewer.evaluate(()=>__thkkdRuntime.platform.suspended),true,'旁观暂停同步音频');
    await players[0].evaluate(()=>__thkkdRuntime.command({command:'return-room'}));
    await players[1].waitForFunction(()=>globalThis.__thkkdPeerTransport?.disconnected===true&&__thkkdRuntime.status().launched&&!window.__exit,{timeout:45000});
    const frozen=await players[1].evaluate(()=>({frame:__thkkdRuntime.simulation.frame,scene:__thkkdRuntime.core._thkkd_word(0xa8ce58),active:globalThis.__eaglerNetplayLanActive,peers:[...(globalThis.__thkkdPeerTransport?.peers??new Map())].map(([player,row])=>[player,!!row.inputOpen,!!row.controlOpen]),transport:!!globalThis.__thkkdPeerTransport,disconnected:globalThis.__thkkdPeerTransport?.disconnected===true,transportError:String(globalThis.__thkkdPeerTransport?.error||''),error:document.querySelector('#error').textContent,dialog:!!document.querySelector('dialog')}));
    assert.equal(frozen.error,'');assert.equal(frozen.active,false);assert.equal(frozen.dialog,false);assert.equal(frozen.transport,true);assert.equal(frozen.disconnected,true);assert.ok(frozen.transportError.length>0);
    await new Promise(resolve=>setTimeout(resolve,600));assert.equal(await players[1].evaluate(()=>__thkkdRuntime.simulation.frame),frozen.frame,'断线后保留上一帧而不继续推进');
    const autosaved=await players[1].evaluate(async()=>(await __thkkdRuntime.command({command:'list'})).files.filter(f=>f.path.startsWith('replay/disconnected-')));
    assert.deepEqual(autosaved,[],'正常推进中同伴退出不会自动生成录像');
    await players[1].evaluate(()=>__thkkdRuntime.command({command:'return-room'}));await players[1].waitForFunction(()=>!__thkkdRuntime.status().launched&&!__thkkdRuntime.status().stopping,{timeout:30000});
    await viewer.waitForFunction(()=>__thkkdRuntime.network.spectator?.status().interrupted,{timeout:45000});const held=await viewer.evaluate(()=>__thkkdRuntime.network.spectator.status());assert.equal(held.position,510);assert.equal(held.received,600);assert.equal(held.paused,true);
    await control(viewer,'seek',600);await viewer.waitForFunction(()=>__thkkdRuntime.network.spectator.status().position===600&&!__thkkdRuntime.network.spectator.status().seeking,{timeout:30000});assert.equal(await viewer.evaluate(()=>__thkkdRuntime.simulation.digest()),expected.digest);
    const viewed=await viewer.evaluate(async()=>{const r=__thkkdRuntime;await r.command({command:'save-multiplayer-replay',path:'replay/disconnected-view.thkkdmpr'});return (await r.command({command:'read',path:'replay/disconnected-view.thkkdmpr'})).bytes;});assert.deepEqual(viewed,expected.bytes,'中断旁观可保存相同确认前缀');
    report.rows.push({route,frames:600,digest:expected.digest,noAutomaticReplay:true,viewerRetainedTail:true,pausedAudio:true,byteExact:true,replayExact:true,result:'passed'});console.log(JSON.stringify(report.rows.at(-1)));await Promise.all(pages.map(page=>page.evaluate(()=>__thkkdRuntime.stop())));
  }
  assert.deepEqual(host.errors,[]);report.result='passed';
}catch(error){report.result='failed';report.error=String(error.stack||error);console.error(error);process.exitCode=1;report.states=await Promise.all(pages.map(page=>page.evaluate(()=>({error:document.querySelector('#error').textContent,frame:__thkkdRuntime.simulation.frame,viewer:__thkkdRuntime.network.spectator?.status(),exit:window.__exit})).catch(error=>String(error))));}
finally{report.errors=host.errors;report.relayLog=relay.log();writeFileSync(resolve(output,'result.json'),JSON.stringify(report,null,2)+'\n');await host.close();await relay.close();}
