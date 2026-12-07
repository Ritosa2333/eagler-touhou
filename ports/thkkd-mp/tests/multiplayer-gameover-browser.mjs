import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {browserRuntime} from './support/browser-runtime.mjs';
import {localRelay} from './support/local-relay.mjs';
const output=resolve('ports/thkkd-mp/build/multiplayer-gameover');mkdirSync(output,{recursive:true});
const relay=await localRelay(),host=await browserRuntime({probe:true}),pages=[],report={category:'T07/T16/T17',scope:'原生团灭收尾、原生保存列表与一名玩家退出后的独立保存',build:JSON.parse(readFileSync('ports/thkkd-mp/build/web/multiplayer-probe-build.json','utf8')),rows:[]};
const state=page=>page.evaluate(()=>{const r=__thkkdRuntime,c=r.core;return {outer:c._thkkd_word(0xa8ce58),menu:c._thkkd_word(0xa78e2c),phase:c._thkkd_word(0xa87f48),selection:c._thkkd_word(0xa87f50),submode:c._thkkd_word(0xb41215),nameCursor:c._thkkd_word(0xb43046),slot:c._thkkd_word(0xb43042),launched:r.status().launched,local:r.network.localResults,terminal:r.network.terminal,dialog:!!document.querySelector('dialog')};});
const press=async(page,key)=>{await page.keyboard.down(key);await new Promise(resolve=>setTimeout(resolve,120));await page.keyboard.up(key);await new Promise(resolve=>setTimeout(resolve,80));};
try{
  for(let i=0;i<2;i++)pages.push(await host.newPage());
  const room=await relay.room(2,1,[0,4]);
  await Promise.all(pages.map((page,seat)=>page.evaluate(async({url,seat,selections})=>{
    const r=__thkkdRuntime;await r.stop();document.querySelector('#error').textContent='';
    if(!window.__exits){window.__exits=[];addEventListener('message',event=>{if(event.data?.event==='exit')__exits.push(event.data);});}
    if(!r.simulation.testStart)r.simulation.testStart=r.simulation.start.bind(r.simulation);
    r.simulation.start=(...args)=>{
      r.simulation.testStart(...args);
      for(let index=0;index<2;index++)r.simulation.check(r.core._thkkd_test_mp_player(index,0,0,0,1,1000,192+index*40,300));
    };
    await r.command({command:'configure',music:'ogg',options:{netplayMode:'lan',netplayUrl:url,netplayPlayer:seat,netplayPlayerCount:2,netplaySeed:54321,netplayDifficulty:1,netplayAdonisMode:0,netplayInputDelayAuto:true,netplayAllowWebsocketFallback:false,netplayLoadouts:selections.map(n=>({character:Math.floor(n/3),shot:n%3}))}});
    await r.command({command:'launch'});
  },{url:room.urls[seat],seat,selections:room.selections})));
  await Promise.all(pages.map(page=>page.waitForFunction(()=>__thkkdRuntime.network.started&&__thkkdRuntime.simulation.frame>=5&&__thkkdRuntime.core._thkkd_test_mp_wipe()>=5||document.querySelector('#error').textContent,{timeout:60000,polling:50})));
  await pages[0].evaluate(()=>__thkkdRuntime.command({command:'save-multiplayer-replay',path:'replay/seed.thkkdmpr',ending:'stopped'}));
  await Promise.all(pages.map(page=>page.waitForFunction(()=>__thkkdRuntime.network.localResults||document.querySelector('#error').textContent,{timeout:60000,polling:50})));
  const peers=await Promise.all(pages.map(page=>page.evaluate(async()=>{const r=__thkkdRuntime;return {error:document.querySelector('#error').textContent,terminal:r.network.terminal,frames:r.simulation.frame,confirmed:r.simulation.confirmedThrough,wiped:r.core._thkkd_mp_wiped(),scene:r.core._thkkd_word(0xa8ce58),menu:r.core._thkkd_word(0xa78e2c),digest:await r.network.terminalDigest};})));
  for(const peer of peers){assert.equal(peer.error,'');assert.equal(peer.terminal.kind,'gameover');assert.equal(peer.frames,peer.confirmed+1);assert.equal(peer.wiped,1);assert.equal(peer.scene,100);assert.equal(peer.menu,2);}
  assert.equal(peers[0].digest,peers[1].digest);
  await Promise.all(pages.map(page=>page.waitForFunction(()=>__thkkdRuntime.core._thkkd_word(0xa8ce58)===100&&__thkkdRuntime.core._thkkd_word(0xa78e2c)===2&&__thkkdRuntime.core._thkkd_word(0xa87f48)===1,{timeout:15000,polling:50})));
  await Promise.all(pages.map(page=>page.focus('canvas')));
  await Promise.all(pages.map(page=>press(page,'z')));
  await Promise.all(pages.map(page=>page.waitForFunction(()=>{const c=__thkkdRuntime.core;return c._thkkd_word(0xa8ce58)===16&&c._thkkd_word(0xb41215)===3;},{timeout:15000,polling:50})));
  const promptStates=await Promise.all(pages.map(state));for(const prompt of promptStates)assert.equal(prompt.dialog,false);
  // 一名玩家在终局收尾后直接退出，另一名玩家继续使用原生列表和命名界面。
  await pages[1].evaluate(()=>__thkkdRuntime.command({command:'return-room'}));
  await pages[1].waitForFunction(()=>!__thkkdRuntime.status().launched&&__exits.length,{timeout:20000});
  await press(pages[0],'z');
  await pages[0].waitForFunction(()=>__thkkdRuntime.core._thkkd_word(0xb41215)===1,{timeout:15000,polling:50});
  await pages[0].screenshot({path:resolve(output,'native-list.png')});
  const listed=await pages[0].evaluate(()=>__thkkdRuntime.platform.multiplayerReplay.row(0));
  const fields=listed.split('\t');assert.equal(fields[0],'1');assert.equal(fields[1],'1');assert.equal(fields[2],'seed');assert.equal(fields[3],'2P');assert.equal(fields[4],'R1 M2');assert.equal(fields[5],'Normal');assert.ok(Number(fields[6])>0);assert.equal(fields[7],'STOP');
  await press(pages[0],'z');
  await pages[0].waitForFunction(()=>__thkkdRuntime.core._thkkd_word(0xb41215)===2,{timeout:15000,polling:50});
  await press(pages[0],'z');
  await press(pages[0],'ArrowLeft');
  await press(pages[0],'z');
  await pages[0].waitForFunction(()=>!__thkkdRuntime.status().launched&&__exits.length,{timeout:30000,polling:50});
  const saved=await pages[0].evaluate(async()=>{const r=__thkkdRuntime,{decodeMultiplayerReplay}=await import('./multiplayer-replay.mjs');const bytes=Uint8Array.from((await r.command({command:'read',path:'replay/seed.thkkdmpr'})).bytes);const replay=await decodeMultiplayerReplay(bytes);return {exit:__exits.at(-1),bytes:bytes.length,version:replay.header.version,ending:replay.header.ending,result:replay.header.result,count:replay.count,players:replay.header.session.count,selections:replay.header.session.selections,dialog:!!document.querySelector('dialog')};});
  assert.equal(saved.exit.status,'success');assert.equal(saved.dialog,false);assert.equal(saved.version,'0.14');assert.equal(saved.ending,'stopped');assert.equal(saved.result,'gameover');assert.equal(saved.count,peers[0].frames);assert.equal(saved.players,2);assert.deepEqual(saved.selections,[0,4]);
  await pages[0].evaluate(async count=>{const r=__thkkdRuntime;await r.command({command:'playback',action:'open',path:'replay/seed.thkkdmpr'});await r.command({command:'playback',action:'pause'});await r.command({command:'playback',action:'seek',value:Math.min(10,count-1)});},saved.count);
  await pages[0].waitForFunction(count=>__thkkdRuntime.simulation.frame===Math.min(10,count-1),{timeout:15000,polling:50},saved.count);
  const replayState=await pages[0].evaluate(()=>({frame:__thkkdRuntime.simulation.frame,total:__thkkdRuntime.network.recording?null:null}));
  report.rows.push({terminal:'gameover',frames:peers[0].frames,digest:peers[0].digest,nativePrompt:true,nativeList:true,nativeName:true,noDialog:true,otherPlayerExited:true,savedPath:'replay/seed.thkkdmpr',savedVersion:saved.version,savedEnding:saved.ending,savedResult:saved.result,replayedTo:replayState.frame,result:'passed'});
  console.log(JSON.stringify(report.rows.at(-1)));
  assert.deepEqual(host.errors,[]);report.result='passed';
}catch(error){report.result='failed';report.error=String(error.stack||error);console.error(error);process.exitCode=1;report.states=await Promise.all(pages.map(page=>state(page).catch(error=>String(error))));}
finally{report.errors=host.errors;report.relayLog=relay.log();writeFileSync(resolve(output,'result.json'),JSON.stringify(report,null,2)+'\n');await host.close();await relay.close();}
