import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {buildControls} from './build-controls.mjs';

export async function adaptControls({patch,replaceOnce,output,port,runtime}) {
  runtime.push(...await buildControls(port,output));
  const bridge=await readFile(resolve(port,'src/multiplayer/RoomWeb.mjs'),'utf8');
  await patch('netplay/runtime-core.js',text=>{
    const start=text.indexOf('  step(inputs){'),end=text.indexOf('  checksum(){',start);
    if(start<0||end<0)throw Error('TH01 simulation API changed');
    return text.slice(0,start)+`  step(inputs){return this.controls.advance(inputs);}
`+text.slice(end).replace('  checksum(){',`  checksum(){
    if(this.controls)return {type:'hash',frame:this.frame,hash:this.controls.checksum().toString(16).padStart(8,'0'),memory:true};`)+
      '\n'+bridge;
  });
  const importControls=text=>replaceOnce(text,'import {NativeSimulation}','import {NativeSimulation,installControls}','TH01 control import');
  await patch('netplay/simulation-worker.js',text=>{
    text=replaceOnce(importControls(text),'simulation.reset();',
      'installControls(simulation,data.controls);simulation.reset();','TH01 worker input');
    text=replaceOnce(text,'memory,previous:simulation.previous.slice(),resultFrames:simulation.resultFrames,pauseWait:simulation.pauseWait',
      'memory,controls:simulation.controls.capture()','TH01 worker snapshot');
    return replaceOnce(text,'simulation.frame=data.frame;simulation.previous=saved.previous.slice();simulation.resultFrames=saved.resultFrames;simulation.pauseWait=saved.pauseWait;',
      'simulation.controls.restore(data.frame,saved.controls);','TH01 worker restore');
  });
  await patch('netplay/runtime-worker-client.js',text=>replaceOnce(text,
    "this.call('init',{module,rendererURL,","this.call('init',{module,controls:await WebAssembly.compile(sources.get('room-controls.wasm')),rendererURL,",
    'TH01 verified worker controls'));
  await patch('netplay/runtime.js',text=>{
    text=replaceOnce(importControls(text),'let binary,rendererSource;','let binary,rendererSource,controls;','TH01 local runtime');
    text=replaceOnce(text,"if(name==='game.wasm')binary=bytes;",
      "if(name==='game.wasm')binary=bytes;if(name==='room-controls.wasm')controls=bytes;",'TH01 runtime controls');
    return replaceOnce(text,'this.reset();this.present();','installControls(this,await WebAssembly.compile(controls));this.reset();this.present();',
      'TH01 runtime control state');
  });
  await patch('replay/native-worker.js',text=>{
    text=replaceOnce(importControls(text),'let binary;','let binary,controls;','TH01 replay runtime');
    text=replaceOnce(text,"if(path==='game.wasm')binary=b;",
      "if(path==='game.wasm')binary=b;if(path==='room-controls.wasm')controls=b;",'TH01 replay controller');
    return replaceOnce(text,'simulation.reset();','installControls(simulation,await WebAssembly.compile(controls));simulation.reset();','TH01 replay input');
  });
}
