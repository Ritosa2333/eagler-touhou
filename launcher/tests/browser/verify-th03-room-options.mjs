import assert from 'node:assert/strict';

export function installTh03RoomOptionsProbe(){
 if(!location.pathname.endsWith('/th03.html'))return;
 Object.defineProperty(globalThis,'createTh03Classic',{configurable:true,set(create){
  Object.defineProperty(globalThis,'createTh03Classic',{value:async(...args)=>{
   const engine=await create(...args);globalThis.th03RoomOptionsEngine=engine;return engine;
  },writable:true,configurable:true});
 }});
}

export async function verifyTh03RoomOptions(page,frames){
 const rpc=(actor,command,fields={})=>page.evaluate(({actor,command,fields})=>window.rpc(actor,command,fields),{actor,command,fields});
 const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
 const state=actor=>frames()[actor].evaluate(async()=>({...(await import('./managed-native-solo.mjs')).managedAPI.health(),
  flags:th03RoomOptionsEngine.FS.readFile('/user/PODD.CFG')[15]}));
 async function press(actor,code,method='hosted'){
  if(method==='physical'){
   await frames()[actor].click('#canvas');await page.keyboard.press(code,{delay:100});
  }else if(method==='touch'){
   await rpc(actor,'direct-touch',{type:'down',id:1,x:.5,y:.4});
   if(code==='ArrowDown')await rpc(actor,'direct-touch',{type:'move',id:1,x:.5,y:.5});
   await rpc(actor,'direct-touch',{type:'up',id:1,x:.5,y:code==='ArrowDown'?.5:.4});
  }else if(method==='gamepad'){
   await frames()[actor].evaluate(bits=>{globalThis.savedRoomOptionsGamepad=__eaglerGamepadInputBridge;
    globalThis.__eaglerGamepadInputBridge={sample:()=>bits};},code==='KeyZ'?1:32);
   await delay(100);
   await frames()[actor].evaluate(()=>{globalThis.__eaglerGamepadInputBridge=savedRoomOptionsGamepad;});
  }else if(method==='direct'){
   for(const down of [true,false]){
    assert(await frames()[actor].evaluate(({code,down})=>__eaglerDirectInputBridge.submit({protocol:'eagler-touhou/1',
     game:'th03',epoch:Number(new URL(location.href).searchParams.get('runtimeEpoch')),command:'keyboard',code,down}),{code,down}));
    await delay(100);
   }
  }else{
   for(const down of [true,false]){await rpc(actor,'keyboard',{code,down});await delay(100);}
  }
  await delay(450);
 }
 for(let actor=0;actor<2;actor++){
  await rpc(actor,'configure',{music:'none',language:'ja',options:{touchEnabled:true}});
  await rpc(actor,'prepare-room');
 }
 await frames()[0].waitForFunction(async()=>(await import('./managed-native-solo.mjs')).managedAPI.health().gameFrame>=150);
 for(let n=0;n<7;n++)await press(0,'ArrowDown',n===3?'direct':'hosted');
 await press(0,'KeyZ');
 assert.equal((await state(0)).scene,2,'waiting-room keyboard must open native options');
 for(let n=0;n<2;n++)await press(0,'ArrowDown','physical');
 await press(0,'KeyZ','gamepad');
 for(let n=0;n<4;n++)await press(0,'ArrowDown','touch');
 await press(0,'KeyZ','gamepad');
 await press(0,'ArrowDown','physical');await press(0,'KeyZ','touch');
 await press(0,'Escape');await press(0,'Escape');
 assert.equal((await state(0)).scene,1);
 await rpc(0,'sync');
 const stored=await rpc(0,'read',{path:'PODD.CFG'});
 assert.equal(stored.bytes[15]&8,0,'native reduced-flash change reaches MP storage');
 assert.equal(stored.bytes[15]&128,128,'physical, gamepad and touch navigation changes smoothing');
 await rpc(0,'prepare-room');
 assert.equal((await state(0)).flags&136,128,'reopening the waiting title reads saved choices');
 for(let n=0;n<3;n++)await press(1,'KeyZ');
 await press(1,'Escape');
 assert.equal((await state(1)).scene,1,'waiting title cannot start solo play or quit');
 assert((await state(1)).gameFrame>520,'waiting beyond the original demo timeout');
 const guest=(await state(1)).flags;
 assert.equal(guest&136,8,'one player does not overwrite another player’s local display choices');
 console.log('PASS TH03 waiting title: direct/hosted/physical keyboard, canonical gamepad, touch, saved options and idle/start guards');
 return [stored.bytes[15],guest];
}

export async function verifyTh03RoomOptionsAtStart(frames,expected){
 const actual=await Promise.all(frames().slice(0,2).map(frame=>frame.evaluate(async()=>({
  flags:th03RoomOptionsEngine.FS.readFile('/user/PODD.CFG')[15],
  smooth:!!(th03RoomOptionsEngine._th03_classic_options()&4),
  rules:(await import('./managed-native-room.mjs')).managedAPI.health().roomRules,
 }))));
 // Match launch can choose a different language without changing saved display options.
 assert.deepEqual(actual.map(row=>row.flags&~0x04),expected.map(flags=>flags&~0x04),
  'the real match reads each player’s saved waiting-room options');
 assert.deepEqual(actual.map(row=>row.smooth),[false,true]);
 assert(actual.every(row=>row.rules.difficulty===3&&row.rules.seed===1234),'the room owns gameplay rules');
 console.log('TH03_ROOM_OPTIONS',JSON.stringify(actual));
 console.log('PASS TH03 waiting settings survive room start; difficulty and seed still come from the room');
}
