import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {runtime, ordinaryRuntime} from './paths.mjs';

test('TH15 paired runtime exports, setup identity and bridge retirement', async () => {
  const {multiplayerBuildWords,validateMultiplayerOptions,multiplayerSetupWords,createMultiplayerBridge}=await import(pathToFileURL(resolve(runtime,'multiplayer.mjs')));
  const manifest=JSON.parse(readFileSync(resolve(runtime,'manifest.json')));
  const build=multiplayerBuildWords(manifest);assert.equal(build.length,4);
  const options={netplayMode:'lan',netplayUrl:'ws://localhost/?room=th15mp-test&run=1',netplayPlayer:0,netplayPlayerCount:3,netplayDifficulty:1,netplaySeed:417,netplayLoadouts:[0,1,3].map(character=>({character,shot:0})),netplayInputDelay:2,netplayAdonisMode:1,netplayPredictionLimit:0,netplayPredictionReserve:2};
  const left=await multiplayerSetupWords(options,build),right=await multiplayerSetupWords({...options,netplayPlayer:2},build);
  assert.equal(left.words.length,23);assert.deepEqual(left.words.slice(3),right.words.slice(3));assert.equal(right.words[2],2);
  for(const patch of [{thpracEnabled:true},{netplayPlayerCount:1},{netplayPlayer:3},{netplayAdonisMode:3},{netplayPredictionLimit:1},{netplayInputDelay:10},{netplayInputDelayAuto:true},{netplaySeed:65536},{netplayDifficulty:5},{netplayLoadouts:[0,1,4].map(character=>({character,shot:0}))},{netplayLoadouts:[0,1,3].map(character=>({character,shot:1}))}])assert.throws(()=>validateMultiplayerOptions({...options,...patch}),JSON.stringify(patch));
  for(const mode of [0,2]){
   const configured=await multiplayerSetupWords({...options,netplayAdonisMode:mode,netplayPredictionLimit:12,netplayInputDelayAuto:mode===0},build);
   assert.equal(configured.words[14],mode);assert.equal(configured.words.length,23);
   if(mode===0){assert.equal(configured.words[7],0);assert.equal(configured.words[15],0);}
  }
  assert.throws(()=>multiplayerBuildWords({...manifest,product:'th15'}));
  assert.deepEqual(validateMultiplayerOptions({replayViewer:true}),{replay:true});
  assert.throws(()=>validateMultiplayerOptions({...options,replayViewer:true}));
  const exports=WebAssembly.Module.exports(new WebAssembly.Module(readFileSync(resolve(runtime,'th15.wasm')))).map(e=>e.name);
  assert.ok(exports.includes('th15_mp_start'));assert.ok(exports.includes('th15_mp_replay_load'));
  assert.ok(exports.includes('th15_mp_wake'));
  assert.ok(!exports.some(n=>/^th15_probe|^th15_check_|^th15_spectator_lab_|^application_/.test(n)));
  // Receive callbacks belong to one launch. Retired callbacks must not wake the
  // next session even when the same Runtime and bridge are reused.
  {
   const memory=new Uint8Array(65536),target={};let allocated=1024,wakes=0,closed=0,exits=0,stops=0;
   const status=new Uint32Array(memory.buffer,256,24);
   const core={HEAPU8:memory,_malloc:n=>{const p=allocated;allocated+=n;return p;},_free(){},
    HEAPU32:new Uint32Array(memory.buffer),_th15_mp_status:()=>status.byteOffset,
    _th15_mp_configure(){status.fill(0);return 1;},_th15_mp_start:()=>1,
    _th15_mp_connect(){target.__eaglerPeerTransport={};return 1;},
    _th15_mp_wake(){wakes++;},_th15_mp_close(){closed++;},_th15_loop_stop(){stops++;},_th15_phase:()=>1};
   const bridge=createMultiplayerBridge({core,getOptions:()=>({...options,netplayAdonisMode:0,netplayInputDelay:0,netplayPredictionLimit:12}),manifest,target,emit(){},onError:e=>{throw e;},onExit(){exits++;}});
   await bridge.launch();const oldTransport=target.__eaglerPeerTransport,oldReceive=oldTransport.onReceive;
   status[13]=1;oldTransport.onDisconnect();
   assert.equal(exits,0,'A peer skipped local results');assert.equal(stops,0);
   oldReceive();assert.equal(wakes,1);bridge.close();assert.equal(oldTransport.onReceive,null);
   oldReceive();assert.equal(wakes,1,'Closed launch woke the Runtime');
   await bridge.launch();
   target.__eaglerPeerTransport.onDisconnect();
   assert.equal(exits,1,'A retired run swallowed the next disconnect');assert.equal(stops,1);
   oldReceive();assert.equal(wakes,1,'Retired launch woke a replacement session');
   target.__eaglerPeerTransport.onReceive();assert.equal(wakes,2);bridge.close();assert.equal(closed,2);
  }
  // A queued audioprocess event may arrive after replay initialization.
  // The retired device no longer exists, but a reused or new device must run.
  {
   const memory=new Uint8Array(512);
   memory.set(new TextEncoder().encode('rejected'),256);
   const makeNode=()=>({calls:0,onaudioprocess(){this.calls++;}});
   const core={HEAPU8:memory,SDL3:{},FS:{readFile:()=>new Uint8Array(8)},
    _malloc:n=>n*4,_free(){},_th15_mp_close(){},_th15_loop_stop(){},
    _th15_initialize:()=>1,_th15_mp_replay_load:()=>1,_th15_mp_error:()=>256,
    _th15_mp_start:()=>1,_eagler_replay_select_stage:()=>1};
   const bridge=createMultiplayerBridge({core,getOptions:()=>({replayViewer:true}),manifest,target:{}});
   const open=()=>bridge.openReplay('replay/th15mp_01.rpy',1);
   open(); // no playback device
   for(const outcome of ['reused','failed','threw','loaded']){
    const old=makeNode(),next=outcome==='reused'?old:makeNode();
    core.SDL3.audio_playback={scriptProcessorNode:old};
    core._th15_initialize=()=>{
     core.SDL3.audio_playback=outcome==='failed'?undefined:{scriptProcessorNode:next};
     if(outcome==='threw')throw Error('interrupted');
     return outcome==='loaded'?1:0;
    };
    if(outcome==='loaded')open();
    else assert.throws(open,outcome==='threw'?/interrupted/:/rejected/);
    if(next!==old){
     old.onaudioprocess?.();
     assert.equal(old.calls,0,'Retired device callback ran');
    }
    if(core.SDL3.audio_playback){
     next.onaudioprocess();
     assert.equal(next.calls,1,'Active device callback was lost');
    }
   }
  }
  const ordinary=WebAssembly.Module.exports(new WebAssembly.Module(readFileSync(resolve(ordinaryRuntime,'th15.wasm')))).map(e=>e.name);
  assert.ok(!ordinary.some(n=>n.startsWith('th15_mp_')),'Ordinary THPrac build exposed multiplayer');
  assert.notEqual(JSON.parse(readFileSync(resolve(ordinaryRuntime,'manifest.json'))).features.multiplayer,true);
  console.log('PASS TH15 multiplayer configuration, setup ABI, build identity and production exports');
});
