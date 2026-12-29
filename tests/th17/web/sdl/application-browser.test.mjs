import test from 'node:test';import assert from 'node:assert/strict';import {applicationWasm,applicationServer,applicationPage} from './application-fixture.mjs';import {readFile,mkdir,writeFile} from 'node:fs/promises';import {resolve} from 'node:path';
import {launchBrowser} from '../../../../tools/browser/launch.mjs';import {root,report,sha} from '../cpp/helpers.mjs';
test('TH17 complete application traverses its real menus, run, pause, replay and return paths',async()=>{
 const server=await applicationServer();let browser;const observations=[],errors=[];await mkdir(resolve(root,'artifacts/browser'),{recursive:true});
 try{browser=await launchBrowser();for(const scale of (process.env.TH17_APP_SCALE??'1,2').split(',').map(Number)){
  const context=await browser.newContext({viewport:{width:1280,height:960},hasTouch:scale===2,deviceScaleFactor:1});
  const page=await applicationPage(context,server,scale,{initialFrames:80,maxWait:240,errors});
  const inspect=async kind=>{const value=await page.evaluate(()=>{const c=fixture,p=c._application_pixels(),s=c._application_graphics_stats()>>>2;return{state:state(),pause:pause(),music:decode(c._application_music()),pixels:Array.from(c.HEAPU8.subarray(p,p+640*480*4)),stats:Array.from(c.HEAPU32.subarray(s,s+17)),canvas:[document.querySelector('canvas').width,document.querySelector('canvas').height]};});const pixels=Buffer.from(value.pixels);delete value.pixels;let visible=0;for(let i=0;i<pixels.length;i+=4)if(pixels[i]||pixels[i+1]||pixels[i+2])visible++;const entry={kind,scale,...value,visible,pixelSha256:sha(pixels)};observations.push(entry);await writeFile(resolve(root,'artifacts/browser/application-observed.json'),JSON.stringify({observations,errors},null,2)+'\n');await page.locator('canvas').screenshot({path:resolve(root,`artifacts/browser/application-${scale}x-${kind}.png`)});assert.deepEqual(value.canvas,[640*scale,480*scale]);assert.ok(visible>40000,kind+' visible content');assert.equal(value.stats[7],0);return entry;};
  await inspect('main');
  await page.evaluate(()=>{
   for(let entry=0;entry<16;entry++){
    fixture._application_title_select(8);step(1);
    waitFor(()=>state()[0]===0&&state()[8]===17);
    settle(60);step(0x20);settle(30);step(0x102);ready(1);settle();
   }
  });await inspect('manual-reentry');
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
 assert.deepEqual(errors,[]);report('sdl-application',{passed:true,completeGame:false,wasmSha256:sha(await readFile(applicationWasm)),observations,scope:'Full C++ application composition with real title, audio commands, two stage lifecycles, offscreen pause capture, menu restoration, configuration and manual PNG uploads. Software Chromium GPU with emulated touch only; native replay synchronization and physical phone acceptance remain separate.'});
 }finally{await browser?.close();await server.close();}
});
