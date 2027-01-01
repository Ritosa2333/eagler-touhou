// Let the two players run out of lives in a retail stage. Drive the real
// result menus with launcher's keyboard messages, including local replay I/O.
import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';

const title=1, results=6;
const state=frame=>frame.evaluate(()=>{
  const {core,app,status}=window.__th08Runtime;
  const s=status(), net=new Uint32Array(core.memory.buffer,core.multiplayer_netplay_status(app),12);
  return {scene:s[0],error:s[2],tick:s[9],frame:window.__eaglerNetplayLanFrame,
    retired:net[11]===1,failed:window.__eaglerNetplayFailed};
});

async function waitFor(check,description,timeout=30000){
  const limit=Date.now()+timeout;
  while(Date.now()<limit){
    if(await check())return;
    await delay(120);
  }
  throw Error('Timed out waiting for TH08 '+description);
}

const guestRecording=frame=>frame.evaluate(async()=>{
  const {command,core}=window.__th08Runtime;
  const path='replay/th8_01.rpyx';
  const {bytes}=await command({command:'read',path});
  const pointer=core.allocate(bytes.length);
  if(!pointer)throw Error('Replay allocation failed');
  try{
    new Uint8Array(core.memory.buffer,pointer,bytes.length).set(bytes);
    const seed=core.multiplayer_replay_seed(pointer,bytes.length);
    const digest=await crypto.subtle.digest('SHA-256',Uint8Array.from(bytes));
    return {size:bytes.length,seed,digest:Array.from(new Uint8Array(digest))};
  }finally{core.deallocate(pointer);}
});

export const nextSeed=5678;

export async function checkNextRecording(_page,frames,settlement){
  // The host remains a player. The former spectator takes the guest seat.
  for(const actor of [0,2]){
    const replay=await frames[actor].evaluate(()=>{
      const {core,app}=window.__th08Runtime;
      const pointer=core.multiplayer_replay_export(app), size=core.multiplayer_replay_export_size();
      if(!pointer||!size)throw Error('Missing TH08 recording in the second game');
      const seed=core.multiplayer_replay_seed(pointer,size);
      const status=new Uint32Array(core.memory.buffer,core.multiplayer_replay_status(app),12);
      const net=new Uint32Array(core.memory.buffer,core.multiplayer_netplay_status(app),15);
      return {seed,count:status[5],confirmed:net[5]};
    });
    assert.equal(replay.seed,nextSeed,'the retained runtime recorded the new room seed');
    assert(replay.confirmed!==0xffffffff&&replay.count>0&&replay.count<=replay.confirmed+1,'the recording only contains confirmed frames from this game');
  }
  assert.deepEqual((await guestRecording(frames[1])).digest,settlement.guestReplayDigest,
    'switching to spectator kept the first game in the guest save slot');
}

export async function checkSettlement(page,frames){
  const players=frames.slice(0,2);
  const read=()=>Promise.all(players.map(state));
  const returned=()=>page.evaluate(()=>window.events.filter(e=>
    e.event==='room-menu'&&e.launchSerial===1&&e.epoch<=2).map(e=>e.epoch));
  let over;
  await waitFor(async()=>{
    over=await read();
    assert(over.every(s=>!s.error&&!s.failed),'TH08 failed before reaching the result screen');
    return over.every(s=>s.scene===results&&s.retired);
  },'both players to finish stage one with a game over',300000);
  assert(over[0].frame>0&&over[0].frame===over[1].frame,'both seats retire at the same game frame');
  assert.deepEqual(await returned(),[]);

  // The score/name, statistics, save prompt and replay slot menus have
  // different input gates. Only local ticks advance once the run retires.
  async function advance(actor,key,ticks){
    const frame=players[actor], before=await state(frame);
    if(before.scene===title)return;
    assert.equal(before.scene,results);
    await waitFor(async()=>{
      const now=await state(frame);
      return now.scene===title||now.tick>=before.tick+ticks;
    },'local result menu input gate');
    if((await state(frame)).scene===title)return;
    for(const down of [true,false]){
      await page.evaluate(({actor,key,down})=>rpc(actor,'keyboard',{
        code:'Key'+key,key:key.toLowerCase(),keyCode:key.charCodeAt(0),location:0,down
      }),{actor,key,down});
      if(down)await delay(180);
    }
  }

  // The guest confirms the name, chooses Save and accepts the first slot.
  for(let press=0;press<12&&(await state(players[1])).scene===results;press++)
    await advance(1,'Z',press===1?105:45);
  await waitFor(async()=>(await returned()).length>0,'guest to regain the room');
  assert.deepEqual(await returned(),[2]);
  assert.equal((await state(players[0])).scene,results,'guest return did not skip the host result menus');
  const replay=await guestRecording(players[1]);
  assert(replay.size>0,'the guest saved their replay before returning to the room');
  assert.equal(replay.seed,1234,'the saved replay parses and belongs to this room');

  // The host confirms the ranking but declines to save. Never send a
  // return-room command here. Both games must report completion themselves.
  await advance(0,'Z',45);
  await advance(0,'Z',105);
  for(let press=0;press<3&&(await state(players[0])).scene===results;press++)
    await advance(0,'X',45);
  await waitFor(async()=>(await returned()).length===2,'host to regain the room');
  assert.deepEqual(await returned(),[2,1]);
  assert((await read()).every(s=>s.scene===title&&!s.error));
  return {returnedToRoom:true,gameOverFrame:over[0].frame,guestReplayBytes:replay.size,guestReplayDigest:replay.digest};
}
