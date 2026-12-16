import assert from 'node:assert/strict';
import test from 'node:test';
import {makeCoopRules,TH128_COOP_FRAME_LIMIT} from '../runtime/coop-rules.mjs';
import {createCoopLockstep} from '../runtime/coop-lockstep.mjs';
import {createConfirmedHistory,readMultiplayerReplay} from '../runtime/confirmed-history.mjs';
import {createTh128SpectatorEncoder,createTh128SpectatorDecoder} from '../runtime/spectator-wire.mjs';

const build={coreSHA256:'a'.repeat(64),resourceSHA256:'b'.repeat(64)};
for(const players of [2,3])test(`native touch survives ${players}-seat rollback, spectator and replay`,async()=>{
  const matchId='touch-test';
  const rules=makeCoopRules({...build,matchId,players,schema:'th128-coop/1',mode:'same-stage-coop',epoch:1,
    route:'A',difficulty:2,challengeMode:false,inputDelay:0,rollbackWindow:2,seed:10});
  const log=await createConfirmedHistory({rules,allowedMask:763});
  const wire=await createTh128SpectatorEncoder(log.header,build);
  const viewer=createTh128SpectatorDecoder({build,matchId,expectedRules:rules});
  viewer.announce(wire.announce());
  await viewer.accept(wire.open().slice(1));
  const outbound=[],steps=[];
  const engine={step:r=>steps.push(r),checkpoint:()=>steps.length,restore:i=>{steps.length=i;},release(){},close(){}};
  const peer=await createCoopLockstep({rules,localSeat:0,engine,send:msg=>outbound.push(msg),onConfirmed:r=>log.append(r)});
  peer.announce();
  const hello=outbound[0];
  for(let seat=1;seat<players;seat++)peer.receive({...hello,seat},seat);
  const local={mode:1,x:-1357,y:47300},remote={mode:3,x:12345,y:-7890};
  peer.sample({held:8,motion:local});
  assert.ok(peer.advance());
  assert.equal(log.status().nextFrame,0);
  for(let seat=1;seat<players;seat++)peer.receive({...hello,kind:'input',frame:0,seat,keys:0,motion:remote},seat);
  peer.flush();
  assert.equal(peer.status().replayed,1);
  assert.deepEqual(steps[0].inputs[0].motion,local);
  assert.deepEqual(steps[0].inputs[players-1].motion,remote);
  assert.throws(()=>peer.receive({...hello,kind:'input',frame:1,seat:1,keys:0,motion:{mode:1,x:0,y:-1}},1));
  assert.throws(()=>peer.receive({...hello,kind:'input',frame:0,seat:1,keys:0},1));
  const frame=log.read(0);
  assert.deepEqual(frame,steps[0]);
  await viewer.accept(wire.frame(frame).slice(1));
  assert.deepEqual(viewer.read(0),frame);
  log.seal('completed');
  const opened=await readMultiplayerReplay(log.replayBytes(),build);
  assert.deepEqual(opened.read(0),frame);
  peer.close();
});

test('a full three-seat motion recording fits the existing replay shelf',async()=>{
  const rules=makeCoopRules({...build,matchId:'long-touch',players:3,schema:'th128-coop/1',mode:'same-stage-coop',epoch:1,
    route:'A',difficulty:2,challengeMode:false,inputDelay:0,rollbackWindow:2,seed:11});
  const log=await createConfirmedHistory({rules,allowedMask:763});
  const inputs=[{mode:1,x:-23552,y:55296},{mode:3,x:-32767,y:32767},{mode:3,x:32767,y:-32767}]
    .map((motion,player)=>({player,held:0,pressed:0,released:0,predicted:false,motion}));
  for(let frame=0;frame<TH128_COOP_FRAME_LIMIT;++frame)log.append({frame,inputs});
  log.seal('completed');
  const bytes=log.replayBytes();assert.ok(bytes.length<8*1024*1024);
  const tape=await readMultiplayerReplay(bytes,build);
  assert.deepEqual(tape.read(TH128_COOP_FRAME_LIMIT-1).inputs,inputs);
});
