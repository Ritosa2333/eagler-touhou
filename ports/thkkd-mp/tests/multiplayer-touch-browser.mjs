import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {browserRuntime} from './support/browser-runtime.mjs';
import {localRelay} from './support/local-relay.mjs';
const before=process.argv.includes('--before'),output=resolve('ports/thkkd-mp/build/multiplayer-touch'+(before?'-before':''));mkdirSync(output,{recursive:true});
const host=await browserRuntime(),relay=await localRelay(),pages=[],report={category:'T08/T16/T17',scope:'正式Runtime触控命令进入本机席位确认输入',runtime:JSON.parse(readFileSync('ports/thkkd-mp/runtime/manifest.json','utf8')),rows:[]};
try{
  for(let i=0;i<2;i++)pages.push(await host.newPage());
  for(const mode of before?['touch']:['touch','touch-unlimited','joystick-free','joystick']){
    const room=await relay.room(2);
    await Promise.all(pages.map((page,seat)=>page.evaluate(async({url,seat,mode,selections})=>{
      const r=__thkkdRuntime,n=r.network;await r.stop();window.__touchLimit=60;
      n.testAdvance??=n.advance.bind(n);n.advance=sample=>n.testAdvance(sample,{limit:__touchLimit});
      await r.command({command:'configure',music:'none',options:{touchEnabled:true,touchMovementMode:mode,touchSensitivity:100,netplayMode:'lan',netplayUrl:url,netplayPlayer:seat,netplayPlayerCount:2,netplaySeed:12345,netplayDifficulty:1,netplayAdonisMode:0,netplayInputDelayAuto:true,netplayLoadouts:selections.slice(0,2).map(n=>({character:Math.floor(n/3),shot:n%3}))}});await r.command({command:'launch'});
    },{url:room.urls[seat],seat,mode,selections:room.selections})));
    const wait=frame=>Promise.all(pages.map(page=>page.waitForFunction(frame=>__thkkdRuntime.simulation.confirmedThrough===frame-1,{timeout:45000,polling:50},frame)));
    const state=page=>page.evaluate(async()=>{const r=__thkkdRuntime,c=r.core,real=(seat,offset)=>{const b=new DataView(new ArrayBuffer(8));b.setUint32(0,c._thkkd_mp_word(seat,offset),true);b.setUint32(4,c._thkkd_mp_word(seat,offset+4),true);return b.getFloat64(0,true);};return {frame:r.simulation.frame,digest:await r.simulation.digest(),players:[0,1].map(i=>({x:real(i,0x90),y:real(i,0x98)})),inputs:r.simulation.confirmedInputs};});
    await wait(60);const initial=await state(pages[0]);
    await pages[1].evaluate(async mode=>{const r=__thkkdRuntime;if(mode.startsWith('joystick'))await r.command({command:'touch-controls',joystickX:1,joystickY:0,touchSensitivity:100,bombSerial:0,escapeSerial:0});else{await r.command({command:'direct-touch',type:'down',id:7,x:.4,y:.5});await r.command({command:'direct-touch',type:'move',id:7,x:.55,y:.5});}},mode);
    await Promise.all(pages.map(page=>page.evaluate(()=>{__touchLimit=61;})));await wait(61);const first=await state(pages[0]);const displacement=first.players[1].x-initial.players[1].x;if(mode==='touch-unlimited')assert.equal(displacement,96);else assert.ok(displacement>0&&displacement<=5,'限速输入遵循当前机体速度');
    await Promise.all(pages.map(page=>page.evaluate(()=>{__touchLimit=90;})));await wait(90);
    const moved=await Promise.all(pages.map(state));assert.equal(moved[0].digest,moved[1].digest);assert.deepEqual(moved[0].inputs,moved[1].inputs);assert.equal(moved[0].players[0].x,initial.players[0].x,'其他席位保持位置');assert.ok(moved[0].players[1].x>initial.players[1].x+50,`${mode} 应移动本机席位`);
    await pages[1].evaluate(()=>__thkkdRuntime.command({command:'touch-cancel'}));await Promise.all(pages.map(page=>page.evaluate(()=>{__touchLimit=102;})));await wait(102);const released=await state(pages[0]);assert.equal(released.players[1].x,moved[0].players[1].x,'取消释放本机触控');
    const bytes=await pages[0].evaluate(async()=>[...await __thkkdRuntime.network.recording.encode('stopped')]);await Promise.all(pages.map(page=>page.evaluate(()=>__thkkdRuntime.stop())));
    const replay=await pages[0].evaluate(async bytes=>{const r=__thkkdRuntime,{MultiplayerPlayback}=await import('./multiplayer-replay.mjs'),playback=new MultiplayerPlayback(r.simulation);await playback.open(Uint8Array.from(bytes));while(playback.step()){}const digest=await r.simulation.digest();await playback.seek(61);await playback.seek(102);if(await r.simulation.digest()!==digest)throw Error('触控录像定位不同');return {digest,encoding:playback.record.header.inputEncoding||'buttons',frames:playback.position};},bytes);assert.equal(replay.digest,released.digest);writeFileSync(resolve(output,mode+'.thkkdmpr'),Uint8Array.from(bytes));
    report.rows.push({mode,firstDisplacement:displacement,replay,start:initial.players,after:moved[0].players,frames:102,digest:released.digest,confirmedInputsEqual:true,cancelled:true,result:'passed'});console.log(JSON.stringify(report.rows.at(-1)));
  }
  assert.deepEqual(host.errors,[]);report.result='passed';
}catch(error){report.result='failed';report.error=String(error.stack||error);console.error(error);process.exitCode=1;}
finally{report.errors=host.errors;writeFileSync(resolve(output,'result.json'),JSON.stringify(report,null,2)+'\n');await host.close();await relay.close();}
