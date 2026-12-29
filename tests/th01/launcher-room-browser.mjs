import {tmpdir} from 'node:os';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {findChromiumExecutable} from '../../launcher/lib/chromium-executable.mjs';
const require=createRequire(new URL('../../launcher/package.json',import.meta.url)),puppeteer=require('puppeteer-core');
const base=process.env.PC98_LAUNCHER_URL||'http://127.0.0.1:18310/';
const out=resolve(process.env.PC98_TEST_OUTPUT_DIR||tmpdir(),'th01/launcher-room');await mkdir(out,{recursive:true});
const browser=await puppeteer.launch({executablePath:await findChromiumExecutable(),headless:true,args:['--enable-unsafe-swiftshader','--autoplay-policy=no-user-gesture-required','--disable-background-timer-throttling','--disable-renderer-backgrounding']});
const pages=[],errors=[],events=[[],[]],touchTest=process.env.PC98_TEST_TOUCH==='1';
async function navigate(page,url){
  await page.goto(url);await page.waitForFunction(()=>/lobby\.html/.test(location.pathname)?!document.documentElement.hasAttribute('data-lobby-boot'):window.__eaglerBoot?.done===true,{timeout:45000});
  await page.evaluate(()=>document.querySelector('#firstUseNoticeDialog')?.close());
}
async function open(seat,url){
  const context=await browser.createBrowserContext(),page=await context.newPage();pages.push(page);await page.setViewport(touchTest?{width:960,height:600,hasTouch:true,isMobile:true}:{width:1400,height:900});
  if(touchTest)await page.evaluateOnNewDocument(()=>{localStorage.setItem('eagler-touch-help-seen-v8','1');localStorage.setItem('eagler-touhou-game-options-v1-th01',JSON.stringify({options:{touchEnabled:true,touchMovementMode:'touch'}}));});
  page.on('pageerror',e=>errors.push(e.message));
  await page.exposeFunction('recordRuntimeEvent',m=>events[seat].push(m));
  await page.evaluateOnNewDocument(()=>{addEventListener('message',e=>{if(e.data?.protocol==='eagler-touhou/1')window.recordRuntimeEvent(e.data);});});
  await navigate(page,url);return page;
}
async function wait(check,label,ms=120000){const until=Date.now()+ms;let lastLog=0;while(Date.now()<until){
  for(const page of pages)await page.evaluate(()=>{document.querySelector('#decisionDialog[open] #decisionConfirm')?.click();document.querySelector('#touchHelpClose')?.click();});
  if(await check())return;
  if(Date.now()-lastLog>10000){console.log(label,await Promise.all(pages.map(page=>page.evaluate(()=>({status:document.querySelector('#mpRoomResourceLabel')?.textContent,ready:document.querySelector('#mpReady')?.disabled})))));lastLog=Date.now();}
  await new Promise(r=>setTimeout(r,200));
}throw Error(label+' timeout');}
async function assertCanvasFits(frame){
  const box=await frame.$eval('#canvas',node=>{const r=node.getBoundingClientRect(),screen=document.querySelector('#screen').getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height,screenX:screen.x,screenY:screen.y,screenWidth:screen.width,screenHeight:screen.height,viewportWidth:innerWidth,viewportHeight:innerHeight};});
  assert(Math.abs(box.width/box.height-1.6)<.01,`TH01 canvas aspect ratio: ${JSON.stringify(box)}`);
  assert(Math.abs(box.screenX)<1&&Math.abs(box.screenY)<1&&Math.abs(box.screenWidth-box.viewportWidth)<1&&Math.abs(box.screenHeight-box.viewportHeight)<1,`TH01 screen fills viewport: ${JSON.stringify(box)}`);
  assert(box.x>=-1&&box.y>=-1&&box.x+box.width<=box.viewportWidth+1&&box.y+box.height<=box.viewportHeight+1,`TH01 canvas fits viewport: ${JSON.stringify(box)}`);
  assert(Math.abs(2*box.x+box.width-box.viewportWidth)<2&&Math.abs(2*box.y+box.height-box.viewportHeight)<2,`TH01 canvas is centered: ${JSON.stringify(box)}`);
}
try{
  for(const round of ['check','match-1','match-2']){
  for(const list of events)list.length=0;
  const host=pages[0]??await open(0,base+'lobby.html?test=th01');
  if(round!=='match-2'){
  if(round!=='check')await navigate(host,base+'lobby.html?test=th01');
  await host.waitForFunction(()=>document.querySelector('#createButton')?.disabled===false);await host.click('#createButton');
  await host.waitForSelector('#roomDialog[open]');await host.select('#gameSelect','th01mp');await host.click('#submitRoom');
  await host.waitForSelector('#mpRoomCode',{timeout:45000});const code=await host.$eval('#mpRoomCode',e=>e.textContent);
  console.log('Created through main lobby',code);
  const joinUrl=base+'?'+new URLSearchParams({game:'th01mp',mpRoom:code,lobbyAction:'join',test:'th01'});
  const guest=pages[1]??await open(1,joinUrl);if(round!=='check')await navigate(guest,joinUrl);
  await guest.waitForSelector('#mpSeatStage',{timeout:45000});
  for(const [seat,page] of pages.entries()){
    const join=await page.$('[data-mp-seat-drop="'+seat+'"] button');
    if(join&&await join.evaluate(e=>!e.closest('[hidden]')&&!e.disabled))await join.click();
  }
  }
  await wait(async()=>{const e=events.flat().filter(e=>e.event==='error');if(e.length)throw Error(JSON.stringify(e));return(await Promise.all(pages.map(page=>page.evaluate(()=>document.querySelector('#mpReady')?.disabled===false)))).every(Boolean);},'main room preparation');
  assert(await host.$eval('#mpRoomChallengeToggle',e=>!!e.closest('[hidden]')),'unsupported challenge rules must not be offered');
  if(round==='check'){
    await host.click('[data-mp-seat="0"] .mp-seat-edit');await host.waitForSelector('#mpCheckGame',{visible:true});await host.click('#mpCheckGame');
    await wait(async()=>{const failure=events[0].find(e=>e.event==='error');if(failure)throw Error(JSON.stringify(failure));return events[0].some(e=>e.event==='first-frame');},'main room real native preflight');
    const frame=host.frames().find(f=>/th01.html.*runtimeEpoch=/.test(f.url()));
    assert(await frame.evaluate(()=>!globalThis.__th01PeerTransport),'game check must not open gameplay transport');
    await host.screenshot({path:resolve(out,'preflight.png')});console.log('PASS main room check presents native title without gameplay transport');
  }else{
  for(const page of pages)await page.click('#mpReady');
  await host.waitForFunction(()=>document.querySelector('#mpStartGame')?.disabled===false,{timeout:30000});
  await host.click('#mpStartGame');
  await wait(async()=>{const e=events.flat().filter(e=>e.event==='error');if(e.length)throw Error(JSON.stringify(e));return events.every(list=>list.some(e=>e.event==='first-frame'));},'main room native launch');
  const frames=pages.map(page=>page.frames().find(f=>/th01.html.*runtimeEpoch=/.test(f.url())));
  for(const frame of frames)assert(await frame.evaluate(()=>!!document.querySelector('canvas')&&!document.querySelector('.masthead,.mode-nav')),'managed room uses the launcher game surface');
  for(const frame of frames)assert(await frame.evaluate(()=>!document.querySelector('#managed-room-controls,#entry,#lobby,.toolbar,link[rel="stylesheet"]')),'managed room does not mount the old page');
  await wait(async()=>{const states=await Promise.all(frames.map(frame=>frame.evaluate(async()=>{const m=await import('./netplay/app.js');return m.managedAPI.health();})));return states.every(s=>s.confirmed>=120&&s.frames>0);},'main room confirmed gameplay');
  await wait(async()=>(await Promise.all(pages.map(page=>page.evaluate(()=>{const e=document.querySelector('.room-workspace-preparation');return !e||e.hidden})))).every(Boolean),'main room loading cover must close',10000);
  for(const frame of frames)assert(await frame.$eval('canvas',e=>{const r=e.getBoundingClientRect();return r.width>0&&r.height>0;}),'game canvas is visible');
  for(const frame of frames)await assertCanvasFits(frame);
  if(touchTest && round==='match-1'){
    await host.bringToFront();
    if(await host.$('.room-workspace-fullscreen'))await host.click('.room-workspace-fullscreen');
    await host.waitForFunction(()=>!!document.fullscreenElement&&!!document.querySelector('#touchDirectSurface'));
    await frames[0].evaluate(()=>{const input=globalThis.__eaglerPC98Input,old=input.cancelTouch.bind(input);window.cancelledTouches=0;input.cancelTouch=()=>{window.cancelledTouches++;return old();};});
    await host.evaluate(()=>document.exitFullscreen());
    await wait(()=>host.evaluate(()=>document.querySelector('#player')?.classList.contains('room-workspace')&&!!document.querySelector('#mpRoomView')),'room layout after fullscreen exit',10000);
    await wait(()=>frames[0].evaluate(()=>window.cancelledTouches>0),'touch state cancelled after fullscreen exit',5000);
    const info=await host.evaluate(()=>{const player=document.querySelector('#player'),frame=document.querySelector('#gameFrame'),hud=document.querySelector('#touchDirectSurface'),r=frame.getBoundingClientRect();return {room:player.classList.contains('room-workspace'),hudVisible:hud&&getComputedStyle(hud).display!=='none',width:r.width,height:r.height};});
    assert(info.room&&info.hudVisible&&info.width>0&&info.height>0,'room gameplay touch remains available after fullscreen exit');
    await wait(()=>frames[0].evaluate(()=>{const state=window.th01Net.session.game.state();return state&&!state.menu;}),'native gameplay',30000);
    const before=await frames[0].evaluate(()=>window.th01Net.session.game.state().players[0].left);
    const box=await (await host.$('#touchDirectSurface')).boundingBox(),cdp=await host.createCDPSession();
    const x=box.x+box.width*.7,y=box.y+box.height*.6,direction=before>280?-1:1;
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y,id:1}]});
    for(let i=1;i<=8;i++){await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x+direction*box.width*.015*i,y,id:1}]});await new Promise(r=>setTimeout(r,80));}
    await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    await wait(async()=>direction*((await frames[0].evaluate(()=>window.th01Net.session.game.state().players[0].left))-before)>0,'room touch moves native player',15000);
    for(const pointerType of ['pen','mouse']){
      const prior=await frames[0].evaluate(()=>window.th01Net.session.game.state().players[0].left),dir=prior>280?-1:1;
      await cdp.send('Input.dispatchMouseEvent',{type:'mouseMoved',x,y,pointerType});await cdp.send('Input.dispatchMouseEvent',{type:'mousePressed',x,y,button:'left',buttons:1,clickCount:1,pointerType});
      for(let i=1;i<=8;i++){await cdp.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:x+dir*box.width*.015*i,y,button:'left',buttons:1,pointerType});await new Promise(r=>setTimeout(r,80));}
      await cdp.send('Input.dispatchMouseEvent',{type:'mouseReleased',x:x+dir*box.width*.12,y,button:'left',buttons:0,clickCount:1,pointerType});
      await wait(async()=>dir*((await frames[0].evaluate(()=>window.th01Net.session.game.state().players[0].left))-prior)>0,`room ${pointerType} moves native player`,15000);
    }
    await cdp.detach();console.log('PASS room pen and mouse movement');
    await host.click('.room-workspace-fullscreen');await host.waitForFunction(()=>!!document.fullscreenElement&&!document.querySelector('#player').classList.contains('room-workspace'));
    assert(await host.$eval('#touchDirectSurface',element=>getComputedStyle(element).display!=='none'),'touch overlay returns on fullscreen reentry');
    console.log('PASS touch fullscreen exit and reentry');break;
  }
  for(const [seat,page] of pages.entries())await page.screenshot({path:resolve(out,'player-'+seat+'.png')});
  assert.deepEqual(errors,[]);console.log('PASS main Launcher create/join/seat/preload/ready/start and native multiplayer');
  if(round==='match-1'){
    await host.bringToFront();
    await host.click('.room-workspace-fullscreen');
    await frames[0].waitForFunction(()=>!!parent.document.fullscreenElement,{timeout:5000});
    await assertCanvasFits(frames[0]);
    await frames[0].waitForFunction(()=>__eaglerKeyboardInputBridge.active(),{timeout:5000});
    await host.$eval('#gameFrame',frame=>frame.focus());await host.keyboard.down('ArrowRight');
    await wait(()=>frames[0].evaluate(()=>__eaglerKeyboardInputBridge.keyDown('ArrowRight')),'mapped keyboard down',5000);
    await host.keyboard.up('ArrowRight');
    await wait(()=>frames[0].evaluate(()=>!__eaglerKeyboardInputBridge.keyDown('ArrowRight')),'mapped keyboard release',5000);
    const before=await frames[0].evaluate(()=>window.th01Net.session.game.state().players[0].left);
    await host.keyboard.down('ArrowRight');
    await wait(async()=>await frames[0].evaluate(()=>window.th01Net.session.game.state().players[0].left)>before,'native player movement',10000);
    await host.keyboard.up('ArrowRight');
    await Promise.all(pages.map(page=>page.$eval('#gameFrame',frame=>frame.contentWindow.postMessage({protocol:'eagler-touhou/1',game:'th01',epoch:Number(new URL(frame.src).searchParams.get('runtimeEpoch')),command:'network-cancel'},location.origin))));
    await wait(async()=>events.every(list=>list.some(e=>e.event==='exit'&&e.status==='success')),'runtime cancellation',15000);
    await wait(async()=>(await Promise.all(pages.map(page=>page.evaluate(()=>document.querySelector('#mpReady')?.disabled===false)))).every(Boolean),'same room prepares the next match',120000);
    console.log('PASS mapped keyboard, runtime cancellation and next-match preparation');continue;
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
