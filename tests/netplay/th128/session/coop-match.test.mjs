import {createTimeline} from './timeline.mjs';
import assert from 'node:assert/strict';import test from 'node:test';
import {createCoopMatch} from '../../../../ports/th128-mp/runtime/coop-match.mjs';import {makeCoopRules} from '../../../../ports/th128-mp/runtime/coop-rules.mjs';import {readMultiplayerReplay} from '../../../../ports/th128-mp/runtime/confirmed-history.mjs';

// Each seat prepares its next engine asynchronously. Count acknowledged rounds,
// since a turn through the event loop need not finish even one preparation.
async function finishRestart(peers, pump) {
  const deadline = performance.now() + 3000;
  while (peers.some(peer => peer.status().epoch === 1)) {
    if (performance.now() >= deadline) {
      assert.fail('Restart stalled at epochs ' + peers.map(peer => peer.status().epoch).join(', '));
    }
    await new Promise(resolve => setTimeout(resolve, 1));
    await pump();
  }
}

for(const n of [2,3])test(`${n} participant common restart seals the same confirmed tail before next independent World`,async()=>{
 const build={coreSHA256:'a'.repeat(64),resourceSHA256:'b'.repeat(64)},rules=makeCoopRules({...build,schema:'th128-coop/1',mode:'same-stage-coop',matchId:'restart-local',epoch:1,players:n,route:'EX',difficulty:4,challengeMode:true,seed:92,inputDelay:0,rollbackWindow:2});
 const peers=[],q=[],closed=[],openings=[];function factory(i,r){const logs=[],t=new Map();openings.push([i,r.epoch]);return {checkpoint(){const token={};t.set(token,logs.slice());return token;},restore(x){assert.ok(t.has(x));logs.splice(0,logs.length,...t.get(x));},release(x){assert.equal(t.delete(x),true);},step(row){assert.equal(row.frame,logs.length);logs.push(row);},close(){assert.equal(t.size,0);closed.push([i,r.epoch]);}};}
 for(let i=0;i<n;i++)peers.push(await createCoopMatch({createTimeline,rules,localPlayer:i,allowedMask:763,openEngine:r=>factory(i,r),send:m=>q.push([i,m])}));
 async function drain(){for(let j=0;j<32;j++){while(q.length){const [i,m]=q.shift();for(let s=0;s<n;s++)if(s!==i)await peers[s].receive(m,i);}await Promise.resolve();peers.forEach(p=>p.flush());if(!q.length)await new Promise(r=>setImmediate(r));if(!q.length)break;}}
 try{peers.forEach(p=>p.announceStart());await drain();assert.ok(peers.every(p=>p.status().startup.canStart));
 for(let f=0;f<3;f++){for(let i=0;i<n;i++)peers[i].tick(()=>64<<Math.min(i,1));await drain();}
 peers[0].tick(()=>1);peers[n-1].requestRestart();await drain();
 await finishRestart(peers, async () => {
   for (const peer of peers) if (peer.status().epoch === 1) peer.tick(() => 0);
   await drain();
 });
 assert.deepEqual(openings.length,n*2);const bytes=peers[0].previousReplay(),archive=await readMultiplayerReplay(bytes,build);assert.deepEqual(archive.status(),{nextFrame:4,end:'restart'});
 for(const p of peers){assert.equal(p.status().epoch,2);assert.equal(p.status().history.nextFrame,0);assert.deepEqual(p.previousReplay(),bytes);assert.equal(p.spectatorSource().header.rules.players,n);p.tick(()=>2);}await drain();
 assert.equal(closed.length,n);assert.ok(peers.every(p=>p.status().history.nextFrame===1));
 }finally{for(const p of peers)p.close();}assert.equal(closed.length,2*n);
});

