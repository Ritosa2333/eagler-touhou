import assert from 'node:assert/strict';
import {test} from 'node:test';
import {InputTransport} from '../../../common/browser/input-transport.mjs';

function pair(){
    let now=0;
    const queues=[[],[]],seen=[];
    const transport=[0,1].map(()=>new InputTransport('th02-inputs',{
        now:()=>now,repeat:()=>0,cancel(){},
    }));
    for(const [seat,peer] of transport.entries())for(const fast of [false,true])peer.bind({
        label:fast?'th02-inputs-fast':'th02-inputs',ordered:!fast,maxRetransmits:fast?0:null,
        readyState:'open',bufferedAmount:0,close(){},send:text=>queues[1-seat].push({text,fast}),
    },fast);
    function deliver(seat){
        for(const {text,fast} of queues[seat].splice(0))transport[seat].receive(text,fast);
    }
    deliver(0);deliver(1);
    transport[1].onmessage=({data})=>seen.push(JSON.parse(data));
    return {transport,queues,seen,deliver,at:ms=>{now=ms;}};
}

test('a lost tail is repaired before another local frame or ACK is available',()=>{
    const {transport:[sender,receiver],queues,seen,deliver,at}=pair();
    for(let frame=0;frame<6;frame++)sender.send(JSON.stringify({type:'input',frame,mask:frame}));
    queues[1].splice(1);
    deliver(1);
    assert.equal(receiver.transportStats.receivedThrough,1);
    at(48);sender.pump();deliver(1);
    assert.equal(receiver.transportStats.receivedThrough,6);
    assert.equal(seen.length,6);
    sender.close();receiver.close();
});

test('a fast lane close preserves outstanding inputs and the control fence',()=>{
    const {transport:[sender,receiver],queues,seen,deliver,at}=pair();
    const input=frame=>sender.send(JSON.stringify({type:'input',frame,mask:1024}));
    input(0);
    const lost=queues[1].shift();
    sender.send(JSON.stringify({type:'command',value:'after input'}));
    sender.fast.onclose();
    receiver.fast.onclose();
    deliver(1);
    assert.deepEqual(seen.map(m=>m.type),['input','command']);
    input(1);
    assert(queues[1].every(packet=>!packet.fast));
    deliver(1);
    receiver.receive(lost.text,true);
    assert.deepEqual(seen.map(m=>m.frame),[0,undefined,1]);
    at(48);receiver.pump();deliver(0);
    assert.equal(sender.transportStats.pending,0);
    receiver.control.onclose();
    assert.equal(receiver.readyState,'closed');
    sender.close();
});

test('fast sends keep the latest three inputs and the oldest hole without replaying a full RTT',()=>{
    const {transport,queues,seen,deliver,at}=pair();
    const [sender,receiver]=transport;
    for(let frame=0;frame<16;++frame)sender.send(JSON.stringify({type:'input',frame,mask:0}));
    const fastPackets=queues[1].splice(0);
    assert(fastPackets.every(({text})=>JSON.parse(text).entries.length<=4));
    assert.deepEqual(JSON.parse(fastPackets.at(-1).text).entries,[[16,0,15,0],[15,0,14,0],[14,0,13,0],[1,0,0,0]]);
    // Lose a stretch of fast packets; the checkpoint must still wait for the
    // reliable repair and every input must be published exactly once.
    receiver.receive(fastPackets.at(-1).text,true);
    sender.send(JSON.stringify({type:'command',value:'after inputs'}));
    sender.send(JSON.stringify({type:'check',frame:16}));
    sender.send(JSON.stringify({type:'input',frame:16,mask:0}));
    deliver(1);
    assert.deepEqual(seen.at(-1),{type:'check',frame:16},'the independent state check bypasses the missing rows');
    assert(!seen.some(message=>message.type==='command'));
    at(32);receiver.pump();deliver(0);
    assert.deepEqual([...sender.pending.keys()],Array.from({length:12},(_,i)=>i+2),'only the missing inputs need repair');
    at(112);sender.pump();deliver(1);
    assert.equal(sender.transportStats.reliableRepairs,1);
    assert.deepEqual(seen.filter(message=>message.type==='input').map(message=>message.frame).sort((a,b)=>a-b),Array.from({length:17},(_,i)=>i));
    assert.deepEqual(seen.slice(-2),[{type:'command',value:'after inputs'},{type:'input',frame:16,mask:0}]);
    receiver.pump();deliver(0);
    assert.equal(sender.transportStats.pending,0);
    transport.forEach(peer=>peer.close());
});
