import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {browserRuntime} from './support/browser-runtime.mjs';
import {localRelay} from './support/local-relay.mjs';
const endings=process.argv.includes('--endings'),quick=process.argv.includes('--quick')||endings,output=resolve('ports/thkkd-mp/build/'+(endings?'ending-branches':'multiplayer-terminal'));mkdirSync(output,{recursive:true});
const relay=await localRelay({impaired:true}),host=await browserRuntime({probe:true}),pages=[],report={category:'T07/T16/T17',scope:'诊断构建的原生局末边界、联机收尾、原生保存列表与命名、独立返回房间；自然通关另行验收',build:JSON.parse(readFileSync('ports/thkkd-mp/build/web/multiplayer-probe-build.json','utf8')),rows:[]};
const press=async(page,key,hold=120)=>{await page.keyboard.down(key);await new Promise(resolve=>setTimeout(resolve,hold));await page.keyboard.up(key);await new Promise(resolve=>setTimeout(resolve,60));};
const word=(page,address)=>page.evaluate(value=>__thkkdRuntime.core._thkkd_word(value),address);
const state=page=>page.evaluate(()=>{const r=__thkkdRuntime,c=r.core;return {outer:c._thkkd_word(0xa8ce58),submode:c._thkkd_word(0xb41215),phase:c._thkkd_word(0xa87f48),ending:c._thkkd_word(0xa7e660),nameCursor:c._thkkd_word(0xb43046),launched:r.status().launched,local:r.network.localResults,terminal:r.network.terminal,exits:window.__exits?.length??0,dialog:!!document.querySelector('dialog')};});
async function launch(active,room,difficulty,route='rtc',mode=0){
  await Promise.all(active.map((page,seat)=>page.evaluate(async({url,count,difficulty,seat,route,mode,selections})=>{
    const r=__thkkdRuntime;await r.stop();document.querySelector('#error').textContent='';
    if(!window.__realRTC)window.__realRTC=RTCPeerConnection;window.RTCPeerConnection=route==='relay'?undefined:__realRTC;
    if(!r.simulation.testStart)r.simulation.testStart=r.simulation.start.bind(r.simulation);
    r.simulation.start=(...args)=>{r.simulation.testStart(...args);r.simulation.check(r.core._thkkd_test_mp_terminal(difficulty===4?6:5));};
    if(!r.network.testComplete)r.network.testComplete=r.network.onComplete;
    window.__completions=0;window.__exits=[];if(!window.__exitListener){window.__exitListener=true;addEventListener('message',event=>{if(event.data?.event==='exit')__exits.push(event.data);});}
    r.network.onComplete=terminal=>{++__completions;r.network.testComplete(terminal);};
    await r.command({command:'configure',music:'ogg',options:{netplayMode:'lan',netplayUrl:url,netplayPlayer:seat,netplayPlayerCount:count,netplaySeed:54321,netplayDifficulty:difficulty,netplayAdonisMode:mode,netplayInputDelayAuto:true,netplayAllowWebsocketFallback:route==='relay',netplayLoadouts:selections.slice(0,count).map(n=>({character:Math.floor(n/3),shot:n%3}))}});
    await r.command({command:'launch'});
  },{url:room.urls[seat],count:active.length,difficulty,seat,route,mode,selections:room.selections})));
}
async function waitResults(active){
  await Promise.all(active.map(page=>page.waitForFunction(()=>__thkkdRuntime.network.localResults||!__thkkdRuntime.status().launched||document.querySelector('#error').textContent,{timeout:60000,polling:50})));
  return Promise.all(active.map(page=>page.evaluate(async()=>{const r=__thkkdRuntime;return {error:document.querySelector('#error').textContent,exits:__exits,local:r.network.localResults,truncated:!!r.network.truncated,terminal:r.network.terminal,frames:r.simulation.frame,confirmed:r.simulation.confirmedThrough,completions:__completions,digest:await r.network.terminalDigest,recording:[...await r.network.recording.encode('complete')],status:r.network.status(),scene:r.core._thkkd_word(0xa8ce58),ending:r.core._thkkd_word(0xa7e660)};})));
}
async function stopAll(active){
  await Promise.all(active.map(page=>page.evaluate(()=>__thkkdRuntime.command({command:'return-room'})).catch(()=>{})));
  await Promise.all(active.map(page=>page.waitForFunction(()=>!__thkkdRuntime.status().launched&&!__thkkdRuntime.status().stopping,{timeout:30000,polling:50})));
}
async function reachPrompt(page){
  let outer=await word(page,0xa8ce58);const pagesSeen=[];
  if(outer===101){
    const until=Date.now()+60000;
    while(outer===101&&Date.now()<until){pagesSeen.push(await word(page,0xa7e65c));await press(page,'z');outer=await word(page,0xa8ce58);}
    assert.equal(outer,102,'原生结局翻页进入片尾');
    await page.keyboard.down('ControlLeft');
    try{await page.waitForFunction(()=>__thkkdRuntime.core._thkkd_word(0xa8ce58)===16,{timeout:90000,polling:50});}finally{await page.keyboard.up('ControlLeft');}
  }else await page.waitForFunction(()=>__thkkdRuntime.core._thkkd_word(0xa8ce58)===16,{timeout:30000,polling:50});
  await page.waitForFunction(()=>__thkkdRuntime.core._thkkd_word(0xb41215)===3,{timeout:15000,polling:50});
  assert.equal((await state(page)).dialog,false,'保存界面不是游戏外 DOM 弹窗');
  await page.screenshot({path:resolve(output,'native-prompt.png')});
  return {pagesSeen};
}
async function rows(page){return page.evaluate(()=>Array.from({length:13},(_,index)=>__thkkdRuntime.platform.multiplayerReplay.row(index)));}
async function saveNew(page,{failFirst=false}={}){
  await page.focus('canvas');
  await press(page,'z');
  await page.waitForFunction(()=>__thkkdRuntime.core._thkkd_word(0xb41215)===1,{timeout:15000,polling:50});
  const listed=await rows(page);
  await page.screenshot({path:resolve(output,'native-list.png')});
  await press(page,'z');
  await page.waitForFunction(()=>__thkkdRuntime.core._thkkd_word(0xb41215)===2,{timeout:15000,polling:50});
  await page.screenshot({path:resolve(output,'native-name.png')});
  await press(page,'z');
  await press(page,'ArrowLeft');
  if(failFirst){
    await page.evaluate(()=>{const ui=__thkkdRuntime.platform.multiplayerReplay;ui.__beginSave=ui.beginSave;ui.beginSave=()=>false;});
    await press(page,'z');
    await page.waitForFunction(()=>__thkkdRuntime.core._thkkd_word(0xb41215)===2&&__thkkdRuntime.status().launched,{timeout:10000,polling:50});
    assert.equal((await rows(page))[0],'','保存失败不创建空文件');
    await page.evaluate(()=>{const ui=__thkkdRuntime.platform.multiplayerReplay;ui.beginSave=ui.__beginSave;});
  }
  await press(page,'z');
  await page.waitForFunction(()=>!__thkkdRuntime.status().launched&&!__thkkdRuntime.status().stopping&&window.__exits.length,{timeout:30000,polling:50});
  return listed;
}
async function reject(page){
  await page.focus('canvas');await press(page,'x');
  await page.waitForFunction(()=>!__thkkdRuntime.status().launched&&!__thkkdRuntime.status().stopping&&window.__exits.length,{timeout:30000,polling:50});
}
async function inspect(page,path){
  return page.evaluate(async name=>{const r=__thkkdRuntime,{decodeMultiplayerReplay}=await import('./multiplayer-replay.mjs');const bytes=Uint8Array.from((await r.command({command:'read',path:name})).bytes);const replay=await decodeMultiplayerReplay(bytes);return {bytes:bytes.length,version:replay.header.version,ending:replay.header.ending,result:replay.header.result,count:replay.count,players:replay.header.session.count,difficulty:replay.header.session.difficulty,selections:replay.header.session.selections,exit:__exits.at(-1)};},path);
}
try{
  for(let i=0;i<(quick?2:3);i++)pages.push(await host.newPage());
  for(const count of quick?[2]:[2,3])for(const difficulty of endings?[1]:[1,4])for(const mode of quick?[0]:[0,1])for(const route of quick?['rtc']:['rtc','relay']){
    const room=await relay.room(count,difficulty,endings?[0,4,8]:[0,4,8]),active=pages.slice(0,count);
    await launch(active,room,difficulty,route,mode);
    const peers=await waitResults(active);
    for(const peer of peers){assert.equal(peer.error,'');assert.ok(peer.local,JSON.stringify(peer));assert.equal(peer.completions,1);assert.equal(peer.frames,peer.confirmed+1);assert.equal(peer.terminal.kind,difficulty===4?'extra-clear':'ending');assert.equal(peer.digest,peers[0].digest);assert.deepEqual(peer.recording,peers[0].recording);}
    // 额外确认：EX 结束在原始帧内回到标题，收尾后被接回同一保存询问。
    if(difficulty===4){const prompt=await state(active[0]);assert.equal(prompt.outer,16);assert.equal(prompt.submode,3);}
    await stopAll(active);
    report.rows.push({count,difficulty,mode,route,frames:peers[0].frames,digest:peers[0].digest,independentResults:true,completionOnce:true,recordingByteExact:true,nativeResultBoundary:true,returnedToRoom:true,result:'passed'});console.log(JSON.stringify(report.rows.at(-1)));
  }
  if(!endings){
    // 通关结局的原生保存：两名玩家各自翻页与跳过片尾，其中一名在询问处退出，另一名完成新文件保存。
    const active=[await host.newPage(),await host.newPage()],room=await relay.room(2,1,[0,4]);
    await launch(active,room,1,'rtc');const savePeers=await waitResults(active);
    const flows=await Promise.all(active.map(page=>reachPrompt(page)));
    assert.ok(flows[0].pagesSeen.length>2,'结局包含多页原生对话');
    const first=await state(active[0]);assert.equal(first.outer,16);assert.equal(first.submode,3);assert.equal(first.dialog,false);
    const listed=(await rows(active[0]))[0];assert.equal(listed,'','新存档从空列表开始');
    await reject(active[1]);
    await active[0].waitForFunction(()=>__thkkdRuntime.status().launched);
    assert.notEqual(await active[0].evaluate(()=>__thkkdPeerTransport?.disconnected),true,'终局后同伴退出不弹出联机连接窗口');
    await saveNew(active[0],{failFirst:true});
    const saved=await inspect(active[0],'replay/mp-A.thkkdmpr');
    assert.equal(saved.exit.status,'success');assert.equal(saved.version,'0.14');assert.equal(saved.ending,'complete');assert.equal(saved.result,'ending');assert.equal(saved.count,savePeers[0].frames);assert.equal(saved.players,2);assert.equal(saved.difficulty,1);
    const row=await active[0].evaluate(()=>{const ui=__thkkdRuntime.platform.multiplayerReplay;ui.invalidate();return ui.row(0);});
    const fields=row.split('\t');assert.equal(fields[1],'1');assert.equal(fields[3],'2P');assert.equal(fields[4],'R1 M2');assert.equal(fields[5],'Normal');assert.equal(fields[7],'CLEAR');
    report.saveFlow={ending:true,pages:flows[0].pagesSeen.length,nativePrompt:true,nativeList:true,nativeName:true,noDialog:true,otherPlayerExited:true,path:'replay/mp-A.thkkdmpr',version:saved.version,count:saved.count,result:saved.result,listRow:fields.slice(2).join(' '),status:'passed'};console.log(JSON.stringify(report.saveFlow));
    // 终局确认阶段断开：用最后的确认前缀完成本地收尾，仍进入原生结局与保存。
    const truncPages=[await host.newPage(),await host.newPage()],truncRoom=await relay.room(2,1,[0,4]);
    await launch(truncPages,truncRoom,1,'rtc');
    await truncPages[0].evaluate(()=>{const r=__thkkdRuntime,original=r.network.commit.bind(r.network);r.network.commit=function(){if(!this.localResults&&this.terminal){this.finishTruncated();return;}return original();};});
    await truncPages[0].waitForFunction(()=>__thkkdRuntime.network.localResults||!__thkkdRuntime.status().launched,{timeout:60000,polling:50});
    const truncated=await truncPages[0].evaluate(()=>({local:__thkkdRuntime.network.localResults,truncated:__thkkdRuntime.network.truncated,terminal:__thkkdRuntime.network.terminal,confirmed:__thkkdRuntime.simulation.confirmedThrough,ending:__thkkdRuntime.network.saveEnding(),result:__thkkdRuntime.network.saveResult()}));
    assert.equal(truncated.local,true);assert.equal(truncated.truncated,true);assert.equal(truncated.terminal.truncated,true);assert.equal(truncated.ending,'disconnected');assert.equal(truncated.result,'ending');
    await reachPrompt(truncPages[0]);
    await saveNew(truncPages[0]);
    const truncatedFile=await inspect(truncPages[0],'replay/mp-A.thkkdmpr');
    assert.equal(truncatedFile.ending,'disconnected');assert.equal(truncatedFile.result,'ending');assert.equal(truncatedFile.count,truncated.confirmed+1);assert.ok(truncatedFile.count<=truncated.terminal.frame+1);
    const truncatedRow=await truncPages[0].evaluate(()=>{const ui=__thkkdRuntime.platform.multiplayerReplay;ui.invalidate();return ui.row(0);});
    assert.equal(truncatedRow.split('\t')[7],'DISC');
    await stopAll([truncPages[1]]);
    report.truncated={terminatedAt:truncated.terminal.frame,confirmed:truncated.confirmed,savedCount:truncatedFile.count,ending:truncatedFile.ending,nativePrompt:true,result:'passed'};console.log(JSON.stringify(report.truncated));
  }else{
    // 三个角色的结局画面；0号角色完成保存，1/2号角色取消耗时验证取消路径。
    for(const character of [0,1,2]){
      const active=[await host.newPage(),await host.newPage()],room=await relay.room(2,1,[character*3,(character*3+4)%9]);
      await launch(active,room,1,'rtc');await waitResults(active);
      const flows=await Promise.all(active.map(page=>reachPrompt(page)));
      assert.ok(flows[0].pagesSeen.length>2);
      for(const page of active)assert.equal((await state(page)).ending,character*2,'结局按房主角色选择');
      if(character===0){
        await reject(active[1]);await saveNew(active[0]);
        const saved=await inspect(active[0],'replay/mp-A.thkkdmpr');assert.equal(saved.result,'ending');assert.equal(saved.count>0,true);
        report.rows.push({character,pages:flows[0].pagesSeen.length,save:true,result:'passed'});
      }else{
        await Promise.all(active.map(page=>reject(page)));
        report.rows.push({character,pages:flows[0].pagesSeen.length,save:false,result:'passed'});
      }
      console.log(JSON.stringify(report.rows.at(-1)));
    }
  }
  assert.deepEqual(host.errors,[]);report.result='passed';
}catch(error){report.result='failed';report.error=String(error.stack||error);console.error(error);process.exitCode=1;report.states=await Promise.all(pages.map(page=>page.evaluate(()=>({frame:__thkkdRuntime.simulation.frame,error:document.querySelector('#error').textContent,status:__thkkdRuntime.network.status(),terminal:__thkkdRuntime.network.terminal,exits:window.__exits})).catch(error=>String(error))));}
finally{report.errors=host.errors;report.relayLog=relay.log();writeFileSync(resolve(output,'result.json'),JSON.stringify(report,null,2)+'\n');await host.close();await relay.close();}