for(const n of [2,3])test(`P${n} pauses the shared World at one confirmed boundary; other seat resumes, no idle replay rows`,async()=>{
 const rules=makeCoopRules({schema:'th128-coop/1',mode:'same-stage-coop',matchId:'pause',epoch:1,players:n,route:'A',difficulty:1,seed:55,challengeMode:false,inputDelay:0,rollbackWindow:2,coreSHA256:'a'.repeat(64),resourceSHA256:'d'.repeat(64)});
 const peers=[],q=[],frames=Array(n).fill(0);function world(i,r){frames[i]=0;return {checkpoint:()=>({frame:frames[i]}),restore:t=>{frames[i]=t.frame;},release(){},step(row){assert.equal(row.frame,frames[i]++);},close(){}};}
 const fan=async()=>{for(let cycle=0;cycle<30;cycle++){while(q.length){const [i,m]=q.shift();for(let j=n-1;j>=0;j--)if(i!==j)await peers[j].receive(m,i);}peers.forEach(p=>p.flush());if(!q.length){await new Promise(r=>setImmediate(r));if(!q.length)break;}}};
 try{for(let i=0;i<n;i++)peers.push(await createCoopMatch({createTimeline,rules,localPlayer:i,allowedMask:763,openEngine:r=>world(i,r),send:m=>q.push([i,m])}));peers.forEach(p=>p.announceStart());await fan();
 peers.forEach(p=>p.tick(()=>0));await fan();peers[0].tick(()=>64);peers[n-1].togglePause();await fan();
 for(let j=0;j<6;j++){peers.forEach(p=>p.tick(()=>0));await fan();}
 assert.ok(peers.every(p=>p.status().phase==='paused'));assert.deepEqual(frames,Array(n).fill(2));assert.ok(peers.every(p=>p.spectatorSource().status().nextFrame===2));
 for(let i=0;i<20;i++)for(const p of peers)assert.equal(p.tick(()=>{throw Error('paused input sampled');}).advanced,false);
 peers[0].togglePause();await fan();assert.ok(peers.every(p=>p.status().phase==='running'));peers.forEach(p=>p.tick(()=>16));await fan();assert.deepEqual(frames,Array(n).fill(3));
 peers[0].togglePause();peers[n-1].togglePause();await fan();assert.ok(peers.every(p=>p.status().phase==='paused'));peers[n-1].requestRestart();await fan();
 await finishRestart(peers, fan);
 assert.ok(peers.every(p=>p.status().epoch===2&&p.status().phase==='running'));assert.deepEqual(frames,Array(n).fill(0));
 }finally{peers.forEach(p=>p.close());}
});
test('P3 can end a paused match without creating a new World; all results and saved tails agree before independent return',async()=>{
 const n=3,build={coreSHA256:'2'.repeat(64),resourceSHA256:'3'.repeat(64)},rules=makeCoopRules({schema:'th128-coop/1',mode:'same-stage-coop',matchId:'exit',epoch:1,players:n,route:'A',difficulty:2,seed:2,challengeMode:false,inputDelay:0,rollbackWindow:2,...build}),peers=[],q=[];let opens=0;
 const fan=async()=>{for(let repeat=0;repeat<24;repeat++){while(q.length){const [from,msg]=q.shift();for(let i=0;i<n;i++)if(i!==from)await peers[i].receive(msg,from);}for(const peer of peers)peer.flush();if(!q.length)return;}throw Error('unsettled');};
 try{for(let i=0;i<n;i++)peers.push(await createCoopMatch({createTimeline,rules,allowedMask:763,localPlayer:i,send:msg=>q.push([i,msg]),openEngine:()=>{opens++;return {step(){},checkpoint(){return{}},restore(){},release(){},close(){}};}}));peers.forEach(p=>p.announceStart());await fan();peers.forEach(p=>p.tick(()=>64));await fan();assert.equal(peers[2].requestFinish(),false,'no accidental live quit');
 peers[2].togglePause();await fan();assert.equal(peers[2].requestFinish(),true);await fan();const saved=peers[0].previousReplay();for(const p of peers){assert.equal(p.status().result,'left');assert.deepEqual(p.status().history,{nextFrame:1,end:'left'});assert.deepEqual(p.previousReplay(),saved);assert.equal(p.tick(()=>{throw Error('ended match sampled');}).advanced,false);}
 assert.equal(opens,n);const tape=await readMultiplayerReplay(saved,build);assert.equal(tape.status().end,'left');peers[0].close();assert.equal(peers[2].status().result,'left');}finally{peers.forEach(p=>p.close());}
});

