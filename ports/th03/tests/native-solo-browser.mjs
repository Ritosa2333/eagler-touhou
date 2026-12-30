// Full Launcher, Package Store and native TH03 runtime (requires scripts/dev.mjs).
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {findChromiumExecutable} from '../../../launcher/lib/chromium-executable.mjs';
import {measureSelectionLatency} from './selection-latency.mjs';
const require=createRequire(new URL('../../../launcher/package.json',import.meta.url)),puppeteer=require('puppeteer-core');
const replayQa=process.env.TH03_REPLAY_QA==='1',focusQa=process.env.TH03_FOCUS_QA==='1',akyuQa=process.env.TH03_AKYU_QA==='1';
const titleQa=process.env.TH03_TITLE_QA==='1';
const fromFm=process.env.TH03_AKYU_FROM_FM==='1';
const base=process.env.PC98_LAUNCHER_URL||'http://127.0.0.1:18330/';
const out=resolve(import.meta.dirname,'../.cache/launcher-browser');await mkdir(out,{recursive:true});
const browser=await puppeteer.launch({executablePath:await findChromiumExecutable(),headless:true,args:['--enable-unsafe-swiftshader','--autoplay-policy=no-user-gesture-required','--disable-background-timer-throttling']});
const page=await browser.newPage();await page.setViewport({width:1360,height:900});
const errors=[],events=[],downloadedTracks=new Set();page.on('pageerror',e=>{errors.push(e.message);console.error('PAGE',e.message);});
page.on('requestfinished',request=>{
  const match=new URL(request.url()).pathname.match(/\/__development-content\/[^/]+\/(\d{2}\.ogg)$/);
  if(match&&request.response()?.ok())downloadedTracks.add(match[1]);
});
page.on('console',m=>{if(m.type()==='error')console.error('CONSOLE',m.text());});
await page.exposeFunction('recordRuntimeEvent',m=>events.push(m));
await page.evaluateOnNewDocument((replayQa,akyuQa)=>{
  if(window===window.top)localStorage.setItem('eagler-touhou-first-use-notice-seen-v1','1');
  if(replayQa&&location.pathname.endsWith('/th03.html')){const nativeSetInterval=window.setInterval;window.setInterval=(fn,delay,...args)=>nativeSetInterval(fn,delay>17&&delay<18?1:delay,...args);}
  if(akyuQa&&location.pathname.endsWith('/th03.html')){
    const pcm=window.__th03EffectsProbe={buffers:0,audible:0};
    const start=AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start=function(...args){
      if(this.buffer){
        pcm.buffers++;
        for(let channel=0;channel<this.buffer.numberOfChannels;channel++){
          if(this.buffer.getChannelData(channel).some(sample=>sample!==0)){pcm.audible++;break;}
        }
      }
      return start.apply(this,args);
    };
    window.Audio=class extends window.Audio{
      constructor(...args){
        super(...args);
        const context=new AudioContext(),analyser=context.createAnalyser();
        context.createMediaElementSource(this).connect(analyser).connect(context.destination);
        void context.resume();
        window.__th03AlbumProbe={element:this,level(){
          const samples=new Float32Array(analyser.fftSize);analyser.getFloatTimeDomainData(samples);
          return Math.sqrt(samples.reduce((sum,value)=>sum+value*value,0)/samples.length);
        }};
      }
    };
  }
  addEventListener('message',e=>{if(e.data?.protocol==='eagler-touhou/1')window.recordRuntimeEvent(e.data);});
  window.__keyProbe=[];
  const post=Worker.prototype.postMessage;
  Worker.prototype.postMessage=function(message,...rest){
    if(message?.method==='key')window.__keyProbe.push(message.args[0]);
    return post.call(this,message,...rest);
  };
},replayQa||focusQa,akyuQa);
try{
  await page.goto(base+'?test=th03');
  await page.waitForFunction(()=>window.__eaglerBoot?.done===true,{timeout:45000});
  await page.waitForSelector('.book-game-link[data-game="th03"]',{visible:true,timeout:45000});
  console.log('Launcher TH03 card ready');
  await page.$eval('.book-game-link[data-game="th03"]',link=>link.click());
  await page.waitForSelector('.book-game-detail[data-game-detail="th03"] #launch',{visible:true});
  await page.waitForSelector('#launch:enabled');
  await page.click('#launch');
  const download='.game-install-dialog [data-install-action="download"]:enabled';
  await page.waitForSelector(download,{visible:true});
  if(akyuQa){
    const option='.install-resource-music [role="checkbox"]';
    await page.waitForSelector(option,{visible:true});
    const checked=(await page.$eval(option,node=>node.getAttribute('aria-checked')))==='true';
    if(checked===fromFm)await page.click(option);
  }
  await page.click(download);
  await page.waitForSelector('.game-install-dialog',{hidden:true,timeout:90000});
  if(akyuQa&&!fromFm){
    const until=Date.now()+90000;
    while(downloadedTracks.size<21&&Date.now()<until)await new Promise(resolve=>setTimeout(resolve,150));
    assert.equal(downloadedTracks.size,21,'the shared install checkbox downloads all 21 tracks before launch');
  }
  await page.waitForSelector('#launch:enabled',{timeout:90000});
  await page.click('#gameSettingsOpen');
  await page.waitForSelector('#musicSelect-trigger',{visible:true});
  console.log('music',await page.$$eval('#musicSelect option',nodes=>nodes.map(n=>({value:n.value,disabled:n.disabled}))));
  if(akyuQa&&!fromFm)assert.equal(await page.$eval('#musicSelect',node=>node.value),'ogg-akyu','the installer selects Akyu');
  else await page.select('#musicSelect','ogg-stream');
  await page.click('.book-game-settings-back');
  await page.waitForFunction(()=>document.querySelector('#launch')?.disabled===false);
  await page.click('#launch');
  const deadline=Date.now()+120000;let lastLog=0;
  while(Date.now()<deadline&&!events.some(e=>e.event==='first-frame')){
    await page.evaluate(()=>{document.querySelector('#decisionDialog[open] #decisionConfirm')?.click();document.querySelector('#touchHelpClose')?.click();});
    if(events.some(e=>e.event==='error'))throw Error(JSON.stringify(events.filter(e=>e.event==='error')));
    if(Date.now()-lastLog>10000){console.log('Launcher status',await page.evaluate(()=>document.body.innerText.slice(-1200)));lastLog=Date.now();}
    await new Promise(r=>setTimeout(r,200));
  }
  assert(events.some(e=>e.event==='first-frame'),'full Launcher must present a real frame');
  const frame=page.frames().find(frame=>frame.url().includes('runtimeEpoch='));
  assert(frame,'runtime frame must exist');
  assert.equal(await frame.$('.masthead'),null,'runtime must not contain the standalone page');
  const info=events.find(e=>e.event==='runtime-info');assert.equal(info.renderer,'Native TH03');
  const state=await frame.evaluate(async()=>(await import('./managed-native-solo.mjs')).managedAPI.health());assert(state.running&&state.gameFrame>0);
  const canvas=await frame.$('canvas');await canvas.screenshot({path:resolve(out,'native-solo.png')});
  if(titleQa){
    // Exercise the Chinese launcher default, without changing its language.
    assert.equal(events.find(event=>event.command==='configure')?.language,'lang_zh-hans');
    const waitFrames=target=>frame.waitForFunction(async target=>
      (await import('./managed-native-solo.mjs')).managedAPI.health().gameFrame>=target,{},target);
    await waitFrames(230);
    await canvas.focus();
    const start=await frame.evaluate(async()=>(await import('./managed-native-solo.mjs')).managedAPI.health().gameFrame);
    await page.keyboard.down('Enter');
    await waitFrames(start+5);
    await page.keyboard.up('Enter');
    await waitFrames(start+50);
    const {digest,png}=await canvas.evaluate(async node=>{
      const rgba=node.getContext('2d').getImageData(0,0,640,400).data;
      const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',rgba)),n=>n.toString(16).padStart(2,'0')).join('');
      return {digest,png:node.toDataURL().split(',')[1]};
    });
    await writeFile(resolve(out,'launcher-title-native.png'),Buffer.from(png,'base64'));
    await page.screenshot({path:resolve(out,'launcher-title-visible.png')});
    assert.equal(digest,'cc5d733e92392dec99ddc57b40135313a9ddf1e89a9e936b5583162e28f39ff4',
      'Chinese default through the real Launcher matches the pre-change 640×400 title frame');
    console.log('PASS original TH03 title on the real Launcher with its Chinese default');
  }
  if(akyuQa){
    const waitAudio=async (scene,track)=>{
      const result=await frame.waitForFunction(async (scene,track)=>{
        const state=(await import('./managed-native-solo.mjs')).managedAPI.health();
        const probe=window.__th03AlbumProbe;
        if(!probe||state.scene!==scene||!state.audio.musicPlaying||
          (track?state.audio.music!==track:!(/^(?:0[0-8]mm|dec)$/.test(state.audio.music))))return false;
        const {element}=probe,level=probe.level();
        return element.src.startsWith('blob:')&&element.currentTime>.35&&level>.0001
          &&{track:state.audio.music,currentTime:element.currentTime,rms:level};
      },{timeout:20000},scene,track);
      console.log('PASS decoded installed Akyu audio',await result.jsonValue());
    };
    assert.equal(await frame.evaluate(()=>__eaglerPC98Content.optional.size),21);
    await frame.evaluate(async()=>(await import('./managed-native-solo.mjs')).managedAPI.unlock());
    if(fromFm){
      assert.equal(await frame.evaluate(()=>__eaglerPC98Options().musicSource),'original');
      await frame.waitForFunction(async()=>{
        const {audio}=(await import('./managed-native-solo.mjs')).managedAPI.health();
        return audio.music==='op'&&audio.musicPlaying&&!window.__th03AlbumProbe;
      });
    }else{
      await waitAudio(1,'op');
      if(!titleQa){
        // With no menu input whatsoever, the album should be the only
        // audible source, even though the core keeps submitting PCM.
        await frame.waitForFunction(()=>__th03EffectsProbe.buffers>=150,{timeout:10000});
        const {audible}=await frame.evaluate(()=>__th03EffectsProbe);
        assert.equal(audible,0,'title BGM must not leak into native game-effect audio');
        console.log('PASS installed Akyu title music with silent native game-effect PCM');
      }
    }
    await frame.waitForFunction(async()=>(await import('./managed-native-solo.mjs')).managedAPI.health().gameFrame>=150);
    await canvas.focus();
    const waitFrames=async target=>frame.waitForFunction(async target=>{
      const state=(await import('./managed-native-solo.mjs')).managedAPI.health();
      return !state.running||state.gameFrame>=target;
    },{},target).then(async()=>{
      assert((await frame.evaluate(async()=>(await import('./managed-native-solo.mjs')).managedAPI.health())).running,'TH03 is still running');
    });
    const press=async key=>{
      const tick=await frame.evaluate(async()=>(await import('./managed-native-solo.mjs')).managedAPI.health().gameFrame);
      await page.keyboard.down(key);
      await waitFrames(tick+5);
      await page.keyboard.up(key);
      await waitFrames(tick+30);
    };
    if(fromFm){
      // Open the menu and highlight Option, as in the native story browser test.
      for(let i=0;i<7;i++)await press('ArrowDown');
    }else{
      await waitFrames(220);
      await press('Enter');
    }
    const title=await canvas.evaluate(node=>node.toDataURL().split(',')[1]);
    await writeFile(resolve(out,'native-title.png'),Buffer.from(title,'base64'));
    if(fromFm){
      for(const key of ['KeyZ','ArrowDown','ArrowDown','ArrowDown','KeyZ',
        'ArrowDown','ArrowDown','ArrowDown','ArrowLeft'])await press(key);
      await waitAudio(2,'op');
      await press('Escape');await press('Escape');
      await waitAudio(1,'op');
      await press('ArrowDown');await press('ArrowDown');
    }
    await page.keyboard.press('Enter',{delay:150}); // Select Start.
    await waitAudio(3,'select');
    if(process.env.TH03_SELECTION_QA==='1')await measureSelectionLatency(page,frame);
    const selection=await frame.evaluate(async()=>(await import('./managed-native-solo.mjs')).managedAPI.health().gameFrame);
    await frame.waitForFunction(async selection=>(await import('./managed-native-solo.mjs')).managedAPI.health().gameFrame>=selection+60,{},selection);
    await page.keyboard.press('KeyX',{delay:100});
    await frame.waitForFunction(async()=>(await import('./managed-native-solo.mjs')).managedAPI.health().scene!==3);
    await new Promise(r=>setTimeout(r,850));
    await page.keyboard.press('Enter',{delay:150});
    await waitAudio(9,null);
    assert.deepEqual(events.filter(e=>e.event==='music-error'),[]);
  }else{
    await page.keyboard.press('KeyZ',{delay:150});await new Promise(r=>setTimeout(r,1000));
  }
  assert((await frame.evaluate(async()=>(await import('./managed-native-solo.mjs')).managedAPI.health().gameFrame))>state.gameFrame);
  assert(!events.some(e=>e.event==='error'));assert.deepEqual(errors,[]);console.log('PASS main launcher runs native TH03 solo');
  if(focusQa){
   await frame.evaluate(()=>{const input=__eaglerPC98Input;let n=0;input.sample=()=>{n++;return n>300&&n%100<8?512:0;};});
   await frame.waitForFunction(async()=>(await import('./managed-native-solo.mjs')).managedAPI.health().player?.x>=0,{timeout:60000});
   await frame.evaluate(()=>{__eaglerPC98Input.sample=()=>64;__eaglerPC98Options().focusHitboxEnabled=true;});
   await frame.waitForFunction(async()=>(await import('./managed-native-solo.mjs')).managedAPI.health().player?.focused,{timeout:10000});await new Promise(r=>setTimeout(r,200));
   const marked=await frame.evaluate(async()=>{const p=(await import('./managed-native-solo.mjs')).managedAPI.health().player;const ctx=document.querySelector('#canvas').getContext('2d');return {p,pixels:Array.from(ctx.getImageData(p.x-4,p.y-4,13,13).data)};});
   await canvas.screenshot({path:resolve(out,'native-focus-point.png')});
   await frame.evaluate(()=>__eaglerPC98Options().focusHitboxEnabled=false);await new Promise(r=>setTimeout(r,150));
   const hidden=await frame.evaluate(async()=>{const p=(await import('./managed-native-solo.mjs')).managedAPI.health().player;return Array.from(document.querySelector('#canvas').getContext('2d').getImageData(p.x-4,p.y-4,13,13).data);});
   assert.notDeepEqual(marked.pixels,hidden,'focus point switch removes marker');
   await frame.evaluate(()=>{__eaglerPC98Options().alwaysHitbox=true;__eaglerPC98Input.sample=()=>0;});await new Promise(r=>setTimeout(r,150));
   const always=await frame.evaluate(async()=>{const p=(await import('./managed-native-solo.mjs')).managedAPI.health().player;return {p,pixels:Array.from(document.querySelector('#canvas').getContext('2d').getImageData(p.x-4,p.y-4,13,13).data)};});
   assert.equal(always.p.focused,false);assert.notDeepEqual(always.pixels,hidden,'always point overrides focus switch');console.log('PASS native focus point switches and marker');
  }
  if(replayQa){
   await frame.evaluate(async()=>{
    const {managedAPI:api}=await import('./managed-native-solo.mjs');
    const store=__eaglerPC98Files,write=store.write.bind(store);
    store.write=async(path,bytes)=>{
     if(path.endsWith('.th03r')){
      const persisted=()=>store.memory.has(path);
      window.__th03ReplayFlush=Promise.all([api.files({command:'sync'}).then(persisted),api.stop().then(persisted)]);
      await new Promise(resolve=>setTimeout(resolve,100));
     }
     await write(path,bytes);
    };
    let n=0;__eaglerPC98Input.sample=()=>{n++;return n>300&&n%100<8?512:0;};
   });
   let recordedReady=false;for(let n=0;n<96;n++){await new Promise(r=>setTimeout(r,5000));const probe=await frame.evaluate(async()=>({state:(await import('./managed-native-solo.mjs')).managedAPI.health(),files:[...__eaglerPC98Files.memory.keys()]}));if(n%3===0)console.log('solo replay progress',probe);if(probe.files.some(k=>k.endsWith('.th03r'))){recordedReady=true;break;}}assert(recordedReady,'solo replay recorded');
   assert.deepEqual(await frame.evaluate(()=>window.__th03ReplayFlush),[true,true],'sync and stop wait for the replay write');
   const recorded=await frame.evaluate(async()=>{
    const store=await(await import('./managed-storage.mjs')).openUserFiles();
    store.close();
    const path=[...store.memory.keys()].find(k=>k.endsWith('.th03r')),data=await(await import('./native-replay.mjs')).decodeReplay(store.memory.get(path));
    return {path,mode:data.mode,frames:data.rows.length,native:data.native.length,scoreBytes:data.files['YUME.NEW.NEM']?.length,scoreFlags:data.files['YUME.NEW.NEM']?.[31]};
   });
   assert.equal(recorded.mode,'solo');assert(recorded.frames>1000&&recorded.native>0);assert.equal(recorded.scoreBytes,7812,'solo replay captures the initial native score');
   assert.equal(recorded.scoreFlags&1,0,'a fresh solo replay starts with the seven-character roster');
   await frame.evaluate(async path=>{const api=(await import('./managed-native-solo.mjs')).managedAPI;const options={...__eaglerPC98Options(),replayViewer:true};await api.start({options,music:'none'});await api.playback({action:'open',path,stage:0});await api.playback({action:'rate',value:8});},recorded.path);
   await frame.waitForFunction(async()=>(await import('./managed-native-solo.mjs')).managedAPI.health().gameFrame>300,{timeout:30000});
   await frame.evaluate(async()=>{const api=(await import('./managed-native-solo.mjs')).managedAPI;await api.playback({action:'pause'});await api.playback({action:'seek',value:10});});
   await frame.waitForFunction(async()=>(await import('./managed-native-solo.mjs')).managedAPI.health().gameFrame===10,{timeout:30000});
   console.log('PASS native solo recording, playback, speed and seek');
  }
  await frame.evaluate(async()=>{await(await import('./managed-native-solo.mjs')).managedAPI.stop();});
  const savedFiles=await frame.evaluate(()=>[...__eaglerPC98Files.memory.keys()]);
  assert(savedFiles.includes('YUME.NEW.NEM'),'stopping the game waits for the native score to reach IndexedDB');
  console.log('PASS native game exit waits for save persistence');
}catch(error){await page.screenshot({path:resolve(out,'failure.png')});console.error(await page.evaluate(()=>document.body.innerText.slice(-3500)));throw error;}
finally{await writeFile(resolve(out,'result.json'),JSON.stringify({errors,events},null,2));await browser.close();}
