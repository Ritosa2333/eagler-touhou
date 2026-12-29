import {multiplayer} from '../target.mjs';
import test from 'node:test';import assert from 'node:assert/strict';import {createServer} from 'node:http';import {readFile,mkdir,writeFile,readdir} from 'node:fs/promises';import {resolve} from 'node:path';
import {launchBrowser} from '../../../../tools/browser/launch.mjs';import {root,report,sha} from '../cpp/helpers.mjs';
test('TH17 complete application traverses its real menus, run, pause, replay and return paths',async()=>{
 const files=new Map();for(const name of (await readdir(resolve(root,'reference/assets'))).filter(n=>/\.(anm|ecl|msg|std|sht|rpy|wav|fmt|txt|png)$/.test(n)))files.set('/assets/'+name,resolve(root,'reference/assets',name));
 assert.ok(process.env.TH17_SHARED_FONT_ROOT,'Set TH17_SHARED_FONT_ROOT to the shared MS Gothic and Unifont directory');
 for(const name of ['msgothic.ttc','unifont.otf'])files.set('/'+name,resolve(process.env.TH17_SHARED_FONT_ROOT,name));
 files.set('/fonts/cp932.bin',resolve(root,'assets/sdl-native/fonts/cp932.bin'));
 for(const name of (await readdir(resolve(root,'assets/music'))).filter(n=>n.endsWith('.ogg')))files.set('/music/'+name,resolve(root,'assets/music',name));
 const html='<!doctype html><meta charset="utf-8"><style>body{margin:0;background:#222}canvas{display:block}</style><canvas id="canvas" width="640" height="480"></canvas><script type="module">import create from "/module.mjs";window.fixture=await create({canvas:document.querySelector("canvas")});</script>';
 const server=createServer(async(req,res)=>{try{const name=new URL(req.url,'http://localhost').pathname;res.setHeader('Cross-Origin-Opener-Policy','same-origin');res.setHeader('Cross-Origin-Embedder-Policy','require-corp');if(name==='/'){res.setHeader('Content-Type','text/html');res.end(html);return;}const file=name==='/module.mjs'?resolve(root,'artifacts/sdl-application/th17-application.mjs'):name==='/th17-application.wasm'?resolve(root,'artifacts/sdl-application/th17-application.wasm'):files.get(name);if(!file){res.writeHead(404).end(name);return;}res.setHeader('Content-Type',name.endsWith('.mjs')?'text/javascript':name.endsWith('.wasm')?'application/wasm':'application/octet-stream');res.end(await readFile(file));}catch(e){res.writeHead(500).end(String(e));}});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));let browser;const observations=[],errors=[];await mkdir(resolve(root,'artifacts/browser'),{recursive:true});
 try{browser=await launchBrowser();for(const scale of (process.env.TH17_APP_SCALE??'1,2').split(',').map(Number)){
  const context=await browser.newContext({viewport:{width:1280,height:960},hasTouch:scale===2,deviceScaleFactor:1}),page=await context.newPage();page.on('pageerror',e=>errors.push(String(e)));await page.goto('http://127.0.0.1:'+server.address().port);await page.waitForFunction(()=>window.fixture,{timeout:90000});
  await page.evaluate(async({paths,scale})=>{
   const c=fixture;for(const dir of ['/assets','/fonts','/music'])c.FS.mkdir(dir);for(let at=0;at<paths.length;at+=8)await Promise.all(paths.slice(at,at+8).map(async path=>{const r=await fetch(path);if(!r.ok)throw Error('Missing '+path);c.FS.writeFile(path,new Uint8Array(await r.arrayBuffer()));}));
   window.decode=p=>new TextDecoder().decode(c.HEAPU8.subarray(p,c.HEAPU8.indexOf(0,p)));window.state=()=>{const p=c._application_state()>>>2;return Array.from(c.HEAP32.subarray(p,p+16));};window.pause=()=>{const p=c._application_pause_state()>>>2;return Array.from(c.HEAP32.subarray(p,p+7));};
   window.world=()=>{const p=c._application_world_state()>>>2;return Array.from(c.HEAP32.subarray(p,p+24));};
   window.step=(pressed=0,repeated=0,held=pressed)=>{if(!c._application_step(held,pressed,repeated,60,0))throw Error(decode(c._application_error())+' state='+state());return state();};window.settle=(n=40)=>{for(let i=0;i<n;i++)step();};
   window.ready=(screen,limit=240)=>{for(let i=0;i<limit;i++){const s=step();if(s[0]===0&&s[8]===screen&&s[9]===2)return s;}throw Error('Title not ready '+screen+' '+state());};window.choose=(cursor,screen)=>{c._application_title_select(cursor);step(1);return ready(screen);};
   window.waitFor=(condition,limit=240)=>{for(let i=0;i<limit;i++){step();if(condition())return;}throw Error('Application transition timeout '+state()+' pause='+pause());};
   if(!c._application_initialize(0,scale))throw Error(decode(c._application_error()));ready(1);settle(80);
  },{paths:[...files.keys()],scale});
  const inspect=async kind=>{const value=await page.evaluate(()=>{const c=fixture,p=c._application_pixels(),s=c._application_graphics_stats()>>>2;return{state:state(),pause:pause(),music:decode(c._application_music()),pixels:Array.from(c.HEAPU8.subarray(p,p+640*480*4)),stats:Array.from(c.HEAPU32.subarray(s,s+17)),canvas:[document.querySelector('canvas').width,document.querySelector('canvas').height]};});const pixels=Buffer.from(value.pixels);delete value.pixels;let visible=0;for(let i=0;i<pixels.length;i+=4)if(pixels[i]||pixels[i+1]||pixels[i+2])visible++;const entry={kind,scale,...value,visible,pixelSha256:sha(pixels)};observations.push(entry);await writeFile(resolve(root,'artifacts/browser/application-observed.json'),JSON.stringify({observations,errors},null,2)+'\n');await page.locator('canvas').screenshot({path:resolve(root,`artifacts/browser/application-${scale}x-${kind}.png`)});assert.deepEqual(value.canvas,[640*scale,480*scale]);assert.ok(visible>40000,kind+' visible content');assert.equal(value.stats[7],0);return entry;};
  await inspect('main');
  if (!multiplayer) {
    await page.evaluate(()=>{
     for(let entry=0;entry<16;entry++){
      fixture._application_title_select(8);step(1);
      waitFor(()=>state()[0]===0&&state()[8]===17);
      settle(60);step(0x20);settle(30);step(0x102);ready(1);settle();
     }
    });await inspect('manual-reentry');
  }
  await page.evaluate(()=>{choose(7,3);settle();});await inspect('options');await page.evaluate(()=>{choose(2,4);settle();fixture._application_title_select(5);step(0x102);ready(3);step(0x102);step(0x102);ready(1);settle();});
  await page.evaluate(()=>{choose(6,14);settle(100);step(1);settle(20);step(0x102);ready(1);settle(50);});await inspect('music-return');
  await page.evaluate(()=>{choose(0,5);choose(1,6);choose(0,7);fixture._application_title_select(0);step(1);waitFor(()=>state()[0]===1);settle(120);fixture._application_test_protection(60000);});const stage=await inspect('stage');assert.equal(stage.state[2],1);
  await page.evaluate(()=>{step(0x100);waitFor(()=>pause()[1]===6);});await inspect('pause');
  await page.evaluate(()=>{step(0x100);waitFor(()=>pause()[0]===0);settle(30);fixture._application_complete_stage();waitFor(()=>state()[2]===2);waitFor(()=>state()[5]>=60);fixture._application_test_protection(60000);});await inspect('stage-two');
  await page.evaluate(()=>{step(0x100);waitFor(()=>pause()[1]===6);step(0x20);step(1);waitFor(()=>pause()[1]===7&&pause()[6]>=31);step(0x10);step(1);waitFor(()=>state()[0]===0);ready(1);settle(100);});const title=await inspect('game-return');assert.equal(title.music,'th17_01.wav');
  await page.evaluate(()=>{fixture._application_title_select(8);step(1);waitFor(()=>state()[0]===0&&state()[8]===17);settle(60);step(0x20);settle(30);step(0x102);waitFor(()=>state()[0]===0&&state()[8]===1);ready(1);settle();});await inspect('manual-return');
  if(process.env.TH17_APP_EXTENDED){
   await page.evaluate(()=>{choose(0,5);choose(0,6);choose(0,7);fixture._application_title_select(0);step(1);waitFor(()=>state()[0]===1);window.recorded=[];let previous=0;for(let i=0;i<1200;i++){const held=1|8|(i%240<60?0x40:i%240<180?0x80:0x40);step(held&~previous,0,held);previous=held;recorded.push(world().slice(0,18));}window.recordedCamera=Array.from(new Float32Array(fixture.HEAPU8.buffer,fixture._application_camera_state(),35));});
   await inspect('recorded-stage');
   await page.evaluate(()=>{step(0x100);waitFor(()=>pause()[1]===6);step(0x20);step(0x20);step(1);waitFor(()=>pause()[1]===9&&pause()[6]>=31);step(0x10);step(1);waitFor(()=>pause()[1]===11&&pause()[6]>=12);step(1);waitFor(()=>pause()[1]===12&&pause()[6]>=12);fixture._application_name_select(90);step(1);waitFor(()=>pause()[1]===11);});
   const recordedFile=await page.evaluate(()=>{const path='/save/replay/th17_01.rpy';return{path,bytes:Array.from(fixture.FS.readFile(path)),camera:recordedCamera};});
   await writeFile(resolve(root,'artifacts/browser/application-recorded.rpy'),Buffer.from(recordedFile.bytes));
   await page.evaluate(()=>{settle(12);step(0x102);waitFor(()=>state()[0]===0);ready(1);settle(60);const c=fixture,p=c._malloc(32);c.HEAPU8.set(new TextEncoder().encode('th17_01.rpy\0'),p);if(!c._application_test_replay(p,1))throw Error('Recorded replay launch failed');c._free(p);waitFor(()=>state()[0]===1);window.replayed=[];for(let i=0;i<recorded.length;i++){step();replayed.push(world().slice(0,18));}});
   const playback=await page.evaluate(()=>({recorded,replayed,camera:recordedCamera}));assert.deepEqual(playback.replayed,playback.recorded,'Application recording must reproduce the same actual world every frame');
   observations.push({kind:'live-replay-roundtrip',scale,frames:playback.recorded.length,camera:playback.camera});
   await inspect('replayed-stage');
   await page.evaluate(()=>{step(0x100);waitFor(()=>pause()[1]===6);step(0x20);step(1);waitFor(()=>state()[0]===0);ready(12);step(0x102);ready(1);fixture._application_unlock();settle(30);choose(5,10);choose(0,11);settle(60);});await inspect('player-data');
   await page.evaluate(()=>{step(0x102);ready(10);choose(1,11);settle(60);step(1);settle(20);});await inspect('spell-data');
   await page.evaluate(()=>{step(0x102);ready(10);fixture._application_title_select(2);step(1);waitFor(()=>state()[8]===23);settle(60);});await inspect('trophies');
   await page.evaluate(()=>{step(0x102);ready(10);step(0x102);ready(1);choose(1,5);choose(0,6);choose(0,7);fixture._application_title_select(0);step(1);waitFor(()=>state()[0]===1);settle(600);});const extra=await inspect('extra');assert.equal(extra.state[2],7);assert.equal(extra.state[3],4);
  }
  await page.evaluate(()=>{fixture._application_close();});await context.close();
 }
 assert.deepEqual(errors,[]);report('sdl-application',{passed:true,completeGame:false,wasmSha256:sha(await readFile(resolve(root,'artifacts/sdl-application/th17-application.wasm'))),observations,scope:'Full C++ application composition with real title, audio commands, two stage lifecycles, offscreen pause capture, menu restoration, configuration and manual PNG uploads. Software Chromium GPU with emulated touch only; native replay synchronization and physical phone acceptance remain separate.'});
 }finally{await browser?.close();await new Promise(r=>server.close(r));}
});