for (const players of [2, 3]) {
  test(`${players}P seals and saves a common result at the last confirmed frame`, async () => {
    const build = {coreSHA256: 'a'.repeat(64), resourceSHA256: 'b'.repeat(64)};
    const rules = makeCoopRules({
      schema: 'th128-coop/1', mode: 'same-stage-coop', matchId: 'long-coop', epoch: 1,
      players, route: 'A', difficulty: 1, challengeMode: false,
      inputDelay: players === 2 ? 2 : 0, rollbackWindow: 2, seed: 17, ...build,
    });
    const peers = [];
    const packets = [];
    function deliver() {
      for (const [from, packet] of packets) {
        peers.forEach((peer, to) => { if (to !== from) peer.receive(packet, from); });
      }
      packets.length = 0;
    }
    try {
      for (let seat = 0; seat < players; seat++) {
        peers.push(await createCoopMatch({createTimeline,
          rules, localPlayer: seat, allowedMask: 763,
          send: packet => packets.push([seat, packet]),
          openEngine: () => ({step() {}, checkpoint: () => ({}), restore() {}, release() {}, close() {}}),
        }));
      }
      peers.forEach(peer => peer.announceStart());
      deliver();
      for (let frame = 0; frame < 216000; frame++) {
        peers.forEach(peer => assert.equal(peer.tick(64).advanced, true));
        if (frame === 215999 && rules.inputDelay === 0) {
          peers.forEach(peer => assert.deepEqual(peer.status().history, {nextFrame: 215999, end: null}));
          assert.equal(peers.at(-1).requestRestart(), true);
        }
        deliver();
      }
      const bytes = peers[0].previousReplay();
      for (const peer of peers) {
        const state = peer.status();
        assert.equal(state.result, 'time-limit');
        assert.equal(state.phase, 'ended');
        assert.deepEqual(state.history, {nextFrame: 216000, end: 'completed'});
        assert.deepEqual(peer.previousReplay(), bytes);
        assert.equal(peer.tick(() => { throw Error('ended match sampled'); }).advanced, false);
      }
      const replay = await readMultiplayerReplay(bytes, build);
      assert.equal(replay.read(215999).inputs.at(-1).held, 64);
      assert.equal(replay.read(216000), null);
      if (rules.inputDelay === 0) {
        await finishRestart(peers, () => {
          peers.forEach(peer => peer.flush());
          deliver();
        });
        peers.forEach(peer => {
          assert.equal(peer.status().epoch, 2, 'in-flight restart completes after the last frame');
          assert.deepEqual(peer.previousReplay(), bytes);
        });
      }
    } finally {
      peers.forEach(peer => peer.close());
    }
  });
}

for (const waitForPeers of [false, true]) {
  test(`3P pause and restart with delayed control packets (waitForPeers=${waitForPeers})`, async t => {
    const rules = makeCoopRules({
      schema: 'th128-coop/1', mode: 'same-stage-coop', matchId: 'delayed-third', epoch: 1,
      players: 3, route: 'A', difficulty: 1, challengeMode: false,
      inputDelay: 0, rollbackWindow: 2, seed: 17,
      coreSHA256: 'a'.repeat(64), resourceSHA256: 'b'.repeat(64),
    });
    let time = 0;
    const now = performance.now.bind(performance);
    t.mock.method(performance, 'now', () => now() + time);
    const peers = [], packets = [];
    t.after(() => peers.forEach(peer => peer.close()));
    for (let seat = 0; seat < rules.players; seat++) {
      peers.push(await createCoopMatch({
        createTimeline, rules, localPlayer: seat, allowedMask: 763, waitForPeers,
        send(packet) { packets.push([seat, packet]); },
        openEngine: () => ({step() {}, checkpoint: () => ({}), restore() {}, release() {}, close() {}}),
      }));
    }
    function deliver() {
      for (const [from, packet] of packets) {
        peers.forEach((peer, to) => { if (to !== from) peer.receive(packet, from); });
      }
      packets.length = 0;
      peers.forEach(peer => peer.flush());
    }
    peers.forEach(peer => peer.announceStart());
    deliver();
    peers.forEach(peer => peer.tick(64));
    deliver();
    peers[2].togglePause();
    time += 31000;
    if (!waitForPeers) {
      assert.throws(() => peers[2].flush(), /pause frontier timed out/);
      // Seat 1 has not received the pause. Its own pending restart also retains the old deadline.
      assert.equal(peers[0].requestRestart(), true);
      time += 31000;
      assert.throws(() => peers[0].flush(), /restart did not reach a common frame/);
      return;
    }
    assert.equal(peers[2].requestFinish(), false);
    assert.equal(peers[2].flush().history.nextFrame, 1);
    deliver();
    assert.ok(peers.every(peer => peer.status().phase === 'paused'));
    peers[0].togglePause();
    deliver();
    assert.ok(peers.every(peer => peer.status().phase === 'running'));
    peers.forEach(peer => peer.tick(128));
    deliver();
    peers[2].requestRestart();
    time += 31000;
    assert.deepEqual(peers[2].flush().history, {nextFrame: 2, end: null});
    assert.equal(peers[2].previousReplay(), null);
    deliver();
    await finishRestart(peers, deliver);
    assert.ok(peers.every(peer => peer.status().epoch === 2 && peer.status().phase === 'running'));
  });
}
