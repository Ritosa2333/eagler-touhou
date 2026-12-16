import test from 'node:test';
import assert from 'node:assert/strict';
import {bindGameAudioMix,applyGameAudioMix} from '../../site/runtime/game-audio-mix.mjs';
import {OriginalTitleAudio} from '../../site/runtime/sound.mjs';
import {musicOutput} from '../../site/runtime/music-output.mjs';
import {mountLocalBindings,readInputBindings} from '../../site/runtime/local-input-bindings.mjs';
import {environment} from './surface.mjs';
import {readLocalPlayerSettings,writeLocalPlayerSettings} from '../../site/runtime/local-player-settings.mjs';
const storage=()=>{const table=new Map();return{getItem:k=>table.get(k)??null,setItem:(k,v)=>table.set(k,v)};};
test('OGG source and effect output retain independent values including zero',()=>{
 const device={},context={destination:device,createGain(){return {context,gain:{value:1},connect(route){this.output=route;}};}};
 const effects=context.createGain();effects.connect(device);
 const {bgm}=bindGameAudioMix(context,effects,{musicVolume:25,effectsVolume:70});
 assert.equal(musicOutput(context,effects,'ogg'),bgm);assert.equal(bgm.output,device);
 assert.equal(bgm.gain.value,.25);assert.equal(effects.gain.value,.7);
 const muted=musicOutput(context,effects,'none');assert.equal(muted.gain.value,0);
 applyGameAudioMix(effects,{musicVolume:0,effectsVolume:83});assert.equal(bgm.gain.value,0);assert.equal(effects.gain.value,.83);
 assert.equal(musicOutput(context,effects,'none'),muted);
});
test('native battle applies the two sliders and the sealed title handoff applies each curve once',()=>{
 const output={},context={destination:{},createGain(){return {context,gain:{value:1},connect(route){this.output=route;}};}};
 const effects=context.createGain();effects.connect(output);
 const {bgm}=bindGameAudioMix(context,effects,{musicVolume:50,effectsVolume:80},output,{originalBgm:true});
 const musicAt50=10**(-1250/2000);
 assert.equal(bgm.gain.value,musicAt50);assert.equal(effects.gain.value,.8);
 const title=new OriginalTitleAudio({context,gain:effects,base:'/',tracks:[],resolveUrl(){},onStopTitle(){},onStartTitle(){},onPreview(){},bgmLedger:{commit(){}}});
 title.setVolumes(50,80);
 assert.equal(title.bgmGain.output,output);assert.equal(title.bgmGain.gain.value,musicAt50);
 assert.equal(title.sounds.gain,output);
 applyGameAudioMix(effects,{musicVolume:100,effectsVolume:50});
 assert.equal(bgm.gain.value,1);assert.equal(effects.gain.value,.5);
 assert.equal(title.bgmGain.gain.value,musicAt50);
});
test('new launch inherits device touch and old volume but respects explicitly saved movement',()=>{
 const window={localStorage:storage(),sessionStorage:storage(),navigator:{maxTouchPoints:1}};
 window.sessionStorage.setItem('th128.volume','53');
 let s=readLocalPlayerSettings(window);assert(s.touch.touchEnabled);assert.equal(s.touch.touchMovementMode,'touch');assert.equal(s.effectsVolume,53);
 writeLocalPlayerSettings(window,{musicVolume:0,highRefresh:true,language:'ja',touch:{...s.touch,touchMovementMode:'touch-unlimited'}});
 s=readLocalPlayerSettings(window);assert.equal(s.touch.touchMovementMode,'touch-unlimited');assert.equal(s.musicVolume,0);assert.equal(s.effectsVolume,53);assert.equal(s.language,'ja');assert.equal(s.highRefresh,true);
 window.localStorage.setItem('th128-owned-touch-options-v1',JSON.stringify({...s.touch,touchMovementMode:'joystick'}));
 assert.equal(readLocalPlayerSettings(window).touch.touchMovementMode,'joystick');
});

