import {test} from 'node:test';
import assert from 'node:assert/strict';
// TH02 moved to pc98-input/3; these peers still speak pc98-input/1.
const transports = await Promise.all(['th01', 'th03', 'th04'].map(async game =>
  [game, (await import(`../../${game}/web/netplay/input-transport.js`)).InputTransport]));

function setup(InputTransport, OtherTransport=InputTransport, legacyHello=false) {
  let now = 0;
  const queues = [[], []], timers = [], received = [[], []];
  const peers = [InputTransport, OtherTransport].map(Transport => new Transport('test', {now: () => now,
    repeat: (fn, ms) => {timers.push(ms); return fn;}, cancel: () => {}}));
  for (let id = 0; id < 2; id++) {
    const lane = fast => ({label: fast ? 'test-fast' : 'test', ordered: !fast,
      maxRetransmits: fast ? 0 : null, maxPacketLifeTime: null, readyState: 'open', bufferedAmount: 0,
      send(data) {
        if(legacyHello&&id===1&&!fast&&JSON.parse(data).kind==='hello')data=JSON.stringify({wire:'pc98-input/1',kind:'hello'});
        queues[id ^ 1].push({data, fast});
      }, close() {}});
    peers[id].bind(lane(false), false); peers[id].bind(lane(true), true);
    peers[id].onmessage = event => received[id].push(JSON.parse(event.data));
  }
  const deliver = id => {while (queues[id].length) {const {data, fast} = queues[id].shift(); peers[id].receive(data, fast);}};
  deliver(0); deliver(1); deliver(0);
  return {peers, queues, received, timers, deliver, time: value => {now = value;}, close: () => peers.forEach(p => p.close())};
}

for (const [game, InputTransport] of transports) test(`${game}: lost last frame is retried within one 60 Hz tick without breaking control order`, () => {
  const f = setup(InputTransport);
  try {
    assert.deepEqual(f.timers, [8, 8]);
    f.peers[0].send(JSON.stringify({type: 'frame', frame: 0}));
    assert.equal(f.queues[1].shift().fast, true); // drop first fast packet
    f.peers[0].send(JSON.stringify({type: 'control', value: 'after frame'}));
    f.deliver(1);
    assert.deepEqual(f.received[1], []); // fence waits for missing frame
    f.time(15); f.peers[0].pump(); assert.equal(f.queues[1].length, 0);
    f.time(16); f.peers[0].pump();
    const retry = f.queues[1][0];
    f.deliver(1); f.peers[1].receive(retry.data, true); // delayed duplicate
    assert.deepEqual(f.received[1], [{type:'frame',frame:0}, {type:'control',value:'after frame'}]);
    assert.equal(f.peers[0].transportStats.retransmitted, 1);
  } finally {f.close();}
});

test('th03 packet size accounting matches encoded JSON including unicode and escaped data', () => {
  const f=setup(transports.find(([game])=>game==='th03')[1]);
  try {
    for(let frame=0;frame<30;frame++)f.peers[0].send(JSON.stringify({type:'native-rollback-input',frame,input:frame,label:'夢"\\時空'}));
    const transport=f.peers[0], encoder=new TextEncoder();
    for(const limit of [100,200,500,1150,16384])for(const preferred of [undefined,1,15,30]){
      const actual=transport.packet(limit,preferred), expected=[];
      const append=entry=>{expected.push({id:entry.id,barrier:entry.barrier,data:entry.data});if(encoder.encode(JSON.stringify({wire:'pc98-input/1',kind:'inputs',ack:transport.receivedInput,entries:expected})).length>limit){expected.pop();return false;}return true;};
      if(preferred)append(transport.pending.get(preferred));
      for(const entry of transport.pending.values())if(entry.id!==preferred&&!append(entry))break;
      assert.deepEqual(actual.entries,expected);
    }
  } finally {f.close();}
});

for (const [game, InputTransport] of transports) test(`${game}: newer fast inputs do not cancel a reliable ACK during one-way loss`, () => {
  const f=setup(InputTransport);
  try {
    const send=frame=>f.peers[0].send(JSON.stringify({type:'frame',frame}));
    send(0); f.deliver(1);
    // The return fast lane is down; forward traffic still gets through.
    f.time(80); f.peers[0].pump(); f.deliver(1);
    f.time(81); send(1); f.deliver(1); f.peers[1].pump();
    f.queues[0].splice(0,f.queues[0].length,...f.queues[0].filter(packet=>!packet.fast));
    f.deliver(0);
    assert.equal(f.peers[0].transportStats.pending,0);
    assert.deepEqual(f.received[1].map(input=>input.frame),[0,1]);
  } finally {f.close();}
});

test('th03 delivers recovered inputs together before their fenced control', () => {
  const f=setup(transports.find(([game])=>game==='th03')[1]);
  try {
    const order=[];
    f.peers[1].oninputbatch=batch=>order.push(batch.map(text=>JSON.parse(text).frame));
    f.peers[1].onmessage=event=>order.push(JSON.parse(event.data).type);
    f.peers[0].send(JSON.stringify({type:'native-rollback-input',frame:0,input:0}));
    f.peers[0].send(JSON.stringify({type:'native-charge',frame:0,sample:[0,0,-1,0]}));
    const recovered=f.queues[1].pop();f.queues[1].length=0;
    f.peers[0].send(JSON.stringify({type:'native-rollback-proof'}));
    f.deliver(1);assert.deepEqual(order,[]);
    f.peers[1].receive(recovered.data,true);
    assert.deepEqual(order,[[0,0],'native-rollback-proof']);
  } finally {f.close();}
});

