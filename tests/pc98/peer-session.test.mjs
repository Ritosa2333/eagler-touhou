import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {instantiateRollback} from '../../common/families/pc98/rollback-client.mjs';

const module=await WebAssembly.compile(await readFile(new URL('../../common/families/pc98/rollback-core.wasm',import.meta.url)));

// Exercise the production session codec and frame driver with an in-memory
// carrier. The browser bindings and real relay are covered by mixed-room.mjs.
function pair({title=2,mode=0,delay=0,otherAbi=53,wait=false}={}){
    const packets=[[],[]];
    const peers=packets.map((queue,seat)=>{
        let api;
        const bytes=()=>new Uint8Array(api.memory.buffer);
        const send=(offset,size)=>{packets[1-seat].push(bytes().slice(offset,offset+size));return 1;};
        const sendTo=(player,offset,size)=>{assert.equal(player,1-seat);return send(offset,size);};
        const zero=()=>0;
        api=instantiateRollback(module,{
            eagler_peer_close:zero,eagler_peer_connect:(_url,_tag,_seat,_count,flags)=>{assert.equal(flags,wait?5:1);return 1;},eagler_peer_is_open:()=>1,
            eagler_peer_failed:zero,eagler_peer_recovering:zero,eagler_peer_disconnected:zero,
            eagler_calibration_suspended:zero,eagler_peer_buffered_amount:zero,
            eagler_peer_send:send,eagler_peer_send_to:sendTo,eagler_peer_send_repair_to:sendTo,
            eagler_peer_poll_size:()=>queue[0]?.length??0,
            eagler_peer_poll_copy(offset,size){
                const packet=queue.shift();
                assert.equal(size,packet.length);
                bytes().set(packet,offset);
                return size;
            },
        });
        const url=new TextEncoder().encode('ws://127.0.0.1:1/');
        bytes().set(url,api.pc98_room_text());
        const room=api.pc98_room_connect(title,2,seat,123,234,345,seat?otherAbi:53,mode,delay,url.length,0,...(wait?[1]:[]));
        assert(room);
        return new Proxy({}, {get:(_,name)=>(...args)=>api['pc98_room_'+name](room,...args)});
    });
    return peers;
}
function connect(peers){
    for(let i=1;i<=8;++i){
        const result=peers.map(p=>p.pump(i));
        if(result.some(value=>value<0))return false;
        if(result.every(value=>value===1))return true;
    }
    throw Error('Unfinished PC-98 handshake');
}

test('PC-98 mixed sessions reject a mismatched agreement before input',()=>{
    const peers=pair({otherAbi:54});
    try{
        assert(!connect(peers));
        assert(peers.every(p=>!p.needs_input()&&!p.next()));
    }finally{for(const p of peers)p.close();}
});

for(const title of [1,2,3])test('TH0'+title+' mixed strict delay has neutral initial rows and no duplicate capture',()=>{
    const peers=pair({title,mode:1,delay:3});
    try{
        assert(connect(peers));
        const [a,b]=peers;
        for(let i=0;i<3;++i){
            for(const p of peers){
                assert(p.needs_input()&&p.capture(p===a?1:2,10+i));
                assert(!p.capture(8,10+i));
            }
            if(!i){
                // Each side announces the exact neutral lead-in. Strict
                // mode waits even for frame zero until that packet arrives.
                assert.equal(a.prepare(0),0);
                assert(a.pump(10)&&b.pump(10));
            }
            for(const p of peers){
                assert.equal(p.prepare(0),1);
                assert.equal(p.input(0)+p.input(1),0);
                assert(p.finish(i));
                assert.equal(p.confirmed(),i);
            }
        }
        assert(a.capture(1,14));
        assert.equal(a.prepare(0),1);
        assert.deepEqual([a.input(0),a.input(1)],[1,2]);
        assert(a.finish(3));
        assert(!a.finish(3));
        assert(a.capture(1,15));
        assert.equal(a.prepare(0),0);
        assert(a.pump(16)&&b.pump(16));
        assert.equal(a.prepare(0),1);
    }finally{for(const p of peers)p.close();}
});

test('TH02 restores a late touch sample and settles only the corrected frame',()=>{
    const peers=pair();
    try{
        assert(connect(peers));
        const [a,b]=peers;
        const sample=2**44+2**40+16383*4096+2**26+32;
        assert(a.capture(1,10));
        assert.equal(a.prepare(0),2);
        assert.equal(a.input(1),0);
        assert(a.finish(0));
        assert.equal(a.confirmed()>>>0,0xffffffff);
        assert(b.capture(sample,10));
        assert(a.pump(11));
        assert.equal(a.correction(),0);
        assert(a.rewind(0));
        assert.equal(a.replay_end(),1);
        assert.equal(a.prepare(0),1);
        assert.equal(a.input(1),sample);
        assert(a.finish(0));
        assert.equal(a.confirmed(),0);
        assert.equal(a.replay_end()>>>0,0xffffffff);
    }finally{for(const p of peers)p.close();}
});

for(const title of [1,2,3])test('TH0'+title+' mixed room waits only for a launch with an exit prompt',()=>{
    for(const wait of [false,true]){
        const peers=pair({title,mode:2,wait});
        try{
            assert(connect(peers));
            const [a,b]=peers;
            assert(a.capture(1,20));
            assert.equal(a.pump(20),1);
            assert.equal(a.pump(15019),1);
            if(!wait){
                assert.equal(a.pump(15020),-9);
                continue;
            }
            assert.equal(a.pump(15020),3);
            assert.equal(a.pump(30020),3);
            assert.equal(a.needs_input(),0);
            assert.equal(a.prepare(0),0);
            assert.equal(a.next(),0);
            assert.equal(b.pump(30021),1);
            assert(b.capture(2,30021));
            assert.equal(a.pump(30022),1);
            for(const p of peers){
                assert.equal(p.prepare(0),1);
                assert.equal(p.input(0),1);
                assert.equal(p.input(1),2);
                assert(p.finish(0));
                assert.equal(p.next(),1);
            }
        }finally{for(const p of peers)p.close();}
    }
});
