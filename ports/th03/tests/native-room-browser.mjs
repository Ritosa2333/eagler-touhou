import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {findChromiumExecutable} from '../../../launcher/lib/chromium-executable.mjs';
import {measureSelectionLatency} from './selection-latency.mjs';
const require=createRequire(new URL('../../../launcher/package.json',import.meta.url)),puppeteer=require('puppeteer-core');
const base=process.env.PC98_LAUNCHER_URL||'http://127.0.0.1:18330/';
const out=resolve(process.env.TH03_TEST_OUTPUT_DIR||resolve(import.meta.dirname,'../.cache/launcher-room'));await mkdir(out,{recursive:true});
const browser=await puppeteer.launch({executablePath:await findChromiumExecutable(),headless:true,args:['--enable-unsafe-swiftshader','--autoplay-policy=no-user-gesture-required','--disable-background-timer-throttling','--disable-renderer-backgrounding']});
const pages=[],errors=[],events=[[],[]],touchQa=process.env.TH03_ROOM_TOUCH_QA==='1';
const audioQa=process.env.TH03_ROOM_AUDIO_QA;
const sharedContext=process.env.PC98_SAME_BROWSER==='1'?await browser.createBrowserContext():null;
async function navigate(page,url){
  if(sharedContext)await page.bringToFront();
  await page.goto(url);await page.waitForFunction(()=>/lobby\.html/.test(location.pathname)?!document.documentElement.hasAttribute('data-lobby-boot'):window.__eaglerBoot?.done===true,{timeout:45000});
  await page.evaluate(()=>document.querySelector('#firstUseNoticeDialog')?.close());
}
async function open(seat,url){
  const context=sharedContext??await browser.createBrowserContext(),page=await context.newPage();pages.push(page);await page.setViewport({width:Number(process.env.TH03_TEST_WIDTH||1400),height:900,...(touchQa?{hasTouch:true,isMobile:true}:{})});
  page.on('pageerror',e=>errors.push(e.message));
  if(audioQa)await page.evaluateOnNewDocument(mode=>{
    if(window===parent){
      if(mode==='original')localStorage.setItem('eagler-touhou-game-options-v1-th03',JSON.stringify({music:'ogg-stream',musicPreferenceExplicit:true}));
      return;
    }
    const probe=window.__th03RoomAudio={music:null,effects:null,immediate:0,scheduled:0,
      get musicVolume(){return this.music?.gain?.value??this.music?.volume;}};
    const MediaAudio=window.Audio;
    window.Audio=class extends MediaAudio{constructor(...args){super(...args);probe.music=this;}};
    const Worklet=window.AudioWorkletNode;
    window.AudioWorkletNode=class extends Worklet{
      constructor(context,name,options){
        super(context,name,options);
        if(name==='pc98-pmd'){
          const connect=this.connect;
          this.connect=function(target,...args){probe.music=target;return connect.call(this,target,...args);};
        }
      }
    };
    const connect=AudioBufferSourceNode.prototype.connect,start=AudioBufferSourceNode.prototype.start,targets=new WeakMap();
    AudioBufferSourceNode.prototype.connect=function(target,...args){targets.set(this,target);return connect.call(this,target,...args);};
    AudioBufferSourceNode.prototype.start=function(...args){
      probe.effects=targets.get(this);
      if(this.buffer?.getChannelData(0).some(value=>Math.abs(value)>1e-6)){
        probe[args.length?'scheduled':'immediate']++;
      }
      return start.apply(this,args);
    };
  },audioQa);
  if(process.env.TH03_MUSIC_QA==='1')await page.evaluateOnNewDocument(()=>{
    const Original=window.AudioWorkletNode;
    window.AudioWorkletNode=class extends Original{
      constructor(context,name,options){
        super(context,name,options);
        if(name!=='pc98-pmd')return;
        const source=this,script=`class Monitor extends AudioWorkletProcessor{constructor(){super();this.n=0;this.sum=0;this.blocks=0}process(inputs){const input=inputs[0];for(const channel of input)for(const v of channel){this.sum+=v*v;this.n++}if(++this.blocks===Math.round(sampleRate/128/10)){this.port.postMessage({time:currentTime,rms:this.n?Math.sqrt(this.sum/this.n):0});this.blocks=0;this.sum=0;this.n=0}return true}}registerProcessor('th03-monitor',Monitor);`;
        const url=URL.createObjectURL(new Blob([script],{type:'text/javascript'}));
        context.audioWorklet.addModule(url).then(()=>{URL.revokeObjectURL(url);const monitor=new Original(context,'th03-monitor',{numberOfInputs:1,numberOfOutputs:1});const silence=context.createGain();silence.gain.value=0;source.connect(monitor);monitor.connect(silence);silence.connect(context.destination);const samples=[];monitor.port.onmessage=e=>samples.push(e.data);window.__th03MusicProbe={context,samples};});
      }
    };
  });
  if(touchQa)await page.evaluateOnNewDocument(()=>{Object.defineProperty(navigator,'maxTouchPoints',{value:5,configurable:true});localStorage.setItem('eagler-touhou-game-options-v1-th03',JSON.stringify({options:{touchEnabled:true,touchMovementMode:'touch',th03RapidFire:true}}));});
  if(touchQa&&process.env.TH03_FULLSCREEN_REJECT==='1')await page.evaluateOnNewDocument(()=>{HTMLElement.prototype.requestFullscreen=()=>Promise.reject(Error('fullscreen denied'));});
  if(touchQa&&process.env.TH03_TOUCH_CUSTOM==='1')await page.evaluateOnNewDocument(()=>{
    const point=(x,y)=>({x,y,scale:0.8,priority:0});
    const profile={viewport:{x:0},controls:{focus:point(.18,.52),fire:point(.18,.25),bomb:point(.18,.77),function:point(.38,.75),escape:point(.12,.10),joystick:point(.75,.65)}};
    localStorage.setItem('eagler-touhou-touch-layout-v1',JSON.stringify({version:6,profiles:{landscape:profile,portrait:profile}}));
  });
  await page.exposeFunction('recordRuntimeEvent',m=>events[seat].push(m));
  await page.evaluateOnNewDocument(()=>{addEventListener('message',e=>{if(e.data?.protocol==='eagler-touhou/1')window.recordRuntimeEvent(e.data);});});
  await navigate(page,url);return page;
}
async function wait(check,label,ms=120000){const until=Date.now()+ms,retried=new Set();let lastLog=0;while(Date.now()<until){
  for(const page of pages){
   const retriedInstall=await page.evaluate(canRetry=>{
    const download=document.querySelector('.game-install-dialog [data-install-action="download"]:enabled');
    if(download){
      document.querySelector('.install-resource-music [role="checkbox"][aria-checked="true"]')?.click();
      download.click();
    }
    document.querySelector('#decisionDialog[open] #decisionConfirm')?.click();
    document.querySelector('#touchHelpClose')?.click();
    const retry=document.querySelector('#mpRoomResourceProgress[data-status="cancelled"] #mpRoomResourceRetry:not([hidden])');
    if(canRetry&&retry){retry.click();return true;}
   },label==='main room preparation'&&!retried.has(page));
   if(retriedInstall)retried.add(page);
  }
  if(await check())return;
  if(Date.now()-lastLog>10000){console.log(label,await Promise.all(pages.map(page=>page.evaluate(()=>({status:document.querySelector('#mpRoomResourceLabel')?.textContent,error:document.querySelector('#mpRoomResourceProgress')?.title,ready:document.querySelector('#mpReady')?.disabled})))));lastLog=Date.now();}
  await new Promise(r=>setTimeout(r,200));
}throw Error(label+' timeout');}
try{
  let lobby, scoreSelector;
  const lobbyScore=score=>lobby.waitForFunction((selector,score)=>document.querySelector(selector)?.textContent.replace(/\s/g,'')===score,{timeout:15000},scoreSelector,score);
  for(const round of ['check','match-1','match-2']){
  for(const list of events)list.length=0;
  const host=pages[0]??await open(0,base+'lobby.html?test=th03');
  if(round!=='match-2'){
  if(round!=='check')await navigate(host,base+'lobby.html?test=th03');
  await host.waitForFunction(()=>document.querySelector('#createButton')?.disabled===false);await host.click('#createButton');
  await host.waitForSelector('#roomDialog[open]');await host.select('#gameSelect','th03mp');await host.click('#submitRoom');
  const code=await (await host.waitForFunction(()=>document.querySelector('#mpRoomCode')?.textContent,{timeout:45000})).jsonValue();
  console.log('Created through main lobby',code);
  if(round==='match-1'){
    scoreSelector=`[data-key="th03mp-${code}"] .book-room-score-value`;
    lobby=await browser.newPage();await navigate(lobby,base+'lobby.html?test=th03');
    await lobbyScore('VS');
  }
  const joinUrl=base+'?'+new URLSearchParams({game:'th03mp',mpRoom:code,lobbyAction:'join',test:'th03'});
  const guest=pages[1]??await open(1,joinUrl);if(round!=='check')await navigate(guest,joinUrl);
  await guest.waitForSelector('#mpSeatStage',{timeout:45000});
  for(const [seat,page] of pages.entries()){
    const join=await page.$('[data-mp-seat-drop="'+seat+'"] button');
    if(join&&await join.evaluate(e=>!e.closest('[hidden]')&&!e.disabled))await join.click();
  }
  if(round==='match-1')await lobbyScore('0:0');
  }
  await wait(async()=>{const e=events.flat().filter(e=>e.event==='error');if(e.length)throw Error(JSON.stringify(e));return(await Promise.all(pages.map(page=>page.evaluate(()=>document.querySelector('#mpReady')?.disabled===false)))).every(Boolean);},'main room preparation');
  assert(await host.$eval('#mpRoomChallengeToggle',e=>!!e.closest('[hidden]')),'unsupported challenge rules must not be offered');
  if(round==='check'){
    const preview=host.frames().find(f=>/th03.html.*runtimeEpoch=/.test(f.url()));
    assert(preview,'room preview runtime is present');
    assert.equal(await preview.evaluate(async()=>{const api=(await import('./managed-native-solo.mjs')).managedAPI;api.unlock();return api.health().audio.state;}),'suspended','room preview remains silent after an unlock attempt');
    await host.bringToFront();
    await host.click('[data-mp-seat="0"] .mp-seat-edit');await host.waitForSelector('#mpCheckGame',{visible:true});await host.click('#mpCheckGame');
    await wait(async()=>{const failure=events[0].find(e=>e.event==='error');if(failure)throw Error(JSON.stringify(failure));return events[0].some(e=>e.event==='first-frame');},'main room real native preflight');
    const frame=host.frames().find(f=>/th03.html.*runtimeEpoch=/.test(f.url()));
    assert(await frame.evaluate(()=>!globalThis.__th03PeerTransport),'game check must not open gameplay transport');
    await host.screenshot({path:resolve(out,'preflight.png')});console.log('PASS main room check presents native title without gameplay transport');
  }else{
  if(round==='match-1'&&process.env.TH03_HITBOX_OFF!=='1'){await host.$eval('#mpTh03DisableFocus',button=>button.click());await host.$eval('#mpTh03ShowHitboxes',button=>button.click());await wait(async()=>(await Promise.all(pages.map(page=>page.$eval('#mpTh03ShowHitboxes',el=>el.getAttribute('aria-checked'))))).every(v=>v==='true'),'shared hitbox rule');}
  if(round==='match-2'){await host.$eval('#mpTh03ShowHitboxes',button=>button.click());await wait(async()=>(await Promise.all(pages.map(page=>page.$eval('#mpTh03ShowHitboxes',el=>el.getAttribute('aria-checked'))))).every(v=>v==='false'),'shared hitbox rule disabled');}
  for(const page of pages)await page.click('#mpReady');
  if(sharedContext)await host.bringToFront();
  await host.waitForFunction(()=>document.querySelector('#mpStartGame')?.disabled===false,{timeout:30000});
  await host.click('#mpStartGame');
  await wait(async()=>{const e=events.flat().filter(e=>e.event==='error');if(e.length)throw Error(JSON.stringify(e));return events.every(list=>list.some(e=>e.event==='first-frame'));},'main room native launch');
  const frames=pages.map(page=>page.frames().find(f=>/th03.html.*runtimeEpoch=/.test(f.url())));
  if(process.env.TH03_NETWORK_DELAY_MS)for(const frame of frames)await frame.evaluate(delay=>{
    const peer=[...globalThis.__th03PeerTransport.peers.values()][0],channel=peer.channel,send=channel.send.bind(channel);
    channel.send=text=>setTimeout(()=>{if(channel.readyState==='open')send(text);},delay);
  },Number(process.env.TH03_NETWORK_DELAY_MS));
  assert((await Promise.all(frames.map(frame=>frame.evaluate(async()=>(await import('./managed-native-room.mjs')).managedAPI.health().scene)))).every(scene=>scene===3),'room launch starts at native character selection');
  if(round==='match-2')for(const frame of frames){const state=await frame.evaluate(async()=>(await import('./managed-native-room.mjs')).managedAPI.health());assert.equal(state.showHitboxes,false);assert.deepEqual(state.visibleHitPoints,[]);}
  for(const frame of frames)assert(await frame.evaluate(()=>!!document.querySelector('#canvas')&&!document.querySelector('.masthead,.mode-nav')),'managed room uses its own game surface');
  await wait(async()=>{const states=await Promise.all(frames.map(frame=>frame.evaluate(async()=>{const m=await import('./managed-native-room.mjs');return m.managedAPI.health();})));return states.every(s=>s.confirmed>=120&&s.frames>0);},'main room confirmed gameplay');
  if(process.env.TH03_MUSIC_QA==='1'){
    for(const frame of frames)await frame.evaluate(async()=>(await import('./managed-native-room.mjs')).managedAPI.unlock());
    await wait(async()=>(await Promise.all(frames.map(frame=>frame.evaluate(async()=>{const audio=(await import('./managed-native-room.mjs')).managedAPI.health().audio;return audio.music==='select'&&audio.musicPlaying;})))).every(Boolean),'both players hear character selection music',15000);
    assert.deepEqual(events.flat().filter(e=>e.event==='music-error'),[]);
  }
  const selectionStart=await Promise.all(frames.map(frame=>frame.evaluate(async()=>{const s=(await import('./managed-native-room.mjs')).managedAPI.health();return {frame:s.gameFrame,at:performance.now()};})));
  await new Promise(resolve=>setTimeout(resolve,3000));
  const selectionFps=await Promise.all(frames.map((frame,i)=>frame.evaluate(async start=>{const s=(await import('./managed-native-room.mjs')).managedAPI.health();return 1000*(s.gameFrame-start.frame)/(performance.now()-start.at);},selectionStart[i])));
  console.log('selection simulation fps',selectionFps);assert(selectionFps.every(fps=>fps>45),'character selection should advance near the native tick rate');
  await wait(async()=>(await Promise.all(pages.map(page=>page.evaluate(()=>{const e=document.querySelector('.room-workspace-preparation');return !e||e.hidden})))).every(Boolean),'main room loading cover must close',10000);
  for(const [seat,page] of pages.entries())await page.screenshot({path:resolve(out,'player-'+seat+'.png')});
  for(const frame of frames)assert(await frame.$('#pc98-game-fps'),'game FPS counter appears during multiplayer');
  assert.deepEqual(errors,[]);console.log('PASS main Launcher create/join/seat/preload/ready/start and native multiplayer');
  if(round==='match-1'){
    if(process.env.TH03_SELECTION_QA==='1')await measureSelectionLatency(host,frames[0]);
    await host.bringToFront();
    await frames[0].waitForFunction(()=>__eaglerKeyboardInputBridge.active(),{timeout:5000});
    await host.keyboard.down('ArrowRight');
    await wait(()=>frames[0].evaluate(()=>__eaglerKeyboardInputBridge.keyDown('ArrowRight')),'mapped keyboard down',5000);
    await host.keyboard.up('ArrowRight');
    await wait(()=>frames[0].evaluate(()=>!__eaglerKeyboardInputBridge.keyDown('ArrowRight')),'mapped keyboard release',5000);
    await wait(async()=>(await Promise.all(frames.map(frame=>frame.evaluate(()=>(window.th03SyncState?.selecting===true))))).every(Boolean),'both players reach character select',30000);
    await new Promise(resolve=>setTimeout(resolve,2500));
    for(const [seat,page] of pages.entries()){
      if(await frames[seat].evaluate(()=>window.th03SyncState?.phase===1))continue;
      await page.bringToFront();
      await page.keyboard.down('KeyZ');
      await wait(()=>frames[seat].evaluate(()=>__eaglerKeyboardInputBridge.keyDown('KeyZ')),'seat '+seat+' shot bridge',5000);
      await new Promise(resolve=>setTimeout(resolve,50));await page.keyboard.up('KeyZ');
    }
    const guest=pages[1],guestFrame=frames[1];
    const entryAt=await (await guestFrame.waitForFunction(async()=>{
      const state=(await import('./managed-native-room.mjs')).managedAPI.health();
      return state.scene===11&&state.gameFrame;
    },{timeout:10000})).jsonValue();
    await guest.bringToFront();
    await guest.keyboard.down('Enter');
    try{
      const battleAt=await (await guestFrame.waitForFunction(async()=>{
        const state=(await import('./managed-native-room.mjs')).managedAPI.health();
        return state.scene===9&&state.gameFrame;
      },{timeout:6000})).jsonValue();
      // With no accepted input the native splash waits 97 ticks, plus
      // three 18-tick fades. Guest confirmation skips part of that wait.
      assert(battleAt-entryAt<125,'P2 starts battle before the native entry timeout');
    }finally{await guest.keyboard.up('Enter');}
    console.log('PASS P2 alone skips the match-entry wait');
    if(process.env.TH03_MUSIC_QA==='1'){
      await wait(async()=>(await Promise.all(frames.map(frame=>frame.evaluate(async()=>(await import('./managed-native-room.mjs')).managedAPI.health().audio.musicPlaying)))).every(Boolean),'independent original music plays',15000);
      assert.deepEqual(events.flat().filter(e=>e.event==='music-error'),[]);
    }
    try { await wait(async()=>(await Promise.all(frames.map(frame=>frame.evaluate(()=>window.th03SyncState?.phase===1)))).every(Boolean),'both players select and enter battle',45000); }
    catch(error){console.log('native state',await Promise.all(frames.map(frame=>frame.evaluate(async()=>(await import('./managed-native-room.mjs')).managedAPI.health()))));throw error;}
    if(process.env.TH03_MUSIC_QA==='1'){
      await frames[0].waitForFunction(()=>window.__th03MusicProbe?.samples.length>10,{timeout:10000});
      const result=await frames[0].evaluate(async()=>{
        const {context,samples}=window.__th03MusicProbe,start=context.currentTime,end=performance.now()+1200;
        while(performance.now()<end){}
        const finish=context.currentTime;await new Promise(resolve=>setTimeout(resolve,300));
        return {duration:finish-start,windows:samples.filter(sample=>sample.time>=start&&sample.time<finish).map(sample=>sample.rms)};
      });
      assert(result.duration>1&&result.windows.length>=9&&result.windows.filter(value=>value>0.00001).length>=result.windows.length-1,'battle music continues through a blocked game thread: '+JSON.stringify(result));
      console.log('PASS battle music remains audible during main-thread stall',result);
    }
    if(audioQa){
      const sliders='.game-settings-popover .game-audio-control [role=slider]';
      await host.bringToFront();
      for(const frame of frames)await frame.evaluate(async()=>(await import('./managed-native-room.mjs')).managedAPI.unlock());
      const readMix=frame=>frame.evaluate(async()=>{
        const probe=__th03RoomAudio,health=(await import('./managed-native-room.mjs')).managedAPI.health();
        return {music:probe.musicVolume,effects:probe.effects?.gain?.value,audio:health.audio,source:__eaglerPC98Options().musicSource};
      });
      await wait(async()=>(await Promise.all(frames.map(readMix))).every(levels=>levels.music>0&&levels.effects>0),'both players have live BGM and effects gains',15000)
        .catch(async error=>{throw Error(error.message+': '+JSON.stringify(await Promise.all(frames.map(readMix)))+' '+JSON.stringify(events.flat().filter(e=>e.event==='music-error')));});
      const guestBefore=await readMix(guestFrame);
      if(audioQa==='original')assert.equal(guestBefore.source,'original');
      const settings=await host.waitForSelector('.game-settings-toggle',{visible:true});
      await settings.click();
      await host.waitForSelector(sliders,{visible:true});
      const [music,effects]=await host.$$(sliders);
      const hostFrame=frames[0];
      await hostFrame.evaluate(()=>{__th03RoomAudio.originalMusic=__th03RoomAudio.music;});
      await music.press('Home');
      await hostFrame.waitForFunction(()=>__th03RoomAudio.musicVolume===0&&__th03RoomAudio.effects.gain.value===1);
      await music.press('End');
      await effects.press('Home');
      await hostFrame.waitForFunction(()=>__th03RoomAudio.musicVolume>0&&__th03RoomAudio.effects.gain.value===0);
      await guestFrame.evaluate(()=>{
        const probe=__th03RoomAudio,channel=[...__th03PeerTransport.peers.values()][0].channel;
        const send=channel.send;
        // Exercise the speculative local shot even on a sub-frame LAN link.
        channel.send=function(text){
          if(JSON.parse(text).type==='native-rollback-input')setTimeout(()=>send.call(this,text),45);
          else send.call(this,text);
        };
        probe.restoreSend=()=>{channel.send=send;};
        __eaglerPC98Input.key({code:'KeyZ',down:true});
      });
      await hostFrame.evaluate(()=>{__th03RoomAudio.before=[__th03RoomAudio.immediate,__th03RoomAudio.scheduled];__eaglerPC98Input.key({code:'KeyZ',down:true});});
      try{await hostFrame.waitForFunction(()=>__th03RoomAudio.immediate>__th03RoomAudio.before[0]&&__th03RoomAudio.scheduled>__th03RoomAudio.before[1],{timeout:6000});}
      finally{
        await guestFrame.evaluate(()=>__th03RoomAudio.restoreSend());
        for(const frame of frames)await frame.evaluate(()=>__eaglerPC98Input.key({code:'KeyZ',down:false}));
      }
      await effects.press('End');
      await hostFrame.waitForFunction(()=>__th03RoomAudio.effects.gain.value===1);
      assert(await hostFrame.evaluate(()=>__th03RoomAudio.music===__th03RoomAudio.originalMusic),'volume changes do not recreate the active music output');
      const guestAfter=await readMix(guestFrame);
      assert.equal(guestAfter.music,guestBefore.music);assert.equal(guestAfter.effects,guestBefore.effects);
      await settings.click();
      await host.waitForSelector('.game-settings-popover',{hidden:true});
      await hostFrame.focus('#canvas');
      console.log('PASS room sliders independently mute and restore BGM, confirmed sound and immediate shots without changing P2 volume',guestAfter.source);
    }
    if(process.env.TH03_BATTLE_FPS_QA==='1'){
      const start=await Promise.all(frames.map(frame=>frame.evaluate(async()=>({frame:(await import('./managed-native-room.mjs')).managedAPI.health().gameFrame,at:performance.now()}))));
      await new Promise(resolve=>setTimeout(resolve,5000));
      const fps=await Promise.all(frames.map((frame,i)=>frame.evaluate(async before=>1000*((await import('./managed-native-room.mjs')).managedAPI.health().gameFrame-before.frame)/(performance.now()-before.at),start[i])));
      console.log('battle simulation fps',fps);assert(fps.every(value=>value>=54),'both players must keep near the native game speed');
    }
    for(let i=0;i<20;i++){
      await new Promise(resolve=>setTimeout(resolve,50));
      for(const frame of frames){const state=await frame.evaluate(async()=>(await import('./managed-native-room.mjs')).managedAPI.health());
        assert(state.confirmedInput.length===2&&state.confirmedInput.every(value=>!(value&32)),'entry without Z must not shoot');}
    }
    console.log('PASS match entry does not retain selection fire');
    if(touchQa){
      if(process.env.TH03_FULLSCREEN_REJECT==='1'){
        assert(await host.$eval('#player',el=>el.classList.contains('room-workspace')),'fullscreen rejection returns to room');
        const button=await (await host.$('.room-workspace-fullscreen')).boundingBox();
        assert(await host.evaluate(({x,y})=>!!document.elementFromPoint(x,y)?.closest('.room-workspace-fullscreen'),{x:button.x+button.width/2,y:button.y+button.height/2}),'fullscreen button is clickable');
        await host.click('.room-workspace-fullscreen');
        await wait(()=>host.$eval('#player',el=>el.classList.contains('room-workspace')),'rejected fullscreen keeps room touch',5000);
        const surface=await (await host.$('#touchDirectSurface')).boundingBox(),x=surface.x+surface.width*.7,y=surface.y+surface.height*.6;
        const before=await frames[0].evaluate(async()=>(await import('./managed-native-room.mjs')).managedAPI.health().players.find(p=>p.seat===0)?.x);
        const cdp=await host.createCDPSession();await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y,id:3}]});await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x+100,y,id:3}]});await new Promise(r=>setTimeout(r,400));await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await cdp.detach();
        await wait(async()=>frames[0].evaluate(async old=>(await import('./managed-native-room.mjs')).managedAPI.health().players.find(p=>p.seat===0)?.x>old,before),'touch after rejected fullscreen',10000);
        console.log('PASS TH03 touch after fullscreen rejection');break;
      }
      if(!await host.evaluate(()=>!!document.fullscreenElement))await host.$eval('#fullscreenToggle',el=>el.click());
      await host.waitForFunction(()=>!!document.fullscreenElement,{timeout:10000});
      await host.evaluate(()=>document.exitFullscreen());
      await host.waitForFunction(()=>!document.fullscreenElement&&document.querySelector('#player')?.classList.contains('room-workspace'),{timeout:10000});
      await new Promise(resolve=>setTimeout(resolve,500));
      await host.screenshot({path:resolve(out,'touch-after-fullscreen.png')});
      const layout=await host.evaluate(()=>{const rect=id=>{const r=document.getElementById(id).getBoundingClientRect();return {left:r.left,top:r.top,right:r.right,bottom:r.bottom};};return {classes:document.getElementById('player').className,frame:rect('gameFrame'),surface:rect('touchDirectSurface'),fire:rect('touchFire'),bomb:rect('touchBomb'),escape:rect('touchEscape')};});
      assert.match(layout.classes,/\btouch-enabled\b/,'touch styles survive leaving fullscreen');
      if(process.env.TH03_TOUCH_CUSTOM==='1'){
        assert.match(layout.classes,/\btouch-layout-custom\b/,'shared custom layout is active');
        const custom=await host.evaluate(()=>{const ids=['touchFire','touchFocus','touchBomb','touchFunction','touchEscape'];const f=document.getElementById('gameFrame').getBoundingClientRect();return {frame:{left:f.left,top:f.top,right:f.right,bottom:f.bottom,width:f.width},controls:ids.map(id=>{const el=document.getElementById(id),r=el.getBoundingClientRect();return {id,left:r.left,top:r.top,right:r.right,bottom:r.bottom,scale:el.style.getPropertyValue('--touch-layout-scale')};})};});
        for(const item of custom.controls){assert(item.left>=custom.frame.left-1&&item.top>=custom.frame.top-1&&item.right<=custom.frame.right+1&&item.bottom<=custom.frame.bottom+1,`${item.id} stays within the game`);assert.equal(Number(item.scale),0.8,`${item.id} uses the saved scale`);}
      }
      for(const name of ['surface','fire','bomb','escape']){const r=layout[name],f=layout.frame;assert(r.left>=f.left-1&&r.top>=f.top-1&&r.right<=f.right+1&&r.bottom<=f.bottom+1,`${name} must remain inside the game after exiting fullscreen`);}
      if(!await host.$eval('#player',el=>el.classList.contains('room-workspace'))){await host.$eval('#fullscreenToggle',el=>el.click());await host.waitForFunction(()=>document.querySelector('#player')?.classList.contains('room-workspace'),{timeout:10000});}
      const ui=await host.evaluate(()=>{const player=document.querySelector('#player'),surface=document.querySelector('#touchDirectSurface'),fire=document.querySelector('#touchFire'),frame=document.querySelector('#gameFrame'),r=frame.getBoundingClientRect(),x=r.left+r.width*.7,y=r.top+r.height*.6;return {classes:player.className,options:localStorage.getItem('eagler-touhou-game-options-v1-th03'),active:player.classList.contains('pc98-room-touch-active'),surface:getComputedStyle(surface).display,fire:getComputedStyle(fire.closest('.touch-hud')).display,pressed:fire.getAttribute('aria-pressed'),hit:document.elementFromPoint(x,y)?.id,rect:{x:r.left,y:r.top,w:r.width,h:r.height}};});
      console.log('room touch state',ui);assert(ui.active&&ui.surface!=='none'&&ui.fire!=='none','room touch controls must be visible');assert.equal(ui.pressed,'false','TH03 touch fire starts released');assert.equal(ui.hit,'touchDirectSurface','drag surface owns game area');
      const fire=await host.$('#touchFire'),fb=await fire.boundingBox(),cdp=await host.createCDPSession();
      const tap=async(x,y)=>{await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y,id:0}]});await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});};
      await tap(fb.x+fb.width/2,fb.y+fb.height/2);await wait(async()=>host.$eval('#touchFire',el=>el.getAttribute('aria-pressed')==='true'),'touch fire enabled',5000);
      await tap(fb.x+fb.width/2,fb.y+fb.height/2);await wait(async()=>host.$eval('#touchFire',el=>el.getAttribute('aria-pressed')==='false'),'touch fire disabled',5000);
      if(process.env.TH03_TOUCH_CUSTOM==='1'){
        const charge=await (await host.$('#touchFunction')).boundingBox(),cx=charge.x+charge.width/2,cy=charge.y+charge.height/2;
        await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:cx,y:cy,id:4}]});
        await wait(()=>host.$eval('#touchFunction',el=>el.getAttribute('aria-pressed')==='true'),'custom charge held',5000);
        await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
        await wait(()=>host.$eval('#touchFunction',el=>el.getAttribute('aria-pressed')==='false'),'custom charge released',5000);
      }
      await new Promise(r=>setTimeout(r,500));for(const frame of frames){const state=await frame.evaluate(async()=>(await import('./managed-native-room.mjs')).managedAPI.health());assert(state.confirmedInput.every(n=>!(n&32)),'touch toggle release stops firing');}
      const x=ui.rect.x+ui.rect.w*.7,y=ui.rect.y+ui.rect.h*.6,before=await frames[0].evaluate(async()=>(await import('./managed-native-room.mjs')).managedAPI.health().players.find(p=>p.seat===0)?.x);
      await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y,id:1}]});await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x+100,y,id:1}]});await new Promise(r=>setTimeout(r,400));await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
      await wait(async()=>frames[0].evaluate(async old=>(await import('./managed-native-room.mjs')).managedAPI.health().players.find(p=>p.seat===0)?.x>old,before),'real room touch moves player',10000);
      for(const pointerType of ['pen','mouse']){
        const prior=await frames[0].evaluate(async()=>(await import('./managed-native-room.mjs')).managedAPI.health().players.find(p=>p.seat===0)?.x);
        await cdp.send('Input.dispatchMouseEvent',{type:'mouseMoved',x,y,pointerType});await cdp.send('Input.dispatchMouseEvent',{type:'mousePressed',x,y,button:'left',buttons:1,clickCount:1,pointerType});
        for(let i=1;i<=8;i++){await cdp.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:x-12*i,y,button:'left',buttons:1,pointerType});await new Promise(r=>setTimeout(r,80));}
        await cdp.send('Input.dispatchMouseEvent',{type:'mouseReleased',x:x-96,y,button:'left',buttons:0,clickCount:1,pointerType});
        await wait(async()=>frames[0].evaluate(async old=>(await import('./managed-native-room.mjs')).managedAPI.health().players.find(p=>p.seat===0)?.x<old,prior),`room ${pointerType} moves player`,10000);
      }
      await cdp.detach();console.log('PASS room touch, pen and mouse movement');
    }
    for(const frame of frames){
      await frame.evaluate(()=>{__eaglerPC98Options().alwaysHitbox=false;__eaglerPC98Options().focusHitboxEnabled=false;});
      const state=await frame.evaluate(async()=>(await import('./managed-native-room.mjs')).managedAPI.health());
      assert.equal(state.showHitboxes,process.env.TH03_HITBOX_OFF!=='1');assert.deepEqual(state.visibleHitPoints,process.env.TH03_HITBOX_OFF==='1'?[]:[0,1]);
    }
    console.log('PASS shared hitbox rule shows both players regardless of local settings');
    const touchChecks=await frames[0].evaluate(()=>{
      const input=__eaglerPC98Input,options=__eaglerPC98Options();options.touchEnabled=false;
      input.touch({fireEnabled:true,focusEnabled:true,bombSerial:1,escapeSerial:1,joystickX:1,joystickY:1});
      input.pointer({type:'down',id:90,x:.2,y:.5});input.pointer({type:'up',id:90,x:.2,y:.5});
      const disabled=input.sample({play:false});options.touchEnabled=true;options.touchFocusMode='two-finger';
      input.pointer({type:'down',id:90,x:.2,y:.5});input.pointer({type:'down',id:91,x:.3,y:.5});
      const focus=input.sample({play:true});input.cancelTouch();options.touchEnabled=false;return {disabled,focus};
    });
    assert.equal(touchChecks.disabled,0,'disabled touch must not inject buttons');
    assert.ok(touchChecks.focus&64,'second finger enables focus');
    console.log('PASS disabled touch and two-finger focus');
    for(const [seat,page] of pages.entries()){
      await page.bringToFront();
      const readX=()=>frames[seat].evaluate(async seat=>(await import('./managed-native-room.mjs')).managedAPI.health().players.find(p=>p.seat===seat)?.x,seat);
      const x=await readX();assert.notEqual(x,undefined,'native player is visible');
      await page.keyboard.down('ArrowLeft');
      await wait(async()=>{const next=await readX();return next!==undefined&&next<x;},'P'+(seat+1)+' native player moves',15000);
      await page.keyboard.up('ArrowLeft');
    }
    if(!touchQa){await frames[0].evaluate(()=>{__eaglerPC98Options().touchEnabled=true;const input=__eaglerPC98Input;input.pointer({type:'down',id:91,x:.2,y:.5});input.pointer({type:'move',id:91,x:.3,y:.5});});
    const touchStart=await frames[0].evaluate(async()=>(await import('./managed-native-room.mjs')).managedAPI.health().players.find(p=>p.seat===0)?.x);
    await frames[0].evaluate(()=>__eaglerPC98Input.pointer({type:'move',id:91,x:.4,y:.5}));
    await wait(async()=>{const x=await frames[0].evaluate(async()=>(await import('./managed-native-room.mjs')).managedAPI.health().players.find(p=>p.seat===0)?.x);return x>touchStart;},'touch drag moves P1',15000);
    await frames[0].evaluate(()=>{__eaglerPC98Input.pointer({type:'up',id:91,x:.4,y:.5});__eaglerPC98Input.cancelTouch();__eaglerPC98Options().touchEnabled=false;});
    console.log('PASS touch drag moves the native player');}
    for(const frame of frames)await frame.evaluate(()=>{
      const peer=[...globalThis.__th03PeerTransport.peers.values()][0],channel=peer.channel,send=channel.send.bind(channel);
      let delayed=false;channel.send=text=>{const data=JSON.parse(text);if(!delayed&&data.type==='native-rollback-input'&&(data.input&512)){delayed=true;setTimeout(()=>{if(channel.readyState==='open')send(text);},120);}else send(text);};
    });
    await Promise.all(pages.map(page=>page.keyboard.down('KeyZ')));await new Promise(resolve=>setTimeout(resolve,500));await Promise.all(pages.map(page=>page.keyboard.up('KeyZ')));
    if(process.env.TH03_TOUCH_CUSTOM!=='1'){
      await wait(async()=>(await Promise.all(frames.map(frame=>frame.evaluate(async()=>(await import('./managed-native-room.mjs')).managedAPI.health().rollbacks>0)))).every(Boolean),'both clients roll back delayed input',30000);
      console.log('PASS delayed input triggers rollback on both clients');
    }
    const start=await Promise.all(frames.map(frame=>frame.evaluate(async()=>(await import('./managed-native-room.mjs')).managedAPI.health().confirmed)));
    for(let i=0;i<10;i++){
      await wait(async()=>(await Promise.all(frames.map((frame,seat)=>frame.evaluate(async start=>{const s=(await import('./managed-native-room.mjs')).managedAPI.health();return s.confirmed>=start&&s.confirmedInput.every(value=>!(value&32));},start[seat]+i+1)))).every(Boolean),'released rapid fire remains released',15000);
    }
    console.log('PASS release stops rapid fire after rollback');
    if(touchQa)await frames[0].evaluate(()=>__eaglerPC98Options().touchEnabled=true);
    await host.bringToFront();
    if(touchQa)await host.tap('#touchEscape');
    else {await host.keyboard.down('Escape');await new Promise(r=>setTimeout(r,300));await host.keyboard.up('Escape');}
    assert.equal(await host.$('.room-pause-menu'),null,'versus touch Escape must not open the restart-vote menu');
    await wait(async()=>(await Promise.all(frames.map(frame=>frame.evaluate(async()=>(await import('./managed-native-room.mjs')).managedAPI.health().paused)))).every(Boolean),'synchronized native pause',15000);
    assert((await Promise.all(frames.map(frame=>frame.evaluate(async()=>(await import('./managed-native-room.mjs')).managedAPI.health().pause.owner)))).every(owner=>owner===0));
    await pages[1].bringToFront();await pages[1].keyboard.press('ArrowDown',{delay:250});await new Promise(r=>setTimeout(r,500));
    assert.equal(await frames[0].evaluate(async()=>(await import('./managed-native-room.mjs')).managedAPI.health().pause.choice),0,'other player cannot control menu');
    await host.bringToFront();await host.keyboard.press('ArrowDown',{delay:250});
    await wait(async()=>(await Promise.all(frames.map(frame=>frame.evaluate(async()=>(await import('./managed-native-room.mjs')).managedAPI.health().pause.choice)))).every(choice=>choice===1),'synchronized pause selection',10000);
    await frames[0].waitForFunction(()=>{
      const surface=document.querySelector('#versus-pause-surface'),game=document.querySelector('#canvas');
      const r=surface.getBoundingClientRect(),g=game.getBoundingClientRect(),scale=Math.min(g.width/640,g.height/400);
      return !surface.hidden&&surface.width===Math.round(r.width*devicePixelRatio)&&surface.height===Math.round(r.height*devicePixelRatio)
        && Math.abs(r.width-640*scale)<1&&Math.abs(r.height-400*scale)<1
        && Math.abs(r.left+r.width/2-g.left-g.width/2)<1&&Math.abs(r.top+r.height/2-g.top-g.height/2)<1
        && document.elementFromPoint(r.left+160*scale,r.top+120*scale)===game;
    },{timeout:10000});
    await host.screenshot({path:resolve(out,'native-pause-menu.png')});
    const box=await (await frames[0].$('#canvas')).boundingBox();assert(await frames[0].evaluate(()=>document.querySelector('#cover').hidden),'game cover is hidden');if(touchQa){const scale=Math.min(box.width/640,box.height/400),x=box.x+(box.width-640*scale)/2+160*scale,y=box.y+(box.height-400*scale)/2+120*scale,cdp=await host.createCDPSession();await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y,id:3}]});await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await cdp.detach();}else await host.mouse.click(box.x+box.width*160/640,box.y+box.height*120/400);
    await wait(async()=>(await Promise.all(frames.map(frame=>frame.evaluate(async()=>!(await import('./managed-native-room.mjs')).managedAPI.health().paused)))).every(Boolean),'synchronized native resume',15000);
    await Promise.all(frames.map(frame=>frame.waitForFunction(()=>document.querySelector('#versus-pause-surface').hidden,{timeout:10000})));
    console.log('PASS native pause ownership, selection and mouse resume');
    await pages[1].bringToFront();await pages[1].keyboard.press('Escape',{delay:250});
    await wait(async()=>(await Promise.all(frames.map(frame=>frame.evaluate(async()=>{const s=(await import('./managed-native-room.mjs')).managedAPI.health();return s.pause.owner===1&&s.pause.allowed;})))).every(Boolean),'guest pause for surrender',15000);
    await pages[1].keyboard.press('ArrowDown',{delay:250});await pages[1].keyboard.press('KeyZ',{delay:250});
    await wait(async()=>(await Promise.all(frames.map(frame=>frame.evaluate(async()=>{const s=(await import('./managed-native-room.mjs')).managedAPI.health();return !s.paused&&s.players.length<2;})))).every(Boolean),'round surrender settles',15000);
    console.log('PASS guest round surrender');
    await wait(async()=>(await Promise.all(frames.map(frame=>frame.evaluate(async()=>{const s=(await import('./managed-native-room.mjs')).managedAPI.health();return s.scene===9&&s.players.length===2;})))).every(Boolean),'next native round',30000);
    await pages[1].keyboard.press('Escape',{delay:250});
    await wait(async()=>(await Promise.all(frames.map(frame=>frame.evaluate(async()=>{const s=(await import('./managed-native-room.mjs')).managedAPI.health();return s.pause.owner===1&&s.pause.allowed;})))).every(Boolean),'guest pause for match surrender',15000);
    await frames[1].evaluate(()=>{__eaglerPC98Options().touchEnabled=true;__eaglerPC98Input.pointer({type:'down',id:92,x:480/640,y:212/400});});
    await wait(async()=>(await Promise.all(frames.map(frame=>frame.evaluate(async()=>{const s=(await import('./managed-native-room.mjs')).managedAPI.health();return !s.paused&&s.players.length<2;})))).every(Boolean),'touch match surrender settles',15000);
    await wait(async()=>(await Promise.all(frames.map(frame=>frame.evaluate(async()=>(await import('./managed-native-room.mjs')).managedAPI.health().scene!==9)))).every(Boolean),'match result transition',30000);
    const winFrames=await Promise.all(frames.map(async frame=>(await frame.waitForFunction(async()=>{
      const state=(await import('./managed-native-room.mjs')).managedAPI.health();
      return state.scene===12&&state.confirmed;
    },{timeout:10000})).jsonValue()));
    await Promise.all(frames.map((frame,seat)=>frame.waitForFunction(async at=>{
      const state=(await import('./managed-native-room.mjs')).managedAPI.health();
      return state.scene===12&&state.confirmed>=at+420;
    },{timeout:15000},winFrames[seat])));
    // No host input: only P2 can close this quote and return both peers.
    await pages[1].bringToFront();
    await pages[1].keyboard.press('KeyZ',{delay:250});
    await wait(async()=>(await Promise.all(frames.map(frame=>frame.evaluate(async()=>(await import('./managed-native-room.mjs')).managedAPI.health().scene===3)))).every(Boolean),'P2 alone dismisses the winner dialogue on both peers',5000);
    console.log('PASS P2 alone dismisses the winner dialogue on both peers');
    await wait(async()=>frames[0].evaluate(()=>[...__eaglerPC98Files.memory.keys()].some(k=>k.endsWith('.th03r'))),'native replay persisted',15000);
    const results=events[0].filter(e=>e.event==='runtime-info'&&e.match?.game==='th03'&&e.match?.winner!==undefined);assert.equal(results.length,1,'one score update for completed match');assert.equal(results[0].match.winner,0,'guest match surrender gives host the win');
    await lobbyScore('1:0');await lobby.close();
    console.log('PASS the same lobby receives VS, 0:0 and then 1:0 without reloading');
    for(const frame of frames){const replay=await frame.evaluate(async()=>{const path=[...__eaglerPC98Files.memory.keys()].find(k=>k.endsWith('.th03r'));if(!path)return null;const data=await (await import('./native-replay.mjs')).decodeReplay(__eaglerPC98Files.memory.get(path));return {path,rows:data.rows.length,native:data.native.length,sharedIntermission:data.sharedIntermission,shortKnockback:data.shortKnockback};});assert(replay?.rows>0&&replay.native>0,'native replay contains input stream and V14 document');assert.equal(replay.sharedIntermission,true,'new replays use the same scene input mapping as live play');assert.equal(replay.shortKnockback,false,'new replays use the same hit recovery as live play');}
    const replayPath=await frames[0].evaluate(()=>[...__eaglerPC98Files.memory.keys()].find(k=>k.endsWith('.th03r')));
    await frames[0].evaluate(async path=>{const api=(await import('./managed-native-room.mjs')).managedAPI;api.stop();__eaglerPC98Options().replayViewer=true;await api.start({options:__eaglerPC98Options(),music:'none',language:'ja'});const description=await api.playback({action:'inspect',path});if(!description.description.stages.length)throw Error('missing replay description');await api.playback({action:'open',path,stage:0});},replayPath);
    await wait(async()=>frames[0].evaluate(async()=>(await import('./managed-native-room.mjs')).managedAPI.health().gameFrame>120),'native replay advances',15000);
    await frames[0].evaluate(async()=>{const api=(await import('./managed-native-room.mjs')).managedAPI;await api.playback({action:'pause'});await api.playback({action:'seek',value:30});});
    await wait(async()=>frames[0].evaluate(async()=>(await import('./managed-native-room.mjs')).managedAPI.health().gameFrame===30),'native replay seeks',15000);
    await frames[0].evaluate(async()=>{const api=(await import('./managed-native-room.mjs')).managedAPI;const result=await api.playback({action:'rate',value:8});if(result.playback.rate!==8)throw Error('replay speed failed');await api.playback({action:'play'});});
    await wait(async()=>frames[0].evaluate(async()=>(await import('./managed-native-room.mjs')).managedAPI.health().gameFrame>50),'native replay resumes after seek',15000);
    console.log('PASS native replay persisted, plays and seeks');
    console.log('PASS touch match surrender and native result');break;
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
