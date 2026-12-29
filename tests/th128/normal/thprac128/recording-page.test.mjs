import test from'node:test';import assert from'node:assert/strict';import fs from'node:fs';
import{createThprac128Session}from'../../../../ports/th128/site/runtime/thprac128.mjs';import{decodeReplay,encodeReplay}from'../../../../ports/th128/site/runtime/replay.mjs';import{nativeReplayToFile}from'../../../../ports/th128/site/runtime/sound.mjs';import{replayFile}from'../launcher-session/replay-idb.mjs';
const url=new URL('../../../../ports/th128/site/runtime/thprac128-recording.mjs',import.meta.url),p=fs.existsSync(url)?await import(url):{};const required=n=>{assert.equal(typeof p[n],'function','Actual practice recording '+n+' missing');return p[n];};
const identity={coreSHA256:'1'.repeat(64),resourceSHA256:'2'.repeat(64)};
test('real current page practice recording and save/replay functions exist as actual lexical consumers',()=>{
 const source=fs.readFileSync(new URL('../../../../ports/th128/site/play.mjs',import.meta.url),'utf8');for(const name of['saveThpracReplayFromMenu','watchThpracReplayFromMenu','thpracReplayResourceIdentity'])assert(source.includes('function '+name+'('),'Actual page '+name+' consumer missing');
});
test('owned native recording adapter clocks actual owner and rejects late generation or closed owner',()=>{
 required('createThprac128Recorder');const session=createThprac128Session(),calls=[],native={active:true,generation:2,stage:1,rank:1,seed:34772,frames:0,worldFrame:0,clockPending:false},initial={schema:'th128-thprac-native-state/1',active:true,stage:0,chapter:1,section:0,phase:0,dlg:false,difficulty:1,generation:2,frame:0,nonNormal:true,contexts:15,initial:{score:0,motivation:100000,perfect_freeze:30000,ice_power:10000,ice_area:3000},actual:{score:0,motivation:100000,perfect_freeze:30000,ice_power:10000,ice_area:3000}};
 const m={UTF8ToString:x=>x,_th128_world_prepare_thprac128(){},_th128_world_thprac128_state:()=>JSON.stringify(initial),_th128_world_error:()=>'',_th128_world_thprac_replay_state:()=>JSON.stringify(native),_th128_world_thprac_replay_begin:seconds=>{calls.push(['begin',seconds]);return 1;},_th128_world_thprac_replay_clock:(seconds,fps)=>{calls.push(['clock',seconds,fps]);return 1;}};
 let live=true;const owner=p.createThprac128Recorder(m,session,identity,{seconds:10,isCurrent:()=>live});owner.clock(11,60);assert.deepEqual(calls,[['begin',10],['clock',11,60]]);native.generation=3;assert.throws(()=>owner.clock(12,60),/generation|owner|identity/i);native.generation=2;owner.close();assert.throws(()=>owner.clock(12,60),/closed|owner/i);assert.equal(calls.length,2);
});

import{OwnedReplayStore}from'../../../../ports/th128/site/runtime/sound.mjs';import{attachThprac128Replay,readThprac128Replay,Thprac128ReplayPlayback}from'../../../../ports/th128/site/runtime/thprac128-replay.mjs';import{createReplayIDB}from'../launcher-session/replay-idb.mjs';
function practiceFile(){const d=decodeReplay(replayFile()),v=new DataView(d.stages[0].rawHeader.buffer);v.setUint32(128,100000,true);v.setUint32(132,30000,true);v.setFloat32(136,3000,true);return attachThprac128Replay(encodeReplay(d),createThprac128Session(),identity);}
function pageHarness(){const idb=createReplayIDB(),store=new OwnedReplayStore(idb),file=practiceFile(),captured=[],selection={stage:{id:1},thprac:createThprac128Session()},module={},state={module,action:1,stageSelection:selection,thpracReplayRows:Array(25).fill(null),replayStore:store,worldMode:true,active:true,paused:true},menu={launching:false},launches=[];
 const owner={capture(timestamp,name){captured.push({timestamp,name});return file;},close(){captured.push('close');}};state.thpracRecorder=owner;
 const env={state,menu,DOMException,TextEncoder,Date,readThprac128Replay,Thprac128ReplayPlayback,OwnedReplayStore,refreshThpracReplaySlots:async()=>{state.thpracReplayRows=await store.observe();},thpracStageSelection:s=>({selection:{stage:{id:s.params.stage+1},thprac:s,difficulty:s.difficulty,seed:34772,progress:0}}),practiceMenu:{close(){}},startLaunch:async selected=>{launches.push(selected);state.stageSelection=selected;state.worldMode=true;},lastCheckWorldError:''};
 const source=fs.readFileSync(new URL('../../../../ports/th128/site/play.mjs',import.meta.url),'utf8');
 const start=source.indexOf('async function saveThpracReplayFromMenu('),end=source.indexOf('function installPracticeMenu(',start);
 assert(start>=0&&end>start);
 const run=new Function(...Object.keys(env),source.slice(start,end)+'\nreturn{save:saveThpracReplayFromMenu,watch:watchThpracReplayFromMenu};')(...Object.values(env));
 return{save:(overwrite=false)=>run.save({slot:3,name:'TEST',overwrite}),watch:()=>run.watch(3),state,idb,store,file,captured,launches};}
test('actual whole current-page save uses native capture, exact selected CAS slot and full practice file readback',async()=>{
 const h=pageHarness();assert.match(await h.save(),/No\.04/);const saved=(await h.store.observe())[3];assert.deepEqual(saved.bytes,h.file);assert.equal(h.captured[0].name.length,8);assert.equal(new TextDecoder().decode(h.captured[0].name),'TEST    ');assert.equal(h.idb.counts.writes,1);await assert.rejects(h.save(),/确认覆盖/);await h.save(true);assert.equal(h.idb.counts.writes,1);h.store.close();
});
test('actual whole page watch restores file parameters, seed and identity into an owned locked native start',async()=>{
 const h=pageHarness();await h.save();const owner=await h.watch();assert(owner instanceof Thprac128ReplayPlayback);assert.equal(owner.playLock,true);assert.equal(h.launches.length,1);assert.equal(h.launches[0].thpracReplayIdentity.coreSHA256,identity.coreSHA256);assert.equal(h.launches[0].seed,34772);assert.equal(h.state.thpracRecorder,null);assert.equal(h.state.replayPlayback,owner);h.store.close();
});
test('current-page save refuses a retired owner before any storage mutation',async()=>{
 const h=pageHarness();h.state.launcherExited=true;await assert.rejects(h.save(),/cancel|owner|abort/i);assert.equal(h.idb.counts.writes,0);h.store.close();
});
