import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {withRoom} from './room-fixture.mjs';

await withRoom(async({out,page,count,mode,report,errors,spectate})=>{
 const viewerId='observer_'+Date.now().toString(36),viewerMember='observer_member_'+Date.now().toString(36);
 const netplayUrl=await spectate(viewerId,viewerMember);
 await page.evaluate(count=>{const iframe=document.createElement('iframe');iframe.width=640;iframe.height=480;iframe.src='/runtime/th05.html?runtimeEpoch='+(7+count)+'&managedData=1&multiplayer=1';document.body.append(iframe);},count);await page.waitForFunction(count=>events.filter(e=>e.event==='ready').length===count+1,count);
 const opts={netplayMode:'lan',netplayUrl,netplayPlayer:0,netplayPlayerCount:count,netplaySpectator:true,netplaySpectatorId:viewerId,netplaySpectatorTimeline:true,netplaySeed:739,netplayDifficulty:1,netplayAdonisMode:mode,netplayPredictionLimit:8,netplayLoadouts:Array.from({length:count},(_,character)=>({character,shot:0})),touchEnabled:true,touchMovementMode:'touch-unlimited'};
 const config=await page.evaluate(({count,opts})=>command(count,'configure',{music:'none',language:'ja',sharedResources:[{path:'/data/gothic.ttf',url:'/font'}],options:opts}),{count,opts});assert.equal(config.ok,true,JSON.stringify(config));
 const started=await page.evaluate(count=>command(count,'launch',{launchSerial:1}),count);assert.equal(started.ok,true,JSON.stringify(started));
 await page.waitForFunction(count=>{const windows=[...document.querySelectorAll('iframe')].map(f=>f.contentWindow),viewer=windows[count];return viewer.__eaglerNetplayFrame>360&&viewer.__eaglerNetplayFrame>=windows[0].__eaglerNetplayFrame-16;},count,{timeout:30000});
 report.spectator=await page.evaluate(count=>{const windows=[...document.querySelectorAll('iframe')].map(f=>f.contentWindow),viewer=windows[count],f=Math.floor((viewer.__eaglerNetplayFrame-8)/120)*120;return {receiveSocketOpen:viewer.__th05PeerTransport.relay.readyState===1,receiveOnly:viewer.__th05PeerTransport.peers.size===0,frame:viewer.__eaglerNetplayFrame,hostFrame:windows[0].__eaglerNetplayFrame,checkedFrame:f,hostHash:windows[0].Module._th05_net_hash(f),viewerHash:viewer.__th05SpectatorHashes.get(f),stock:Array.from({length:count},(_,s)=>viewer.Module._th05_coop_value(s,0))};},count);assert.ok(report.spectator.receiveSocketOpen);assert.ok(report.spectator.receiveOnly);assert.ok(report.spectator.hostHash);assert.equal(report.spectator.viewerHash,report.spectator.hostHash,JSON.stringify(report.spectator));
 const viewerReport=()=>page.evaluate(count=>events.findLast(e=>e.epoch===7+count&&e.spectatorPlayback)?.spectatorPlayback,count);
 const control=async(action,frame)=>{const state=await viewerReport();const result=await page.evaluate(({count,run,action,frame})=>command(count,'spectator-playback',{run,action,frame}),{count,run:state.run,action,frame});assert.equal(result.ok,true,JSON.stringify(result));};
 await control('pause');const paused=await viewerReport();await page.waitForTimeout(200);const still=await viewerReport();assert.equal(still.position,paused.position);assert.ok(still.received>paused.received);
 // Read-only input is checked while paused, where any mutation is visible.
 const checksum=()=>page.evaluate(count=>document.querySelectorAll('iframe')[count].contentWindow.Module._th05_coop_checksum(),count);
 const beforeInput=await checksum();await page.evaluate(count=>command(count,'keyboard',{code:'ArrowRight',down:true}),count);await page.waitForTimeout(100);await page.evaluate(count=>command(count,'keyboard',{code:'ArrowRight',down:false}),count);assert.equal(await checksum(),beforeInput);
 await control('seek',240);await page.waitForFunction(count=>{const s=events.findLast(e=>e.epoch===7+count&&e.spectatorPlayback)?.spectatorPlayback;return s?.position===240&&!s.seeking;},count);
 assert.equal(await checksum(),report.spectator.hostHash,'Local seek reconstructs the confirmed native world');
 await control('seek',0);await page.waitForFunction(count=>{const s=events.findLast(e=>e.epoch===7+count&&e.spectatorPlayback)?.spectatorPlayback;return s?.position===0&&!s.seeking;},count);
 await control('play');await page.waitForFunction(count=>events.findLast(e=>e.epoch===7+count&&e.spectatorPlayback)?.spectatorPlayback.position>=20,count);
 await control('live');await page.waitForFunction(count=>{const s=events.findLast(e=>e.epoch===7+count&&e.spectatorPlayback)?.spectatorPlayback;return s?.following&&!s.seeking&&s.received-s.position<16;},count,{timeout:30000});
 report.timeline={paused:paused.position,receivedWhilePaused:still.received,seek:240,restart:0,live:await viewerReport(),readOnly:true};
 // Stop owned loops before exercising native stage boundaries independently.
 await page.evaluate(count=>command(count,'return-room'),count);
 for(let seat=0;seat<count;seat++)await page.evaluate(seat=>command(seat,'return-room'),seat);
 report.boundaries=await page.evaluate(count=>{
  const windows=[...document.querySelectorAll('iframe')].map(f=>f.contentWindow),host=windows[0].Module,viewer=windows[count].Module,result=[];
  if(!host._th05_coop_start_stock(count,0,1,739,0,1,2,0,0,4,3))throw Error('Native checkpoint start failed');
  function load(){const size=host._th05_spectator_size(),ptr=viewer._malloc(size);try{viewer.HEAPU8.set(host.HEAPU8.subarray(host._th05_spectator_state(),host._th05_spectator_state()+size),ptr);if(!viewer._th05_spectator_load(ptr,size))throw Error('Native checkpoint load failed');}finally{viewer._free(ptr);}}
  function check(){if(host._th05_coop_checksum()!==viewer._th05_coop_checksum())throw Error('Stage checkpoint checksum differs');}
  load();check();
  for(let stage=0;stage<3;stage++){
   for(let tick=0;tick<180;tick++){for(let seat=0;seat<count;seat++){const key=32|(tick%60<30?4:8);host._th05_coop_input(seat,key,0,0,0);viewer._th05_coop_input(seat,key,0,0,0);}host._th05_tick(0);viewer._th05_tick(0);check();}
   const progress=(host._th05_native_coop_probe(38,0,0)+14)%32;
   for(let item=0;item<7;item++){
    host._th05_native_coop_probe(2,item%count,2);
    viewer._th05_native_coop_probe(2,item%count,2);
   }
   if(host._th05_native_coop_probe(38,0,0)!==progress)throw Error('Dream items did not share Rank progress');
   check();
   const before=host._th05_spectator_serial();host._th05_native_coop_probe(12,0,0);
   let ticks=0;while(host._th05_spectator_serial()===before&&ticks++<240)host._th05_tick(0);
   if(host._th05_spectator_serial()===before)throw Error('Stage did not transition');load();check();
   if(viewer._th05_native_coop_probe(38,0,0)!==progress)throw Error('Stage checkpoint lost Rank progress');
   result.push({stage:stage+1,transitionTicks:ticks,bytes:host._th05_spectator_size(),checksum:host._th05_coop_checksum()});
  }
  const size=host._th05_spectator_size();
  const legacy=host.HEAPU8.slice(host._th05_spectator_state(),host._th05_spectator_state()+size);
  const header=new DataView(legacy.buffer);
  if(header.getUint32(0,true)!==0x35535635)throw Error('Current combat rules were not recorded');
  const ptr=viewer._malloc(size);
  try{
   for(const revision of [0x35535634,0x35535633,0x35535632,0x35535631]){
    const legacySize=revision===0x35535634?size:size-4;
    header.setUint32(0,revision,true);
    viewer.HEAPU8.set(legacy.subarray(0,legacySize),ptr);
    if(!viewer._th05_spectator_load(ptr,legacySize))throw Error('Legacy stage checkpoint rejected');
    const magic=new DataView(viewer.HEAPU8.buffer).getUint32(viewer._th05_spectator_state(),true);
    if(magic!==revision)throw Error('Legacy combat rules were not retained');
   }
  }finally{viewer._free(ptr);}
  return result;
 },count);
 report.errors=errors;report.runtimeErrors=await page.evaluate(()=>events.filter(e=>e.event==='error'));assert.deepEqual(errors,[]);assert.deepEqual(report.runtimeErrors,[]);report.passed=true;await writeFile(resolve(out,'spectator.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report,null,2));
});