test('th03 recovers two dropped tick packets via the next fast packet', () => {
  const f=setup(Object.fromEntries(transports).th03);
  try {
    const sender=f.peers[0];
    for(let frame=0;frame<8;frame++){
      sender.batchInputs(()=>{
        sender.send(JSON.stringify({type:'native-rollback-input',frame,input:frame}));
        assert.equal(f.queues[1].length,0);
        sender.send(JSON.stringify({type:'native-charge',frame,sample:[0,0,-1,0]}));
      });
      assert.equal(f.queues[1].length,1);
      const {data,fast}=f.queues[1][0],packet=JSON.parse(data);
      assert.equal(fast,true);
      assert.deepEqual(packet.entries.slice(-2).map(e=>e[0]),[frame*2+1,frame*2+2]);
      assert.ok(packet.entries.every(Array.isArray),'each native tick has a compact wire encoding');
      assert.ok(new TextEncoder().encode(data).length<=1150);
      if(frame<2)f.queues[1].length=0;
      else {
        f.deliver(1);
        f.peers[1].receive(data,true);
        assert.equal(f.received[1].length,(frame+1)*2);
      }
    }
    assert.deepEqual(f.received[1].map(m=>[m.type,m.frame]),Array.from({length:8},(_,frame)=>[
      ['native-rollback-input',frame],['native-charge',frame],
    ]).flat());
    assert.equal(sender.transportStats.reliableRepairs,0);
    f.deliver(0);
  }finally{f.close();}
});

test('th03 does not flood the reliable lane while a batched tick is still in flight', () => {
  const f=setup(Object.fromEntries(transports).th03);
  try {
    const sender=f.peers[0];
    for(let frame=0;frame<13;frame++){
      f.time(frame*18);
      sender.batchInputs(()=>{
        sender.send(JSON.stringify({type:'native-rollback-input',frame,input:frame}));
        sender.send(JSON.stringify({type:'native-charge',frame,sample:[0,0,-1,0]}));
      });
      sender.pump();
    }
    assert.equal(f.queues[1].length,13);
    assert.ok(f.queues[1].every(packet=>packet.fast));
    f.time(299);sender.pump();
    assert.equal(sender.transportStats.reliableRepairs,0);
    f.time(300);sender.pump();
    const repair=f.queues[1].filter(packet=>!packet.fast);
    assert.equal(repair.length,1);
    assert.ok(new TextEncoder().encode(repair[0].data).length<=1150);
    assert.equal(JSON.parse(repair[0].data).entries[0][0],1);
  }finally{f.close();}
});

test('th03 still delivers fast input while a reliable proof is delayed', () => {
  const f=setup(transports.find(([game])=>game==='th03')[1]);
  try {
    const sender=f.peers[0],receiver=f.peers[1],seen=f.received[1];
    const first={type:'native-rollback-input',frame:119,input:0};
    const proof={type:'native-rollback-proof',frame:119,proof:123};
    const next={type:'native-rollback-input',frame:120,input:8};
    const charge={type:'native-charge',frame:120,sample:[0,0,-1,0]};
    for(const message of [first,proof])sender.send(JSON.stringify(message));
    sender.batchInputs(()=>{for(const message of [next,charge])sender.send(JSON.stringify(message));});
    const held=f.queues[1].splice(1,1)[0];
    assert.equal(held.fast,false);
    f.deliver(1);
    assert.deepEqual(seen,[first,next,charge]);
    receiver.receive(held.data,false);
    assert.deepEqual(seen,[first,next,charge,proof]);
    // A real lifecycle control still acts as a barrier for later inputs.
    const control={type:'control',value:'lifecycle'},last={...next,frame:121};
    sender.send(JSON.stringify(control));
    sender.send(JSON.stringify(last));
    const barrier=f.queues[1].shift();
    f.deliver(1);
    assert.deepEqual(seen.at(-1),proof);
    receiver.receive(barrier.data,false);
    assert.deepEqual(seen.slice(-2),[control,last]);
  } finally {f.close();}
});

test('th03 reliable repair and control order stay compatible with the unchanged pc98-input/1 transport', () => {
  const byGame=Object.fromEntries(transports),f=setup(byGame.th03,byGame.th01);
  try {
    for(const seat of [0,1]){
      f.peers[seat].send(JSON.stringify({type:'frame',frame:0,input:seat}));
      f.queues[seat^1].length=0;
      f.peers[seat].send(JSON.stringify({type:'native-rollback-proof',frame:119,proof:123}));
      f.deliver(seat^1);
      assert.deepEqual(f.received[seat^1],[]);
    }
    f.time(80);
    for(const seat of [0,1]){f.peers[seat].pump();f.queues[seat^1]=f.queues[seat^1].filter(packet=>!packet.fast);f.deliver(seat^1);}
    for(const seat of [0,1])assert.deepEqual(f.received[seat],[
      {type:'frame',frame:0,input:seat^1},
      {type:'native-rollback-proof',frame:119,proof:123},
    ]);
  } finally {f.close();}
});

test('th03 keeps rollback ticks in object encoding for a peer without compact support', () => {
  const {th03}=Object.fromEntries(transports),f=setup(th03,th03,true);
  try {
    const input={type:'native-rollback-input',frame:7,input:2**44+17};
    const charge={type:'native-charge',frame:7,sample:[3,1,-1,4]};
    f.peers[0].batchInputs(()=>{
      for(const message of [input,charge])f.peers[0].send(JSON.stringify(message));
    });
    const [{data}]=f.queues[1];
    assert.ok(JSON.parse(data).entries.every(row=>!Array.isArray(row)));
    f.deliver(1);
    assert.deepEqual(f.received[1],[input,charge]);
    f.peers[1].send(JSON.stringify(input));
    f.deliver(0);
    assert.deepEqual(f.received[0],[input]);
  }finally{f.close();}
});
