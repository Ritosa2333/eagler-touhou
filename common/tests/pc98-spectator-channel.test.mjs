import test from 'node:test';
import assert from 'node:assert/strict';
import {createPc98SpectatorChannel} from '../browser/pc98-spectator-channel.mjs';
import {gzipSync} from 'node:zlib';
import {createLocalSpectator} from '../browser/pc98-local-spectator.mjs';

test('paused PC98 playback queues the next match and resumes after the exact old tail',async()=>{
  let socket,error;const played=[],created=[];
  class Socket{constructor(){socket=this;}close(){}}
  const options={netplayUrl:'ws://localhost/?room=test&run=1',netplaySpectatorId:'viewer',netplayPlayerCount:2};
  const channel=createPc98SpectatorChannel(options,e=>{error=e;},Socket);
  const viewer=createLocalSpectator({game:'03',options,joinLive:false,channelFactory:()=>channel,validateHeader(){},validateRow(){},stable:JSON.stringify,
    createReplica:async(header,{onFrame})=>{created.push(header.match);let frame=0;return {get frame(){return frame;},stop(){},
      async advance(row){played.push([header.match,row.value]);frame++;},async present(){onFrame();}};},onError:e=>{error=e;}});
  const send=(kind,first=0,count=0,body=new Uint8Array())=>{
    const bytes=new Uint8Array(16+body.length),view=new DataView(bytes.buffer);bytes.set([80,57,56,83,1,kind,2,0]);
    view.setUint32(8,first,true);view.setUint32(12,count,true);bytes.set(body,16);socket.onmessage({data:bytes.buffer});
  };
  const match=n=>{
    socket.onmessage({data:JSON.stringify({type:'spectator-session',match:true,session:String(n+1).padStart(16,'0'),generation:n})});
    send(1,0,0,new TextEncoder().encode(JSON.stringify({game:'03',tickMs:1,spectatorInputOnly:true,match:n})));
    send(2,0,2,gzipSync(JSON.stringify([{value:n*10},{value:n*10+1}])));send(3,2);send(5,2);
  };
  const wait=async predicate=>{const end=Date.now()+1500;while(!predicate()){if(error)throw error;if(Date.now()>end)throw Error('playback timeout');await new Promise(resolve=>setTimeout(resolve,10));}};
  try{
    viewer.pause(true);match(0);match(1);
    await wait(()=>created.length===1);await new Promise(resolve=>setTimeout(resolve,60));
    assert.deepEqual(created,[0]);assert.deepEqual(played,[]);assert.equal(viewer.frame,0);
    viewer.pause(false);await wait(()=>played.length===4);
    assert.deepEqual(played,[[0,0],[0,1],[1,10],[1,11]]);
    viewer.pause(true);match(2);match(3);await new Promise(resolve=>setTimeout(resolve,60));
    viewer.live();await wait(()=>played.length===6);
    assert.deepEqual(created,[0,1,3]);assert.deepEqual(played.slice(-2),[[3,30],[3,31]]);
    assert.equal(error,undefined);
  }finally{viewer.stop();}
});

test('new matches queue after the complete confirmed tail until the viewer advances',async()=>{
  let socket,error,resets=0;
  class Socket{constructor(){socket=this;}close(){}}
  const channel=createPc98SpectatorChannel({netplayUrl:'ws://localhost/?room=test&run=1',netplaySpectatorId:'viewer',netplayPlayerCount:2},e=>{error=e;},Socket);
  channel.onreset=()=>resets++;
  const send=(kind,first=0,count=0,body=new Uint8Array())=>{
    const bytes=new Uint8Array(16+body.length),view=new DataView(bytes.buffer);
    bytes.set([80,57,56,83,1,kind,2,0]);view.setUint32(8,first,true);view.setUint32(12,count,true);bytes.set(body,16);socket.onmessage({data:bytes.buffer});
  };
  const begin=(generation)=>{
    socket.onmessage({data:JSON.stringify({type:'spectator-session',match:true,session:String(generation+1).padStart(16,'0'),generation})});
    send(1,0,0,new TextEncoder().encode(JSON.stringify({game:'03',spectatorInputOnly:true,match:generation})));
  };
  const read=first=>new Promise(resolve=>{channel.onmessage=({data})=>resolve(data);channel.postMessage({type:'pull',viewer:'test',first});});
  try{
    begin(0);send(2,0,2,gzipSync(JSON.stringify([{input:11},{input:22}])));send(3,2);send(5,2);
    begin(1);send(2,0,1,gzipSync(JSON.stringify([{input:33}])));send(5,1);
    await new Promise(resolve=>setTimeout(resolve,40));
    assert.equal(error,undefined);assert.equal(resets,1);assert.equal(channel.pendingSessions,1);
    const old=await read(0);assert.equal(old.header.match,0);assert.deepEqual(old.rows,[{input:11},{input:22}]);assert.equal(old.end.frame,2);
    assert.equal(channel.nextSession(),true);
    const current=await read(0);assert.equal(current.header.match,1);assert.deepEqual(current.rows,[{input:33}]);assert.equal(channel.pendingSessions,0);
    socket.onmessage({data:JSON.stringify({type:'spectator-session',match:true,session:'0000000000000002',generation:1})});
    await new Promise(resolve=>setTimeout(resolve,10));assert.match(error.message,/身份/);
  }finally{channel.close();}
});

test('a completed history accepts the relay bootstrap marker',async()=>{
  let socket,error;
  class MockSocket{constructor(){socket=this;} close(){} }
  const channel=createPc98SpectatorChannel({netplayUrl:'ws://localhost/?room=test&run=1',netplaySpectatorId:'viewer',netplayPlayerCount:2},e=>{error=e;},MockSocket);
  const packet=(kind,body='')=>{const content=new TextEncoder().encode(body),bytes=new Uint8Array(16+content.length);bytes.set([0x50,0x39,0x38,0x53,1,kind,2,0]);bytes.set(content,16);return bytes.buffer;};
  socket.onmessage({data:packet(1,JSON.stringify({game:'01'}))});
  socket.onmessage({data:packet(3)});
  socket.onmessage({data:packet(5)});
  socket.onclose({reason:'completed'});
  await new Promise(resolve=>setTimeout(resolve,20));
  assert.equal(error,undefined);assert.equal(channel.ready,true);channel.close();
});

test('selection is a latest-only snapshot, cleared when the battle opens',async()=>{
  let socket;
  class Socket{constructor(){socket=this;}close(){}}
  const channel=createPc98SpectatorChannel({netplayUrl:'ws://localhost/?room=test&run=1',netplaySpectatorId:'viewer'},assert.fail,Socket);
  const send=message=>socket.onmessage({data:JSON.stringify(message)});
  try{
    send({type:'pc98-selection',state:0x10});
    send({type:'pc98-selection',state:0x17});
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(channel.selection,0x17);
    assert.equal(channel.ready,false);
    assert.equal(channel.pendingSessions,0);
    send({type:'spectator-session',match:true,generation:0,session:'0000000000000001'});
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(channel.selection,undefined);
  }finally{channel.close();}
});
