import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {browserRuntime} from './support/browser-runtime.mjs';
import {localRelay} from './support/local-relay.mjs';
import {spectatorProxy} from './support/spectator-proxy.mjs';
const args=Object.fromEntries(process.argv.slice(2).map(v=>{const i=v.indexOf('=');return [v.slice(2,i),v.slice(i+1)];}));
const output=resolve(args.output||'ports/thkkd-mp/build/spectator');mkdirSync(output,{recursive:true});
const relay=await localRelay(),proxy=await spectatorProxy(relay.port),host=await browserRuntime(),pages=[],report={category:'T18',analog:!!args.analog,scope:'真实通道的900帧确认局段与独立旁观生命周期',build:JSON.parse(readFileSync('ports/thkkd-mp/runtime/manifest.json','utf8')),rows:[]};
const wait=async(condition,label)=>{const end=Date.now()+45000;while(!await condition()){if(Date.now()>end)throw Error(label+' 超时');await new Promise(resolve=>setTimeout(resolve,50));}};
const state=page=>page.evaluate(()=>{const r=__thkkdRuntime;return {error:document.querySelector('#error').textContent,publication:r.network.publicationError,started:r.network.started,frame:r.simulation.frame,confirmed:r.simulation.confirmedThrough,viewer:r.network.spectator?.status()};});
const control=(page,action,frame=0)=>page.evaluate(async({action,frame})=>{const r=__thkkdRuntime,report=JSON.parse(r.core.UTF8ToString(r.core._thkkd_sv_state()));return r.command({command:'spectator-playback',run:report.run,action,frame});},{action,frame});
try{
  for(let i=0;i<(args.quick?3:4);i++){pages.push(await host.newPage());console.log(JSON.stringify({ready:i}));}
  const cases=args.quick?[{count:2,mode:0,route:'rtc'}]:[2,3].flatMap(count=>[0,1].flatMap(mode=>['rtc','relay'].map(route=>({count,mode,route}))));
  for(const entry of cases){
    const {count,mode,route}=entry,room=await relay.room(count),players=pages.slice(0,count),viewer=pages.at(-1);
    const configure=(url,seat,spectatorId=null)=>({netplayMode:'lan',netplayUrl:url,netplayPlayer:seat,netplayPlayerCount:count,netplaySeed:54321,netplayDifficulty:1,netplayAdonisMode:mode,netplayInputDelayAuto:true,netplayAllowWebsocketFallback:route==='relay',netplaySpectator:!!spectatorId,netplaySpectatorId:spectatorId,netplayLoadouts:room.selections.slice(0,count).map(v=>({character:Math.floor(v/3),shot:v%3}))});
    await Promise.all(players.map((page,seat)=>page.evaluate(async({options,seat,route,analog})=>{
      const r=__thkkdRuntime;await r.stop();if(!window.__realRTC)window.__realRTC=RTCPeerConnection;window.RTCPeerConnection=route==='relay'?undefined:__realRTC;
      window.__sourceLimit=360;if(!r.network.testAdvance)r.network.testAdvance=r.network.advance.bind(r.network);
      r.network.advance=()=>r.network.testAdvance(frame=>{const buttons=16|(Math.floor(frame/53+seat)%2?1:2)|(frame===120&&seat===1?32:0),phase=frame%180;if(!analog||phase>=140)return buttons;return phase<45?{buttons,mode:1,x:seat%2?-.4:.4,y:-.2}:{buttons,mode:phase===45||phase===90?4:3,x:phase===45?30:phase===90?-60:phase%7===0?1.25:0,y:phase===90?20:0,unlimited:phase>=90};},{limit:__sourceLimit});
      await r.command({command:'configure',music:'ogg',options});await r.command({command:'launch'});
    },{options:configure(room.urls[seat],seat),seat,route,analog:!!args.analog})));
    const sourceAt=async target=>{const states=await Promise.all(players.map(state));for(const s of states){assert.equal(s.error,'');assert.equal(s.publication,null);}return states.every(s=>s.started&&s.frame===target&&s.confirmed===target-1);};
    await wait(()=>sourceAt(360),'玩家确认360帧');console.log(JSON.stringify({...entry,phase:'join'}));
    const admission=await room.spectate();await viewer.evaluate(async options=>{const r=__thkkdRuntime;await r.stop();await r.command({command:'configure',music:'ogg',options});await r.command({command:'launch'});},configure(proxy.url(admission.url),0,admission.spectatorId));
    const viewerAt=async(position,{paused,seeking=false}={})=>{const s=await state(viewer);assert.equal(s.error,'');return s.viewer?.position===position&&s.viewer.seeking===seeking&&(paused===undefined||s.viewer.paused===paused);};
    await wait(()=>viewerAt(270),'中途加入到直播前沿');await control(viewer,'pause');
    await Promise.all(players.map(page=>page.evaluate(()=>{__sourceLimit=720;})));await wait(()=>sourceAt(720),'玩家继续到720帧');
    await wait(async()=>{const s=await state(viewer);assert.equal(s.error,'');return s.viewer?.received===720;},'暂停时继续接收');assert.ok(await viewerAt(270,{paused:true}));
    await control(viewer,'seek',100);await wait(()=>viewerAt(100,{paused:true}),'暂停后向定位');const beforeReconnect=await viewer.evaluate(()=>__thkkdRuntime.simulation.digest());
    proxy.cut();
    await wait(async()=>{const s=await state(viewer);assert.equal(s.error,'');return s.viewer?.reconnects>=1&&s.viewer.received===720&&s.viewer.position===100&&!s.viewer.seeking&&s.viewer.paused;},'暂停位置断线重入');
    assert.equal(await viewer.evaluate(()=>__thkkdRuntime.simulation.digest()),beforeReconnect,'重连恢复同帧状态');
    await control(viewer,'live');await wait(()=>viewerAt(630,{paused:false}),'回到直播');
    await viewer.evaluate(()=>{__thkkdRuntime.input.key('ArrowLeft',true,'test');__thkkdRuntime.input.key('KeyX',true,'test');});
    await Promise.all(players.map(page=>page.evaluate(()=>{__sourceLimit=900;})));await wait(()=>sourceAt(900),'玩家确认尾帧');
    await control(viewer,'pause');const pausedTail=(await state(viewer)).viewer.position;
    const expected=await players[0].evaluate(async()=>{const r=__thkkdRuntime;return {digest:await r.simulation.digest(),bytes:[...await r.network.recording.encode('complete')]};});
    await wait(()=>players[0].evaluate(()=>__thkkdRuntime.network.finishSpectators()),'提交确认结束事件');
    await wait(async()=>{const s=await state(viewer);assert.equal(s.error,'');return s.viewer?.ended&&s.viewer.received===900;},'观众收到尾帧');assert.equal((await state(viewer)).viewer.position,pausedTail);
    await control(viewer,'play');await wait(()=>viewerAt(900,{paused:false}),'播放完整尾帧');assert.equal(await viewer.evaluate(()=>__thkkdRuntime.simulation.digest()),expected.digest);
    await new Promise(resolve=>setTimeout(resolve,150));assert.equal((await state(viewer)).viewer.position,900);
    const exported=await viewer.evaluate(async()=>{const r=__thkkdRuntime,path='replay/spectator-test.thkkdmpr';await r.command({command:'save-multiplayer-replay',path});return (await r.command({command:'read',path})).bytes;});assert.deepEqual(exported,expected.bytes,'旁观保存完整录像原字节');
    await viewer.evaluate(async()=>{const r=__thkkdRuntime;await r.command({command:'playback',action:'open',path:'replay/spectator-test.thkkdmpr'});await r.command({command:'playback',action:'pause'});await r.command({command:'playback',action:'seek',value:900});});
    await viewer.waitForFunction(()=>__thkkdRuntime.simulation.frame===900,{timeout:30000,polling:50});assert.equal(await viewer.evaluate(()=>__thkkdRuntime.simulation.digest()),expected.digest);
    report.rows.push({...entry,frames:900,joinedAt:360,pauseAt:270,seekTo:100,reconnected:true,liveAt:630,tailPauseAt:pausedTail,terminalDigest:expected.digest,recordingBytes:exported.length,playersUnaffected:true,recordingByteExact:true,savedReplayMatches:true,result:'passed'});console.log(JSON.stringify(report.rows.at(-1)));
    await Promise.all([...players,viewer].map(page=>page.evaluate(()=>__thkkdRuntime.stop())));
  }
  assert.deepEqual(host.errors,[]);report.result='passed';
}catch(error){report.result='failed';report.error=String(error.stack||error);console.error(error);process.exitCode=1;report.states=await Promise.all(pages.map(page=>state(page).catch(error=>({error:String(error)}))));}
finally{report.errors=host.errors;report.relayLog=relay.log();writeFileSync(resolve(output,'result.json'),JSON.stringify(report,null,2)+'\n');await host.close();await proxy.close();await relay.close();}
