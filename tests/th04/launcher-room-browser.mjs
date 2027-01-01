import {tmpdir} from 'node:os';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {findChromiumExecutable} from '../../launcher/lib/chromium-executable.mjs';
const require=createRequire(new URL('../../launcher/package.json',import.meta.url)),puppeteer=require('puppeteer-core');
const base=process.env.PC98_LAUNCHER_URL||'http://127.0.0.1:18340/';
const out=resolve(process.env.PC98_TEST_OUTPUT_DIR||tmpdir(),'th04/launcher-room');await mkdir(out,{recursive:true});
const browser=await puppeteer.launch({executablePath:await findChromiumExecutable(),headless:true,args:['--enable-unsafe-swiftshader','--autoplay-policy=no-user-gesture-required','--disable-background-timer-throttling','--disable-renderer-backgrounding']});
const pages=[],errors=[],events=[[],[]],touchTest=process.env.PC98_TEST_TOUCH==='1';
async function navigate(page,url){
  await page.goto(url);await page.waitForFunction(()=>/lobby\.html/.test(location.pathname)?!document.documentElement.hasAttribute('data-lobby-boot'):window.__eaglerBoot?.done===true,{timeout:45000});
  await page.evaluate(()=>document.querySelector('#firstUseNoticeDialog')?.close());
}
async function open(seat,url){
  const context=await browser.createBrowserContext(),page=await context.newPage();pages.push(page);await page.setViewport(touchTest?{width:960,height:600,hasTouch:true,isMobile:true}:{width:1400,height:900});
  if(touchTest)await page.evaluateOnNewDocument(game=>{localStorage.setItem('eagler-touch-help-seen-v8','1');localStorage.setItem('eagler-touhou-game-options-v1-'+game,JSON.stringify({options:{touchEnabled:true,touchMovementMode:'touch'}}));HTMLElement.prototype.requestFullscreen=()=>Promise.reject(new Error('Fullscreen requires a user gesture'));},'th04');
  page.on('pageerror',e=>errors.push(e.message));
  await page.exposeFunction('recordRuntimeEvent',m=>events[seat].push(m));
  await page.evaluateOnNewDocument(()=>{addEventListener('message',e=>{if(e.data?.protocol==='eagler-touhou/1')window.recordRuntimeEvent(e.data);});});
  await navigate(page,url);return page;
}
async function installRoomGame(page){
  const install='.game-install-dialog [data-install-action="download"]:enabled';
  await page.waitForSelector(install,{visible:true});
  await page.evaluate(()=>document.querySelector('.game-install-dialog .install-resource-music [aria-checked="true"]')?.click());
  await page.click(install);
  await page.waitForSelector('.game-install-dialog',{hidden:true});
  await wait(()=>page.evaluate(()=>!document.querySelector('#mpRoomResourceCancel:not([hidden])')),'main room install');
}
async function wait(check,label,ms=120000){const until=Date.now()+ms;let lastLog=0;while(Date.now()<until){
  for(const page of pages)await page.evaluate(()=>{document.querySelector('#decisionDialog[open] #decisionConfirm')?.click();document.querySelector('#touchHelpClose')?.click();});
  if(await check())return;
  if(Date.now()-lastLog>10000){console.log(label,await Promise.all(pages.map(page=>page.evaluate(()=>({status:document.querySelector('#mpRoomResourceLabel')?.textContent,ready:document.querySelector('#mpReady')?.disabled})))));lastLog=Date.now();}
  await new Promise(r=>setTimeout(r,200));
}throw Error(label+' timeout');}
// Drop one game input after transport ordering. Leave heartbeats, later
// inputs and the rest of every repair tail intact.
async function checkInputWait(frame) {
  const launch = events[0].findLast(e => e.command === 'launch');
  assert.equal(launch.netplayWaitOnInputLoss, true);
  const notices = () => events[0].filter(e => e.event === 'runtime-info' &&
    e.launchSerial === launch.launchSerial && typeof e.netplayInputWaiting === 'boolean');
  await frame.waitForFunction(async () => {
    const {managedAPI} = await import('./netplay/room.js');
    return managedAPI.health().gameFrame > 0;
  }, {timeout:90000});
  await frame.evaluate(async () => {
    const {managedAPI} = await import('./netplay/room.js');
    const {frame, confirmed} = managedAPI.health();
    const channel = window.__th04PeerTransport.peers.get(1).channel;
    const receive = channel.onmessage, gap = Math.max(frame, confirmed) + 24;
    const gate = window.inputWaitTest = {gap, start:performance.now(), tails:0, beats:0, managedAPI,
      release() { channel.onmessage = receive; }};
    channel.onmessage = event => {
      const row = JSON.parse(event.data);
      if (row.type === 'input' && row.frame === gap) return;
      if (row.type === 'input-tail' && row.inputs.some(([at]) => at === gap)) {
        gate.tails++;
        row.inputs = row.inputs.filter(([at]) => at !== gap);
        return receive({data:JSON.stringify(row)});
      }
      if (row.type === 'heartbeat') gate.beats++;
      receive(event);
    };
  });
  try {
    await wait(() => notices().length > 0, 'TH04 missing input notice', 45000);
    const state = await frame.evaluate(() => {
      const {gap, tails, beats, start, managedAPI} = window.inputWaitTest;
      const {running, confirmed} = managedAPI.health();
      return {gap, tails, beats, elapsed:performance.now() - start, running, confirmed};
    });
    assert(state.running && state.confirmed === state.gap && state.elapsed >= 15000);
    assert(state.tails > 0 && state.beats > 0);
    assert.deepEqual(notices().map(e => e.netplayInputWaiting), [true]);
  } finally {
    await frame.evaluate(() => window.inputWaitTest.release());
  }
  await frame.waitForFunction(() => {
    const {gap, managedAPI} = window.inputWaitTest;
    return managedAPI.health().confirmed > gap + 10;
  }, {timeout:15000});
  await wait(() => notices().length >= 2, 'TH04 input resumed', 5000);
  assert.deepEqual(notices().map(e => e.netplayInputWaiting), [true, false]);
  await frame.evaluate(() => { delete window.inputWaitTest; });
}
try{
  for(const round of ['check','match-1','match-2']){
  for(const list of events)list.length=0;
  const host=pages[0]??await open(0,base+'lobby.html?test=th04');
  if(round!=='match-2'){
  if(round!=='check')await navigate(host,base+'lobby.html?test=th04');
  await host.waitForFunction(()=>document.querySelector('#createButton')?.disabled===false);await host.click('#createButton');
  await host.waitForSelector('#roomDialog[open]');await host.select('#gameSelect','th04mp');await host.click('#submitRoom');
  await host.waitForSelector('#mpRoomCode',{timeout:45000});const code=await host.$eval('#mpRoomCode',e=>e.textContent);
  console.log('Created through main lobby',code);
  if(round==='check')await installRoomGame(host);
  const joinUrl=base+'?'+new URLSearchParams({game:'th04mp',mpRoom:code,lobbyAction:'join',test:'th04'});
  const guest=pages[1]??await open(1,joinUrl);if(round!=='check')await navigate(guest,joinUrl);
  await guest.waitForSelector('#mpSeatStage',{timeout:45000});
  if(round==='check')await installRoomGame(guest);
  for(const [seat,page] of pages.entries()){
    const join=await page.$('[data-mp-seat-drop="'+seat+'"] button');
    if(join&&await join.evaluate(e=>!e.closest('[hidden]')&&!e.disabled))await join.click();
  }
  }
  await wait(async()=>{const e=events.flat().filter(e=>e.event==='error');if(e.length)throw Error(JSON.stringify(e));return(await Promise.all(pages.map(page=>page.evaluate(()=>document.querySelector('#mpReady')?.disabled===false)))).every(Boolean);},'main room preparation');
  const challenge=round==='match-2';
  await host.click('#roomWorkspaceTab-game');
  await host.waitForSelector('#mpRoomChallengeToggle:enabled',{visible:true});
  assert.equal(await host.$eval('#mpRoomChallengeToggle',e=>e.getAttribute('aria-checked')),'false');
  for(const enabled of round==='check'?[false,true,false]:[challenge]){
    if(await host.$eval('#mpRoomChallengeToggle',e=>e.getAttribute('aria-checked'))!==String(enabled))
      await host.click('#mpRoomChallengeToggle');
    await wait(async()=>(await Promise.all(pages.map(page=>page.$eval('#mpRoomChallengeToggle',
      (button,value)=>button.getAttribute('aria-checked')===String(value)&&!document.querySelector('#mpReady').disabled,enabled)))).every(Boolean),'shared TH04 challenge setting');
    for(const field of ['#mpPc98InitialSpares','#mpPc98InitialBombs'])
      assert.equal(await host.$eval(field,e=>e.disabled),enabled);
    assert.equal(await host.$('#mpChallengeKeepBullets'),null);
    console.log('PASS challenge mode in both seats',enabled);
  }
  await host.click('#roomWorkspaceTab-chat');
  if(round==='check'){
    await host.click('[data-mp-seat="0"] .mp-seat-edit');await host.waitForSelector('#mpCheckGame',{visible:true});await host.click('#mpCheckGame');
    await wait(async()=>{const failure=events[0].find(e=>e.event==='error');if(failure)throw Error(JSON.stringify(failure));return events[0].some(e=>e.event==='first-frame');},'main room real native preflight');
    const frame=host.frames().find(f=>/th04.html.*runtimeEpoch=/.test(f.url()));
    assert(await frame.evaluate(()=>!globalThis.__th04PeerTransport),'game check must not open gameplay transport');
    await host.screenshot({path:resolve(out,'preflight.png')});console.log('PASS main room check presents native title without gameplay transport');
  }else{
  for(const page of pages)await page.click('#mpReady');
  await host.waitForFunction(()=>document.querySelector('#mpStartGame')?.disabled===false,{timeout:30000});
  await host.click('#mpStartGame');
  await wait(async()=>events.every(list=>list.some(e=>e.command==='launch')),'both game launches');
  for(const [seat,list] of events.entries()){
    const config=list.findLast(e=>e.command==='configure'&&e.options?.netplayPlayer===seat);
    assert.equal(config?.options.netplayChallengeMode,challenge);
  }
  await wait(async()=>{const e=events.flat().filter(e=>e.event==='error');if(e.length)throw Error(JSON.stringify(e));return events.every(list=>list.some(e=>e.event==='first-frame'));},'main room native launch');
  const frames=pages.map(page=>page.frames().find(f=>/th04.html.*runtimeEpoch=/.test(f.url())));
  for(const frame of frames)assert(await frame.evaluate(()=>!!document.querySelector('canvas')&&!document.querySelector('.masthead,.mode-nav')),'managed room uses the launcher game surface');
  for(const frame of frames)assert(await frame.evaluate(()=>!document.fullscreenElement&&!document.webkitFullscreenElement),'the game iframe must not cover launcher chat and touch controls');
  await wait(async()=>{const states=await Promise.all(frames.map(frame=>frame.evaluate(async()=>{const m=await import('./netplay/room.js');return m.managedAPI.health();})));return states.every(s=>s.confirmed>=120&&s.frames>0);},'main room confirmed gameplay');
  await wait(async()=>(await Promise.all(pages.map(page=>page.evaluate(()=>{const e=document.querySelector('.room-workspace-preparation');return !e||e.hidden})))).every(Boolean),'main room loading cover must close',10000);
  await wait(async()=>(await Promise.all(frames.map(frame=>frame.evaluate(async()=>{const m=await import('./netplay/room.js');const music=m.managedAPI.health().music;if(music?.error)throw Error(music.error);return music?.status?.startsWith('原版 FM：');})))).every(Boolean),'both players hear original music',30000);
  for(const frame of frames){
    const counts=await frame.evaluate(async()=>(await import('./netplay/room.js')).managedAPI.health().challenge);
    if(challenge)assert(counts?.length===pages.length&&counts.every(Number.isInteger));
    else assert.equal(counts,null);
  }
  if(round==='match-1'&&process.env.PC98_TEST_INPUT_WAIT==='1')await checkInputWait(frames[0]);
  for(const [seat,page] of pages.entries())await page.screenshot({path:resolve(out,'player-'+seat+'.png')});
  for(const frame of frames)assert(await frame.$('#pc98-game-fps'),'game FPS counter appears during multiplayer');
  if(touchTest && round==='match-1'){
    for(const [seat,page] of pages.entries()){
      await page.bringToFront();
      const position=async()=>{const state=await frames[seat].evaluate(async()=>(await import('./netplay/room.js')).managedAPI.sampleGame());return state?.players?.[seat]?.[0];};
      await wait(async()=>Number.isFinite(await position()),'touch player state');
      const before=await position(),surface=await page.$('#touchDirectSurface');
      assert(surface && await surface.isVisible(),'room touch surface must remain visible when fullscreen is rejected');
      const box=await surface.boundingBox(),cdp=await page.createCDPSession(),y=box.y+box.height*.5,start=box.x+box.width*.6;
      const rect=await page.$eval('#gameFrame',el=>{const r=el.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height};});
      assert(Math.abs(box.x-rect.x)<2&&Math.abs(box.y-rect.y)<2&&Math.abs(box.width-rect.width)<2&&Math.abs(box.height-rect.height)<2,'touch surface follows game frame');
      assert.equal(await page.evaluate(({x,y})=>document.elementFromPoint(x,y)?.id,{x:start,y}),'touchDirectSurface','touch reaches game surface');
      const full=await (await page.$('.room-workspace-fullscreen')).boundingBox();
      const fullHit=await page.evaluate(({x,y})=>{const hit=document.elementFromPoint(x,y),button=document.querySelector('.room-workspace-fullscreen'),tools=button?.parentElement;return {hit:hit?.outerHTML.slice(0,200),box:{x,y},tools:tools&&{rect:tools.getBoundingClientRect().toJSON(),position:getComputedStyle(tools).position,z:getComputedStyle(tools).zIndex},ok:!!hit?.closest('.room-workspace-fullscreen')};},{x:full.x+full.width/2,y:full.y+full.height/2});assert(fullHit.ok,'fullscreen control remains clickable '+JSON.stringify(fullHit));
      const fire=await page.$('#touchFire'),fireBox=await fire.boundingBox(),firePoint={x:fireBox.x+fireBox.width/2,y:fireBox.y+fireBox.height/2};
      const initialFire=await fire.evaluate(el=>el.getAttribute('aria-pressed'));
      await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{...firePoint,id:9}]});await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
      await wait(async()=>await fire.evaluate(el=>el.getAttribute('aria-pressed'))!==initialFire,'room touch fire button',5000);
      await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{...firePoint,id:9}]});await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
      const send=(type,x)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x,y,id:1}]});
      await send('touchStart',start);for(let i=1;i<=8;i++){await send('touchMove',start-box.width*.015*i);await new Promise(r=>setTimeout(r,100));}await send('touchEnd',start-box.width*.12);
      await wait(async()=>(await position())<before,'launcher touch moves P'+(seat+1),15000);
      for(const pointerType of ['pen','mouse']){
        const prior=await position();await cdp.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:start,y,pointerType});await cdp.send('Input.dispatchMouseEvent',{type:'mousePressed',x:start,y,button:'left',buttons:1,clickCount:1,pointerType});
        for(let i=1;i<=8;i++){await cdp.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:start+box.width*.015*i,y,button:'left',buttons:1,pointerType});await new Promise(r=>setTimeout(r,80));}
        await cdp.send('Input.dispatchMouseEvent',{type:'mouseReleased',x:start+box.width*.12,y,button:'left',buttons:0,clickCount:1,pointerType});
        await wait(async()=>(await position())>prior,`launcher ${pointerType} moves P${seat+1}`,15000);
      }
      console.log('PASS real Launcher pen and mouse P'+(seat+1));
      await cdp.detach();
      console.log('PASS real Launcher touch P'+(seat+1));
    }
    console.log('PASS mobile room touch');break;
  }

  assert.deepEqual(errors,[]);console.log('PASS main Launcher create/join/seat/preload/ready/start and native multiplayer');
  if(round==='match-1'){
    await host.bringToFront();
    await host.click('.room-workspace-fullscreen');
    await frames[0].waitForFunction(()=>__eaglerKeyboardInputBridge.active(),{timeout:5000});
    const native=frames[0];
    assert(!native.childFrames().some(frame=>/netplay\/runtime.html/.test(frame.url())),'managed game must not load a nested runtime page');
    const before=await native.evaluate(async()=>(await import('./netplay/room.js')).managedAPI.snapshot().p1[0]);
    await host.$eval('#gameFrame',frame=>frame.focus());await host.keyboard.down('ArrowRight');
    try{await wait(async()=>(await native.evaluate(async()=>(await import('./netplay/room.js')).managedAPI.snapshot().p1[0]))>before+8,'main mapped physical keyboard moves the native player',5000);}
    catch(error){console.log('Keyboard diagnostic',await frames[0].evaluate(()=>({hidden:document.hidden,focused:document.hasFocus(),mapped:__eaglerKeyboardInputBridge.active(),held:__eaglerKeyboardInputBridge.keyDown('ArrowRight'),bits:__eaglerPC98Input.sample()})));throw error;}
    finally{await host.keyboard.up('ArrowRight');}
    await host.keyboard.press('Escape',{delay:100});
    await wait(()=>native.evaluate(async()=>JSON.parse((await import('./netplay/room.js')).managedAPI.replayProof())[9]===true),'native pause menu',5000);
    await host.keyboard.press('ArrowDown',{delay:100});
    await wait(()=>native.evaluate(async()=>JSON.parse((await import('./netplay/room.js')).managedAPI.replayProof())[10]===1),'native quit selection',5000);
    await host.keyboard.press('Enter',{delay:100});
    await wait(async()=>events.every(list=>list.some(e=>e.event==='exit'&&e.status==='success')),'synchronized native return',15000);
    await wait(async()=>(await Promise.all(pages.map(page=>page.evaluate(()=>document.querySelector('#mpReady')?.disabled===false)))).every(Boolean),'same room prepares the next match',120000);
    console.log('PASS mapped keyboard, synchronized native quit and next-match preparation');continue;
  }
  }
  // Exercise the actual main room leave handler, including after a preflight.
  // Both contexts keep their Package Store for the next room and match.
  await Promise.all(pages.map(page=>page.$eval('#mpLeaveRoom',button=>button.click())));
  await wait(async()=>(await Promise.all(pages.map(page=>page.evaluate(()=>!document.querySelector('#mpRoomView')&&!document.querySelector('#gameFrame')?.src.includes('runtimeEpoch='))))).every(Boolean),'main leave retires Runtime and room',15000);
  console.log('PASS leave and release',round);
  }
}catch(error){for(const [seat,page] of pages.entries())await page.screenshot({path:resolve(out,'failure-'+seat+'.png')});throw error;}
finally{await writeFile(resolve(out,'result.json'),JSON.stringify({errors,events},null,2));await browser.close();}
