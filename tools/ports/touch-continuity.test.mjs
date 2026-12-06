import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {tmpdir} from 'node:os';
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {targets,root} from './inputs.mjs';
const selected=process.env.EAGLER_PORT_CHECK_GAMES?JSON.parse(process.env.EAGLER_PORT_CHECK_GAMES):null;
const directories=[...new Set(targets().filter(target=>!selected||selected.includes(target.game)).map(target=>target.directory))];
function native(directory, fixture, includes, sources=[], prepare=()=>{}) {
 const temp=mkdtempSync(join(tmpdir(),'eagler-held-touch-'));
 try{
  prepare(temp);
  const program=join(temp,process.platform==='win32'?'verify.exe':'verify');
  execFileSync(process.env.CXX||'g++',['-std=c++17','-O2','-UNDEBUG',...includes.flatMap(path=>['-I',path]),'-I',temp,
   '-I',resolve(root,'common/include'),resolve(root,'tools/testing',fixture),...sources,'-o',program],{windowsHide:true,timeout:60000});
  // Allow cold executable startup on Windows hosts without changing assertions.
  execFileSync(program,[],{windowsHide:true,timeout:60000});
 }finally{rmSync(temp,{recursive:true,force:true});}
}
// Compile the production delta-consumption functions independently of SDL and game assets.
function functionSource(source, signature) {
  const start=source.search(signature);assert(start>=0,String(signature));
  const open=source.indexOf('{',start);let depth=1,end=open+1;
  for(;depth&&end<source.length;end++){if(source[end]==='{')depth++;if(source[end]==='}')depth--;}
  assert.equal(depth,0,String(signature));return source.slice(start,end);
}
function deltaFunctions(source) {
 return ['GetPlayerDelta','SetPlayerDelta','TakePlayerDelta','ConsumePlayerDelta']
  .map(name=>functionSource(source,new RegExp('(?:bool|void) Touch::'+name+'\\('))).join('\n');
}
for(const directory of directories.filter(directory => !["ports/th01","ports/th02","ports/th03","ports/th04"].includes(directory))){
 if(directory==='ports/th128-mp'){
  test(directory+' held contact is sampled on consecutive synchronized frames until release',async()=>{
   const {createSeatInput,TH128_HELD}=await import(pathToFileURL(resolve(root,directory,'runtime/seat-input.mjs')));
   const input=createSeatInput({allowedMask:TH128_HELD.ArrowRight});
   input.touch(7,TH128_HELD.ArrowRight);
   assert.equal(input.read(),TH128_HELD.ArrowRight);
   assert.equal(input.read(),TH128_HELD.ArrowRight);
   input.finishTouch(7);
   assert.equal(input.read(),0);
  });
  continue;
 }
 if(directory==='ports/th128'){
  test(directory+' held pointer resumes after native player relocation',()=>{
   execFileSync(process.execPath,['--test','tests/thprac128/upstream-touch.test.mjs','tests/thprac128/full-touch-page.test.mjs'],
     {cwd:resolve(root,directory),windowsHide:true});
  });
  continue;
 }
 const header=resolve(root,directory,'portable/input/TouchController.hpp');
 const module=resolve(root,directory,'src/touch-input.mjs');
 const legacy=resolve(root,directory,'src/Touch.cpp');
 const fighter=resolve(root,directory,'web/cpp/game/FighterControls.cpp');
 const native05=resolve(root,directory,'web/input.mjs');
 const families=[header,module,legacy,fighter,native05].filter(existsSync);
 assert.equal(families.length,1,`${directory}: register exactly one production input architecture`);
 const variants=targets().filter(target=>target.directory===directory).map(target=>target.variant).join('|');
 if(directory==='ports/thkkd'||directory==='ports/thkkd-mp'){
  test(directory+' held pointer resumes after native relocation',async()=>{
   const {Input}=await import(pathToFileURL(native05));
   const directInputHeader=readFileSync(resolve(root,directory,'src/platform/web/DirectInput.hpp'),'utf8');
   assert.match(directInputHeader,/bool compute_motion\([\s\S]*if \(state != 0\) \{\s*buf\.motion_blocked = 1;/);
   assert.match(directInputHeader,/buf\.reanchor_touch = 1;/);
   for(const mode of ['touch','touch-unlimited']){
    const input=new Input({protocol:'eagler-touhou/1',game:'thkkd',epoch:1,origin:'http://localhost'},()=>true);
    const buf=new ArrayBuffer(1024),ptr=64,fBase=ptr>>>3;
    input.core={HEAPU8:new Uint8Array(buf),HEAPU32:new Uint32Array(buf),HEAPF64:new Float64Array(buf),_thkkd_input_ptr:()=>ptr};
    input.inputPtr=ptr;input.core.HEAPF64[fBase+38]=200;input.core.HEAPF64[fBase+39]=300;
    input.isGameplay=()=>true;input.configure({touchEnabled:true,touchMovementMode:mode});
    input.command({command:'direct-touch',type:'down',id:7,x:.4,y:.7});
    input.command({command:'direct-touch',type:'move',id:7,x:.5,y:.7});
    input.syncToWasm();
    assert.equal(input.core.HEAPU8[ptr+262],1);
    assert(input.core.HEAPF64[fBase+34]>200);
    input.core.HEAPU8[ptr+263]=1;input.core.HEAPF64[fBase+38]=210;input.core.HEAPF64[fBase+39]=380;
    input.readPlayerFromWasm();
    assert.equal(input.core.HEAPU8[ptr+263],0);
    assert.equal(input.reanchorTouch,true);
    input.command({command:'direct-touch',type:'move',id:7,x:.6,y:.7});
    assert.equal(input.reanchorTouch,false);
    input.syncToWasm();
    assert(input.core.HEAPF64[fBase+34]>210);
    input.clearTouch();input.syncToWasm();
    assert.equal(input.core.HEAPU8[ptr+262],0);
   }
  });continue;
 }
 if(existsSync(native05))test(directory+' held pointer resumes after native player relocation',async()=>{
  const {createTouchInput}=await import(pathToFileURL(native05));
  for(const mode of ['touch','touch-unlimited']){
   let player={x:200,y:300};const motions=[];
   const input=createTouchInput({send(){},position:()=>({...player}),options:()=>({touchEnabled:true,touchMovementMode:mode,touchSensitivity:100}),move:(...motion)=>motions.push(motion)});
   input.pointer({type:'down',id:7,x:100,y:100});input.pointer({type:'move',id:7,x:120,y:100});input.tick();
   player={x:210,y:380};input.tick();input.pointer({type:'move',id:7,x:140,y:100});input.tick();
   assert(motions.at(-1)[0]>0,'held pointer must resume movement after a native transition');
   input.cancel();const count=motions.length;input.pointer({type:'move',id:7,x:150,y:100});input.tick();assert.equal(motions.length,count);
  }
 });
 if(existsSync(header))test(`${directory} (${variants}) held drag and joystick survive temporary movement blocks`,()=>{
  native(directory,'held-touch.cpp',[resolve(header,'..')]);
 });
 if(existsSync(module))test(directory+' same pointer resumes after native player identity changes',async()=>{
  const {TouchInput}=await import(pathToFileURL(module));
  assert(readFileSync(resolve(root,directory,'portable/sdl/GameHost.cpp'),'utf8').includes('gestureScope'),
   'SDL state producer must supply the stable gesture scope');
  const producer=functionSource(readFileSync(resolve(root,directory,'site/game.mjs'),'utf8'),/function touchState\(/);
  const state=(instance,ready=true)=>new Function('ready','busy','session','model','runtimeOptions','core','hud','readJSON','profile','keyDown',producer+';return touchState();')
   (true,false,{stage:1},{state:{scene:'playing'}},{},{_th12_player_instance:()=>instance,_th12_player_state:()=>ready?1:2,_th12_player_speed:()=>512},()=>[0,0,200],()=>null,{settings:{keyMap:{}}},()=>false);
  for(const mode of ['touch','touch-unlimited'])for(const moveWhileBlocked of [false,true]){
   const input=new TouchInput();input.configure({touchEnabled:true,touchMovementMode:mode});
   const live=state(1);
   input.pointer({id:7,type:'down',x:100,y:100},live,0);input.pointer({id:7,type:'move',x:120,y:100},live,1);
   const blocked=state(1,false);input.sample(blocked);
   if(moveWhileBlocked)input.pointer({id:7,type:'move',x:130,y:100},blocked,2);
   const respawn={...state(2),x:1000,y:30000};input.sample(respawn);
   input.pointer({id:7,type:'move',x:140,y:100},respawn,3);input.pointer({id:7,type:'move',x:150,y:100},respawn,4);
   assert(input.sample(respawn).motion?.x>respawn.x,'same held pointer must move the respawned player');
   input.cancel();input.pointer({id:7,type:'move',x:160,y:100},respawn,5);assert.equal(input.sample(respawn).motion,null);
  }
 });
 if(existsSync(legacy))test(`${directory} (${variants}) consuming blocked-frame deltas preserves the held contact`,()=>{
  const source=readFileSync(legacy,'utf8');
  native(directory,'legacy-held-touch.cpp',[],[],temp=>writeFileSync(join(temp,'touch-delta.inc'),deltaFunctions(source)));
 });
 if(existsSync(fighter))test(`${directory} (${variants}) held direction survives fighter action transitions`,()=>{
  native(directory,'fighter-held-touch.cpp',[resolve(fighter,'..')],[fighter]);
 });
}
