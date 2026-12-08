import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createReadStream,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve,sep,extname} from 'node:path';
import {createRequire} from 'node:module';
import puppeteer from '../../../launcher/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js';
import {authoredSourcesPlugin} from '../../../launcher/lib/authored-source-resolution.mjs';
import {localRelay} from './support/local-relay.mjs';
import {decodeMultiplayerReplay} from '../web/multiplayer-replay.mjs';
const require=createRequire(new URL('../../../launcher/package.json',import.meta.url)),{build}=require('esbuild');
const parameters=Object.fromEntries(process.argv.slice(2).filter(value=>value.includes('=')).map(value=>{const at=value.indexOf('=');return [value.slice(2,at),value.slice(at+1)];}));
const flags=new Set(process.argv.slice(2).filter(value=>!value.includes('='))),playerCount=flags.has('--three')?3:2,withSpectator=flags.has('--spectator'),route=flags.has('--relay')?'relay':'rtc';
const site=resolve(parameters.site||'ports/thkkd-mp/build/site-spectator-ui-20261127'),output=resolve(parameters.output||'ports/thkkd-mp/build/launcher-room'+(flags.size?'-'+[...flags].map(v=>v.slice(2)).join('-'):''));mkdirSync(output,{recursive:true});
const seed=await build({stdin:{contents:"export {thkkdPackage} from './src/launcher/thkkd-original.mjs';export {installPackageFromAcquisition} from './package/package-installer.mjs';export {readCurrentPackageGeneration} from './package/package-store.mjs';",resolveDir:resolve('launcher')},bundle:true,format:'esm',platform:'browser',write:false,plugins:[authoredSourcesPlugin(resolve('launcher'))],logLevel:'silent'});
const server=createServer((request,response)=>{
  const path=decodeURIComponent(new URL(request.url,'http://localhost').pathname);response.setHeader('Cross-Origin-Opener-Policy','same-origin');response.setHeader('Cross-Origin-Embedder-Policy','require-corp');
  if(path==='/__fixture/store.mjs'){response.setHeader('Content-Type','text/javascript');response.end(seed.outputFiles[0].text);return;}
  const dataFixture=resolve(parameters.data||'ports/thkkd/build/web-content/thkkd.data');
  const file=path==='/__fixture/data'?dataFixture:resolve(site,'.'+path+(path.endsWith('/')?'index.html':''));
  if(path!=='/__fixture/data'&&!file.startsWith(site+sep)){response.writeHead(404);response.end();return;}
  if(['/host-manifest.json','/site-manifest.json'].includes(path)){const manifest=JSON.parse(readFileSync(file,'utf8'));manifest.shared.netplayRelay=`ws://127.0.0.1:${relay.port}/`;response.setHeader('Content-Type','application/json');response.end(JSON.stringify(manifest));return;}
  response.setHeader('Content-Type',({'.js':'text/javascript','.mjs':'text/javascript','.json':'application/json','.html':'text/html','.css':'text/css','.wasm':'application/wasm','.svg':'image/svg+xml','.woff2':'font/woff2','.png':'image/png','.jpg':'image/jpeg'})[extname(file)]||'application/octet-stream');const stream=createReadStream(file);stream.on('error',()=>{response.statusCode=404;response.end();});stream.pipe(response);
});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const url=`http://127.0.0.1:${server.address().port}/`,relay=await localRelay({port:Number(parameters['relay-port']||18175),...(parameters['relay-script']?{entry:resolve(parameters['relay-script'])}:{}),...(parameters['relay-node']?{node:resolve(parameters['relay-node'])}:{})}),browser=await puppeteer.launch({executablePath:process.env.CHROME_PATH||'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true,protocolTimeout:300000,args:['--mute-audio','--disable-background-timer-throttling','--disable-renderer-backgrounding',...(flags.has('--allow-autoplay')?['--autoplay-policy=no-user-gesture-required']:[])],defaultViewport:{width:1280,height:900}}),pages=[],observers=[],errors=[];
const report={category:'T05/T07/T08/T12/T16/T17/T18',playerCount,route,withSpectator,scope:'正式站点房间控件、复用已转换本地 DATA、原生暂停返回与再次开局',runtime:JSON.parse(readFileSync('ports/thkkd-mp/runtime/manifest.json','utf8')),steps:[]};
const step=async(label,action)=>{report.phase=label;console.log(JSON.stringify({phase:label}));const result=await action();report.steps.push(label);return result;};
const click=async(page,selector)=>{await page.waitForSelector(selector,{visible:true,timeout:60000});await page.waitForFunction(selector=>{const node=document.querySelector(selector);if(!node||node.disabled||node.closest('[inert]'))return false;const box=node.getBoundingClientRect(),hit=document.elementFromPoint(box.x+box.width/2,box.y+box.height/2);return !!hit&&node.contains(hit);},{timeout:60000},selector);await page.click(selector);};
const runtime=page=>page.frames().find(frame=>frame.url().includes('thkkd.html'));
const waitGame=async(active,test,timeout=30000)=>{const until=Date.now()+timeout;for(;;){const rows=await Promise.all(active.map(page=>runtime(page).evaluate(()=>{const c=__thkkdRuntime.core;return {scene:c._thkkd_word(0xa8ce58),submode:c._thkkd_word(0xb41215),launched:__thkkdRuntime.status().launched};})));if(rows.every(test))return rows;if(Date.now()>until)throw Error('游戏状态等待超时 '+JSON.stringify(rows));await new Promise(resolve=>setTimeout(resolve,100));}};
try{
  let roomCode;
  for(let seat=0;seat<playerCount;seat++){
    const context=await browser.createBrowserContext(),page=await context.newPage();pages.push(page);page.on('pageerror',error=>errors.push({seat,error:error.message}));page.on('dialog',dialog=>dialog.accept());
    await page.evaluateOnNewDocument(route=>{if(!/^https?:$/.test(location.protocol))return;if(route==='relay')Object.defineProperty(window,'RTCPeerConnection',{value:undefined,configurable:true});localStorage.setItem('eagler-touhou-first-use-notice-seen-v1','1');window.__roomEvents=[];addEventListener('message',event=>{if(event.source===document.querySelector('#gameFrame')?.contentWindow&&event.data?.protocol==='eagler-touhou/1')__roomEvents.push(event.data);});},route);
    await page.setBypassCSP(true);await page.goto(url,{waitUntil:'networkidle0'});
    await step(`P${seat+1}安装已转换资源`,()=>page.evaluate(async()=>{const api=await import('/__fixture/store.mjs'),data=await(await fetch('/__fixture/data')).blob(),{descriptor,payloads}=await api.thkkdPackage(data);const installed=await api.installPackageFromAcquisition({descriptor,desiredFileIds:[...payloads.keys()],source:'local',reuseCurrent:false,acquire:async id=>payloads.get(id)});localStorage.setItem('thkkd-test-resource-generation',installed.generation.id);}));
    await page.goto(new URL('lobby.html?test=1',url).href,{waitUntil:'networkidle0'});
    await step(`P${seat+1}进入海恵堂房间`,async()=>{
      await click(page,seat?'#codeButton':'#createButton');await page.select('#gameSelect','thkkdmp');
      if(!seat){await page.select('#capacitySelect',String(playerCount));await page.select('#difficultySelect','1');await page.select('#visibilitySelect','private');}else await page.type('#roomCodeInput',roomCode);
      await click(page,'#submitRoom');await page.waitForSelector('#mpRoomCode',{visible:true,timeout:60000});roomCode=await page.$eval('#mpRoomCode',node=>node.textContent.trim());
      await page.waitForFunction(seat=>{const me=document.querySelector(`[data-mp-seat-me="${seat}"]`),button=document.querySelector(`[data-mp-seat-drop="${seat}"] button`);return me?.hidden===false||button&&!button.disabled;},{timeout:60000},seat);
      await page.evaluate(seat=>{if(document.querySelector(`[data-mp-seat-me="${seat}"]`)?.hidden!==false)document.querySelector(`[data-mp-seat-drop="${seat}"] button`)?.click();},seat);
      await page.waitForFunction(seat=>document.querySelector(`[data-mp-seat-me="${seat}"]`)?.hidden===false,{timeout:60000},seat);
    });
  }
  report.room=roomCode;
  if(flags.has('--delay')){await click(pages[0],'#roomWorkspaceTab-game');if(await pages[0].$eval('#mpRollbackToggle',node=>node.getAttribute('aria-checked'))==='true')await click(pages[0],'#mpRollbackToggle');await pages[0].waitForFunction(()=>document.querySelector('#mpRollbackToggle')?.getAttribute('aria-checked')==='false');await click(pages[0],'#roomWorkspaceTab-chat');}
  const start=async label=>step(label,async()=>{
    for(const page of pages){await page.waitForFunction(()=>document.querySelector('#mpReady')&&!document.querySelector('#mpReady').disabled,{timeout:120000});if(await page.$eval('#mpReady',node=>node.getAttribute('aria-pressed'))!=='true')await click(page,'#mpReady');}
    await pages[0].waitForFunction(()=>!document.querySelector('#mpStartGame')?.disabled,{timeout:60000});await click(pages[0],'#mpStartGame');
    await Promise.all(pages.map(page=>page.waitForFunction(()=>document.querySelector('#gameFrame')?.contentWindow?.__thkkdRuntime?.network.started,{timeout:120000})));
    for(const page of pages)await runtime(page).evaluate(()=>{const n=__thkkdRuntime.network;n.testAdvance=n.advance.bind(n);n.advance=sample=>n.testAdvance(sample,{limit:900});});
    await Promise.all(pages.map(page=>page.waitForFunction(()=>document.querySelector('#gameFrame')?.contentWindow?.__thkkdRuntime?.simulation.confirmedThrough>=179,{timeout:60000})));
    await new Promise(resolve=>setTimeout(resolve,400));
    report.netplayDiagnostics=await Promise.all(pages.map(page=>runtime(page).evaluate(()=>({active:__eaglerNetplayLanActive,frame:__eaglerNetplayLanFrame,confirmed:__eaglerNetplayLanConfirmed,resimulated:__eaglerNetplayLanResimulated,repairs:__eaglerNetplayInputRepairs,sent:__eaglerNetplayPacketsSent,received:__eaglerNetplayPacketsReceived,pacing:__eaglerNetplayLanPacingScale,channelError:__eaglerNetplayChannelError,delay:__eaglerNetplayInputDelayFrames}))));
    for(const row of report.netplayDiagnostics){assert.equal(row.active,true);assert.ok(Number.isInteger(row.frame)&&row.frame>0);assert.ok(Number.isInteger(row.sent)&&row.sent>0);assert.ok(Number.isInteger(row.received)&&row.received>0);assert.ok(Number.isFinite(row.pacing)&&row.pacing>0);assert.equal(row.channelError,'');}
  });
  await start('正式房间同步开局');
  report.first=await Promise.all(pages.map(page=>runtime(page).evaluate(()=>{const r=__thkkdRuntime;return {options:r.network.options,status:r.network.status(),local:r.network.local,saveRoot:'/savesthkkd-multiplayer'};})));
  for(const [seat,row]of report.first.entries()){assert.equal(row.local,seat);assert.equal(row.options.count,playerCount);assert.equal(row.status.route,route);assert.equal(row.status.mode,flags.has('--delay')?1:0);}
  for(const [seat,page]of pages.entries()){await runtime(page).focus('canvas');await page.keyboard.down('z');await new Promise(resolve=>setTimeout(resolve,160));await page.keyboard.up('z');await page.screenshot({path:resolve(output,`room-player-${seat}.png`)});}
  await Promise.all(pages.map(page=>page.waitForFunction(()=>document.querySelector('#gameFrame')?.contentWindow?.__thkkdRuntime?.simulation.confirmedThrough===899,{timeout:60000})));
  const states=await Promise.all(pages.map(page=>runtime(page).evaluate(async()=>({digest:await __thkkdRuntime.simulation.digest(),inputs:__thkkdRuntime.simulation.confirmedInputs}))));for(const state of states){assert.equal(states[0].digest,state.digest);assert.deepEqual(states[0].inputs,state.inputs);}for(let i=0;i<playerCount;++i)assert.ok(states[0].inputs.some(row=>row[i]&16),'真实键盘进入各席位');
  if(flags.has('--recovery')){
    const attach=async page=>page.evaluateOnNewDocument(()=>{
      if(!/^https?:$/.test(location.protocol))return;
      window.__roomEvents=[];
      addEventListener('message',event=>{if(event.source===document.querySelector('#gameFrame')?.contentWindow&&event.data?.protocol==='eagler-touhou/1')__roomEvents.push(event.data);});
      const timer=setInterval(()=>{const r=globalThis.__thkkdRuntime;if(!r?.network)return;clearInterval(timer);const connect=r.network.connect.bind(r.network);r.network.connect=async(...args)=>{await connect(...args);const viewer=r.network.spectator;if(viewer){const restore=viewer.restore.bind(viewer);viewer.restore=(bytes,frame)=>{window.__initialComparison={expected:r.network.options,actual:JSON.parse(new TextDecoder().decode(bytes)).session};return restore(bytes,frame);};}};},10);
      localStorage.setItem('eagler-touhou-first-use-notice-seen-v1','1');
    });
    const service=async(page,action)=>page.evaluate(action=>{
      let fiber=document.querySelector('#mpRoomCode')?.[Object.keys(document.querySelector('#mpRoomCode')||{}).find(k=>k.startsWith('__reactFiber$'))];
      while(fiber){const p=fiber.memoizedProps;if(p?.service?.getSnapshot&&p.service.getSnapshot().product==='thkkdmp'){if(action==='spectate')p.service.spectate();if(action==='import-start'){p.service.cancelPreparation();p.service.setImporting(true);}if(action==='import-end')p.service.setImporting(false);return p.service.getSnapshot();}fiber=fiber.return;}throw Error('Missing room service');
    },action);
    const install=page=>page.evaluate(async()=>{const api=await import('/__fixture/store.mjs'),data=await(await fetch('/__fixture/data')).blob(),{descriptor,payloads}=await api.thkkdPackage(data);await api.installPackageFromAcquisition({descriptor,desiredFileIds:[...payloads.keys()],source:'local',reuseCurrent:false,acquire:async id=>payloads.get(id)});});
    const observe=page=>page.evaluate(()=>{const w=document.querySelector('#gameFrame')?.contentWindow,r=w?.__thkkdRuntime;return {events:__roomEvents,initial:w?.__initialComparison,ready:r?.network.spectator?.ready,error:w?.document.querySelector('#error')?.textContent,options:r?.network.options,frame:r?.simulation.frame,text:document.body.innerText};});
    const viewing=async(page,label)=>{const until=Date.now()+60000;while(Date.now()<until){const row=await observe(page);if(row.ready&&row.frame>0)return row;if(row.error||row.events?.some(e=>e.event==='error'||e.event==='exit'&&e.status==='failure'))throw Error(label+' '+JSON.stringify(row));await new Promise(resolve=>setTimeout(resolve,100));}throw Error(label+' '+JSON.stringify(await observe(page)));};
    if(!flags.has('--player-only')){
    const context=await browser.createBrowserContext(),late=await context.newPage();observers.push(late);await attach(late);await late.setBypassCSP(true);await late.goto(new URL('lobby.html?test=1',url).href,{waitUntil:'networkidle0'});
    await step('无资源观众先入房后安装资源',async()=>{
      await click(late,'#codeButton');await late.select('#gameSelect','thkkdmp');await late.type('#roomCodeInput',roomCode);await click(late,'#submitRoom');await late.waitForSelector('#mpRoomCode',{visible:true,timeout:60000});
      await late.waitForFunction(()=>document.body.innerText.includes('仅限导入'),{timeout:60000});
      report.beforeImport=await service(late);await service(late,'import-start');await install(late);await service(late,'import-end');report.lateImport=await viewing(late,'late import spectator');
    });
    await context.close();
    }
    await step('玩家掉线超过宽限后刷新自动恢复角色',async()=>{
      const phone=pages[1],location=phone.url();await attach(phone);await phone.goto('about:blank');await new Promise(resolve=>setTimeout(resolve,Number(parameters['offline-ms']||14000)));await phone.goto(location,{waitUntil:'networkidle0'});await phone.waitForSelector('#mpRoomCode',{visible:true,timeout:60000});
      report.restored=await service(phone);
      if(report.restored.seat!=null){assert.equal(report.restored.seat,1);assert.equal(report.restored.spectatorRequested,false);return;}
      if(flags.has('--manual-recovery'))await service(phone,'spectate');report.recovered=await viewing(phone,'returning player spectator');
      assert.equal(await runtime(pages[0]).evaluate(()=>__thkkdRuntime.network.finishSpectators()),true);
      await phone.waitForFunction(()=>document.querySelector('#gameFrame')?.contentWindow?.__thkkdRuntime?.network.spectator?.status().ended,{timeout:30000});
      const frame=runtime(phone);await frame.evaluate(async()=>{const r=__thkkdRuntime,run=JSON.parse(r.core.UTF8ToString(r.core._thkkd_sv_state())).run;await r.command({command:'spectator-playback',run,action:'pause'});await r.command({command:'spectator-playback',run,action:'seek',frame:900});});
      await phone.waitForFunction(()=>{const s=document.querySelector('#gameFrame')?.contentWindow?.__thkkdRuntime?.network.spectator?.status();return s?.position===900&&!s.seeking;},{timeout:30000});
      report.recovered.digest=await frame.evaluate(()=>__thkkdRuntime.simulation.digest());assert.equal(report.recovered.digest,states[0].digest);
    });
  }
  if(!flags.has('--recovery')){
  let viewer,terminalRecording,returnRecordings;
  if(withSpectator)await step('完整旁观入口与时间轴',async()=>{
    const context=await browser.createBrowserContext();viewer=await context.newPage();observers.push(viewer);viewer.on('pageerror',error=>errors.push({seat:'spectator',error:error.message}));await viewer.evaluateOnNewDocument(()=>{localStorage.setItem('eagler-touhou-first-use-notice-seen-v1','1');window.__roomEvents=[];window.__viewerClicks=[];window.__viewerWire=[];const send=WebSocket.prototype.send;WebSocket.prototype.send=function(data){if(typeof data==='string')try{__viewerWire.push(JSON.parse(data));}catch{}return send.call(this,data);};addEventListener('click',event=>__viewerClicks.push({id:event.target?.closest('button')?.id,time:performance.now()}),true);addEventListener('message',event=>{if(event.source===document.querySelector('#gameFrame')?.contentWindow&&event.data?.protocol==='eagler-touhou/1')__roomEvents.push(event.data);});});await viewer.setBypassCSP(true);await viewer.goto(url,{waitUntil:'networkidle0'});
    await viewer.evaluate(async()=>{const api=await import('/__fixture/store.mjs'),data=await(await fetch('/__fixture/data')).blob(),{descriptor,payloads}=await api.thkkdPackage(data);await api.installPackageFromAcquisition({descriptor,desiredFileIds:[...payloads.keys()],source:'local',reuseCurrent:false,acquire:async id=>payloads.get(id)});});
    await viewer.goto(new URL('lobby.html?test=1',url).href,{waitUntil:'networkidle0'});await click(viewer,'#codeButton');await viewer.select('#gameSelect','thkkdmp');await viewer.type('#roomCodeInput',roomCode);await click(viewer,'#submitRoom');
    await viewer.waitForFunction(()=>document.querySelector('#gameFrame')?.contentWindow?.__thkkdRuntime?.network.spectator?.status().position>0,{timeout:60000});
    for(const page of pages)await runtime(page).evaluate(()=>{const n=__thkkdRuntime.network;n.advance=n.testAdvance;});
    await click(viewer,'#cooperativeSpectatorPause');await viewer.waitForFunction(()=>document.querySelector('#gameFrame').contentWindow.__thkkdRuntime.network.spectator.status().paused);
    await viewer.focus('#cooperativeSpectatorSeek');await viewer.keyboard.press('Home');await viewer.waitForFunction(()=>document.querySelector('#gameFrame').contentWindow.__thkkdRuntime.network.spectator.status().position===0,{timeout:30000});await click(viewer,'#cooperativeSpectatorLive');await viewer.waitForFunction(()=>document.querySelector('#gameFrame').contentWindow.__thkkdRuntime.network.spectator.status().following&&!document.querySelector('#gameFrame').contentWindow.__thkkdRuntime.network.spectator.status().seeking&&!document.querySelector('#gameFrame').contentWindow.__thkkdRuntime.network.spectator.status().paused,{timeout:30000});await viewer.screenshot({path:resolve(output,'spectator-timeline.png')});
  });
  await step('原生暂停菜单同步返回',async()=>{
    for(const page of pages)await runtime(page).evaluate(()=>{const n=__thkkdRuntime.network;n.advance=n.testAdvance;});
    await runtime(pages[0]).focus('canvas');for(const key of ['Escape','ArrowDown','z']){await pages[0].keyboard.press(key,{delay:100});await new Promise(resolve=>setTimeout(resolve,150));}
    console.log(JSON.stringify({nativePrompt:await waitGame(pages,row=>row.scene===16)}));
    terminalRecording=await runtime(pages[0]).evaluate(async()=>[...await __thkkdRuntime.network.recording.encode('complete')]);
    returnRecordings=await Promise.all(pages.map(page=>runtime(page).evaluate(async()=>[...await __thkkdRuntime.network.recording.encode('stopped')])));
    const press=async(page,key)=>{await page.keyboard.press(key,{delay:120});await new Promise(resolve=>setTimeout(resolve,120));};
    // 暂停与保存是共享状态；两端可能已经一起进入列表，按当前子模式补齐而不是重复确认。
    for(const page of pages){
      const frame=runtime(page);await frame.focus('canvas');
      let submode=await frame.evaluate(()=>__thkkdRuntime.core._thkkd_word(0xb41215));
      if(submode===3){await press(page,'z');await waitGame([page],row=>row.submode===1,15000);submode=1;}
      if(submode===1){await press(page,'z');await waitGame([page],row=>row.submode===2,15000);}
      await press(page,'z');await press(page,'ArrowLeft');await press(page,'z');
    }
    await Promise.all(pages.map(page=>page.waitForFunction(()=>__roomEvents.some(event=>event.event==='room-menu'||event.event==='exit'&&event.status==='success')&&document.querySelector('#mpReady')&&!document.querySelector('#mpReady').disabled,{timeout:30000})));
    for(const page of pages)assert.equal(await page.$eval('#mpRoomCode',node=>node.textContent.trim()),roomCode);
  });
  if(viewer)await step('旁观尾帧与保存按钮',async()=>{
    await viewer.waitForFunction(()=>{const s=document.querySelector('#gameFrame')?.contentWindow?.__thkkdRuntime?.network.spectator?.status();return s?.ended&&s.position===s.received;},{timeout:45000});const vf=runtime(viewer);await vf.evaluate(()=>{const button=[...document.querySelectorAll('button')].find(b=>b.textContent==='保存完整录像');if(!button)throw Error('旁观保存按钮缺失');button.click();});
    await viewer.waitForFunction(()=>document.querySelector('#gameFrame')?.contentWindow?.document.querySelector('button[title="已保存至多人录像列表"]'),{timeout:30000});
    const saved=async page=>runtime(page).evaluate(async()=>{const r=__thkkdRuntime,path=(await r.command({command:'list'})).files.find(f=>f.path.endsWith('.thkkdmpr')).path;return (await r.command({command:'read',path})).bytes;});const observed=await saved(viewer);assert.deepEqual(observed,terminalRecording);report.spectator={timeline:true,paused:true,seeked:true,returnedLive:true,fullTail:true,savedByteExact:true,bytes:observed.length};await viewer.browserContext().close();
  });
  await start('同一房间再次开局');
  report.resourceReused=await Promise.all(pages.map(page=>page.evaluate(async()=>{const api=await import('/__fixture/store.mjs');return (await api.readCurrentPackageGeneration('thkkd')).generation.id===localStorage.getItem('thkkd-test-resource-generation');})));assert.ok(report.resourceReused.every(Boolean));
  report.saved=await Promise.all(pages.map(page=>runtime(page).evaluate(async()=>{const r=__thkkdRuntime,files=(await r.command({command:'list'})).files;return files.filter(file=>file.path.endsWith('.thkkdmpr'));})));assert.ok(report.saved.every(files=>files.length===1));for(const [index,page]of pages.entries()){const bytes=await runtime(page).evaluate(async path=>(await __thkkdRuntime.command({command:'read',path})).bytes,report.saved[index][0].path);const savedReplay=await decodeMultiplayerReplay(Uint8Array.from(bytes)),expectedReplay=await decodeMultiplayerReplay(Uint8Array.from(returnRecordings[index]));console.log(JSON.stringify({saved:{index,bytes:bytes.length,count:savedReplay.count,ending:savedReplay.header.ending,result:savedReplay.header.result},expected:{bytes:returnRecordings[index].length,count:expectedReplay.count,ending:expectedReplay.header.ending,result:expectedReplay.header.result}}));assert.equal(savedReplay.count,expectedReplay.count);assert.deepEqual(savedReplay.inputs,expectedReplay.inputs,'再次开局后仍可读取原生保存的确认输入');}
  if(flags.has('--disconnect'))await step('中途断开显示联机连接窗口',async()=>{
    await pages[1].waitForFunction(()=>document.querySelector('#gameFrame')?.contentWindow?.__thkkdRuntime?.simulation.confirmedThrough>=179,{timeout:60000});
    await runtime(pages[0]).evaluate(()=>__thkkdRuntime.stop());
    await pages[1].waitForFunction(()=>{const w=document.querySelector('#gameFrame')?.contentWindow,t=document.querySelector('#netplayConnectionWindow');return w?.__thkkdRuntime?.status().launched&&w.__thkkdPeerTransport?.disconnected===true&&t&&!t.hidden&&(document.querySelector('#netplayConnectionTitle')?.textContent||'').includes('联机连接已断开');},{timeout:30000});
    const before=await pages[1].evaluate(()=>document.querySelector('#gameFrame').contentWindow.__thkkdRuntime.simulation.frame);
    await new Promise(resolve=>setTimeout(resolve,700));
    assert.equal(await pages[1].evaluate(()=>document.querySelector('#gameFrame').contentWindow.__thkkdRuntime.simulation.frame),before,'断线后游戏画面保持暂停');
    const files=await runtime(pages[1]).evaluate(async()=>(await __thkkdRuntime.command({command:'list'})).files.filter(file=>file.path.endsWith('.thkkdmpr')));
    assert.equal(files.length,1,'正常推进中同伴退出不会自动生成录像');
    await pages[1].screenshot({path:resolve(output,'disconnect-window.png')});
    const button=await pages[1].$('#netplayConnectionReturn');assert.ok(button,'联机连接窗口提供返回房间按钮');await button.click();
    await pages[1].waitForFunction(()=>document.querySelector('#mpReady')&&!document.querySelector('#mpReady').disabled,{timeout:30000});
    report.disconnectWindow={title:'联机连接已断开',frozen:true,returnedToRoom:true,noErrorToast:await pages[1].evaluate(()=>!document.querySelector('#toastText')?.textContent)};console.log(JSON.stringify(report.disconnectWindow));
  });
  }
  assert.deepEqual(errors,[]);report.result='passed';console.log(JSON.stringify({result:report.result,steps:report.steps,resourceReused:report.resourceReused}));
}catch(error){report.result='failed';report.error=String(error.stack||error);console.error(error);process.exitCode=1;report.pages=await Promise.all([...pages,...observers].filter(page=>!page.isClosed()).map(async(page,i)=>{await page.screenshot({path:resolve(output,`failure-${i}.png`)}).catch(()=>{});return page.evaluate(()=>({url:location.href,text:document.body.innerText,events:window.__roomEvents,clicks:window.__viewerClicks,wire:window.__viewerWire,role:(()=>{const button=document.querySelector('#mpSpectatorPreviewJoin');let fiber=button?.[Object.keys(button).find(k=>k.startsWith('__reactFiber$'))];while(fiber){const props=fiber.memoizedProps;if(props?.state?.spectatorRequested!==undefined)return props.state;fiber=fiber.return;}return null;})()})).catch(()=>null);}));}
finally{report.errors=errors;report.relayLog=relay.log();writeFileSync(resolve(output,'result.json'),JSON.stringify(report,null,2)+'\n');await browser.close();await relay.close();await new Promise(resolve=>server.close(resolve));}