test('local remapped keys and standard gamepad axes use the same existing input leases',()=>{
 const {window,document}=environment(),owners=new Map();let physical=[];
 window.navigator={getGamepads:()=>physical};
 const input={setKeySource:(id,keys)=>owners.set(id,keys),clearKeySource:id=>owners.delete(id)};
 const bindings=readInputBindings({ArrowUp:'KeyW'},{KeyZ:5});
 const step=mountLocalBindings({window,document,input,bindings,getActive:()=>true});
 const key=(type,code)=>window.dispatchEvent({type,code,isTrusted:true,preventDefault(){},stopImmediatePropagation(){}});
 key('keydown','KeyW');assert.deepEqual([...owners.values()],[['ArrowUp']]);key('keyup','KeyW');
 const buttons=Array.from({length:17},()=>({pressed:false}));buttons[5].pressed=true;
 physical=[{connected:true,mapping:'standard',axes:[-.7,0],buttons}];step();
 assert([...owners.values()].some(held=>held.includes('KeyZ')&&held.includes('ArrowLeft')));
 document.hidden=true;document.dispatchEvent({type:'visibilitychange'});step();assert.equal(owners.size,0);
});
test('game effects and BGM share a peak-limited destination',async()=>{
 const {createGameAudioOutput}=await import('../../site/runtime/game-audio-mix.mjs');
 const device={},loaded=[],connections=[];
 const context={destination:device,audioWorklet:{async addModule(url){loaded.push(url);}},
   createGain(){return {context,gain:{value:1},connect(route){connections.push([this,route]);}};}};
 const prior=globalThis.AudioWorkletNode;
 globalThis.AudioWorkletNode=class{
   constructor(owner,name){assert.equal(owner,context);assert.equal(name,'th128-peak-limiter');}
   connect(route){connections.push([this,route]);}
 };
 try{
   const output=await createGameAudioOutput(context);
   const effects=context.createGain();
   effects.connect(output);
   const {bgm}=bindGameAudioMix(context,effects,{musicVolume:100,effectsVolume:65},output);
   assert.equal(loaded.length,1);
   assert.ok(String(loaded[0]).endsWith('/peak-limiter-worklet.mjs'));
   assert.deepEqual(connections,[[output,device],[effects,output],[bgm,output]]);
   assert.equal(effects.gain.value,.65);
 }finally{if(prior)globalThis.AudioWorkletNode=prior;else delete globalThis.AudioWorkletNode;}
 assert.equal(await createGameAudioOutput({destination:device}),device);
});
test('peak limiter preserves stereo balance and releases back to unity',async()=>{
 const saved=new Map();
 const globals={AudioWorkletProcessor:class{},sampleRate:48000,registerProcessor(name,ctor){
  assert.equal(name,'th128-peak-limiter');
  registered=ctor;
 }};
 let registered,processor;
 for(const [key,value] of Object.entries(globals)){saved.set(key,globalThis[key]);globalThis[key]=value;}
 try{
  await import('../../site/runtime/peak-limiter-worklet.mjs');
  processor=new registered();
 }finally{for(const [key,value] of saved)if(value===undefined)delete globalThis[key];else globalThis[key]=value;}

 const render=(left,right,count)=>{
  const input=[new Float32Array(count).fill(left),new Float32Array(count).fill(right)];
  const output=[new Float32Array(count),new Float32Array(count)];
  assert.equal(processor.process([input],[output]),true);
  return output.map(channel=>channel.at(-1));
 };
 assert.deepEqual(render(.25,.125,128),[.25,.125]);
 const [left,right]=render(1.6,.8,128);
 assert.ok(Math.abs(left-.986)<1e-6);
 assert.ok(Math.abs(right-left*.5)<1e-6);
 const [first]=render(.25,.125,128);
 const [released]=render(.25,.125,48000);
 assert.ok(first<.2&&Math.abs(released-.25)<.001);
});
