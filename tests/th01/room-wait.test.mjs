import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {bindRoomWait,takeRoomWait} from '../../common/browser/pc98-room-wait.mjs';
import {FrameQueue,MAX_ROLLBACK} from '../../ports/th01/web/netplay/queue.js';

const coreModule=await WebAssembly.compile(await readFile(new URL('../../common/families/pc98/rollback-core.wasm',import.meta.url)));

async function player(t,{players=2,rollback=false,authorized=true,paused=false}={}){
  let now=100;
  t.mock.method(performance,'now',()=>now);
  t.mock.method(globalThis,'setInterval',()=>{});
  Object.assign(globalThis,{window:new EventTarget(),location:new URL('https://test.invalid/'),
    document:{readyState:'loading',hidden:true,addEventListener(){},querySelector(){},createElement(){return {};}}});
  t.after(()=>{for(const key of ['window','location','document','th01Replay'])delete globalThis[key];});
  const {NetSession}=await import('../../ports/th01/web/netplay/session.js');
  const waits=[],wire=[],errors=[],rows=[];
  const options={netplayPlayer:0,netplayPlayerCount:players,netplayUrl:'ws://test.invalid/?room=th01mp-1234&roomInstance=r&run=1&member=m&player=0'};
  bindRoomWait(options,{game:'th01',launchSerial:17,netplayWaitOnInputLoss:authorized},m=>waits.push([m.launchSerial,m.netplayInputWaiting]));
  const room={seats:{host:0,guest:1,guest2:2},generation:'test',runId:1,settings:{players,delay:2}};
  const s=new NetSession({role:'host'},room,{observeInput:takeRoomWait(options),status(){},failure:message=>errors.push(message)});
  for(const role of s.links)s.peers.set(role,{channel:{readyState:'open',send:text=>wire.push(JSON.parse(text)),close(){}}});
  s.recorder={stage(){},rewind(){},confirm(){},finish(){}};
  s.game={start(){},stop(){},state:()=>({menu:paused?3:0}),step:row=>rows.push(row),replayProof(){},checksum:()=>({type:'hash',hash:'11223344',memory:true}),
    asyncExecution:rollback,execute:row=>rows.push(row),restore:frame=>{rows.length=frame;}};
  const q=s.queue=new FrameQueue(0,2,players,{rollback,coreModule});
  s.start();
  t.after(()=>{s.close();q.core.close();});
  return {s,q,waits,wire,errors,rows,now:()=>now,async pump(dt=18){
    now+=dt;await s.pump();
    // Worker restoration can schedule another bounded replay slice.
    await new Promise(resolve=>setImmediate(resolve));
  }};
}

for(const players of [2,3])for(const rollback of [false,true])test('TH01 holds the first missing seat row and resumes ('+players+' players, rollback='+rollback+')',async t=>{
  const {s,q,waits,wire,errors,rows,pump}=await player(t,{players,rollback});
  for(let frame=2;frame<=24;frame++)for(let seat=1;seat<players;seat++)
    if(seat!==players-1||frame!==8&&(!rollback||frame!==9))q.receive(frame,0,seat);
  const limit=8+(rollback?MAX_ROLLBACK:0);
  for(let i=0;i<limit;i++)await pump();
  assert.equal(q.frame,limit);assert.equal(s.confirmedPrefix,8);assert.equal(s.waitKind,'input');
  const sent=wire.length;
  await pump(14999);assert.deepEqual(waits,[]);
  await pump(1);assert.deepEqual(waits,[[17,true]]);
  if(rollback){
    q.receive(9,2,players-1);await pump();
    assert.equal(s.rollbackCount,1,'replaying the later correction must not dismiss the wait');
    assert.equal(s.confirmedPrefix,8);
  }
  q.receive(25,0,players-1);await pump(45000);
  assert.equal(q.frame,limit);assert.equal(wire.length,sent);assert.equal(s.running,true);
  assert.deepEqual(waits,[[17,true]]);assert.deepEqual(errors,[]);
  q.receive(8,1,players-1);await pump();await pump();
  assert.ok(s.confirmedPrefix>limit);assert.equal(rows[8][players-1],1);
  assert.deepEqual(waits,[[17,true],[17,false]]);
  assert.equal(s.rollbackCount,rollback?2:0);assert.equal(rows[9][players-1],rollback?2:0);
});

test('TH01 pause with advancing room inputs stays live and closing a later wait clears it',async t=>{
  const {s,q,waits,pump}=await player(t,{paused:true});
  for(let f=2;f<100;f++)q.receive(f,0,1);
  for(let i=0;i<40;i++)await pump(1000);
  assert.ok(q.frame>40&&q.frame<100);assert.deepEqual(waits,[]);
  for(let i=0;i<100;i++)await pump();
  await pump(15000);assert.deepEqual(waits,[[17,true]]);
  s.close();assert.deepEqual(waits,[[17,true],[17,false]]);
});

for(const hash of [true,false])test('TH01 keeps the original timeout for '+(hash?'missing checksums':'unbound players'),async t=>{
  const {s,q,waits,errors,wire,now,pump}=await player(t,{authorized:hash});
  if(hash)for(let frame=2;frame<250;frame++){q.receive(frame,0,1);await pump();}
  else for(let i=0;i<4;i++)await pump();
  assert.equal(s.waitKind,hash?'hash':'input');
  await pump(s.lastAdvance+30000-now());assert.equal(s.running,true);
  await pump(1);assert.equal(s.closed,true);assert.deepEqual(waits,[]);
  assert.equal(errors.length,1);assert.match(errors[0],/30 秒/);
  assert.equal(wire.filter(m=>m.type==='ended').length,1);
});
