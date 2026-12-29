import {driver} from './web-frames.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import {Netplay} from '../../../ports/th19/web/sdl-runtime/netplay.mjs';
function simulate(rtt,delay=0){
 const queue=[],committed=[[],[]];let now=0;
 const peers=[0,1].map(side=>{
  const core={HEAP32:new Int32Array(0),_th19_rollback_can_predict:()=>0,
   _th19_network_step:(f,a,b)=>{committed[side].push([f,a,b]);return 1;},
   _th19_played_frames:()=>1,_th19_network_hash:()=>42};
  const p=new Netplay(core);Object.assign(p,{driver:driver(side),side,delay,lastTick:0,budget:0,inputBudget:0,nextInputFrame:delay});
  p.sample=()=>({keys:(Math.floor(now/240)%2)?1:0,direct:0,x:0,y:0});
  p.send=bytes=>{if(bytes[5]===3)queue.push({at:now+rtt/2,to:1-side,bytes:bytes.slice()});};
  p.confirm=()=>{};p.compare=()=>{};p.prepareRollback();return p;
 });
 globalThis.__th19PeerTransport={peers:new Map([[0,{rttMs:rtt}],[1,{rttMs:rtt}]])};
 for(now=8;now<=6000;now+=8){
  for(let i=queue.length-1;i>=0;i--)if(queue[i].at<=now){const {to,bytes}=queue.splice(i,1)[0],v=new DataView(bytes.buffer);peers[to].rollback.receive(v.getUint32(6,true),{keys:v.getUint16(10,true),direct:bytes[12],x:v.getFloat32(13,true),y:v.getFloat32(17,true)});}
  for(const p of peers)p.pumpRollback(now);
 }
 const frames=Math.min(...peers.map(p=>p.frame));
 assert.deepEqual(committed[0].slice(0,frames),committed[1].slice(0,frames));
 const lead=peers.map(p=>p.nextInputFrame-p.frame);
 return {frames,fps:frames/6,lead};
}
for(const rtt of [40,100,200])test(`confirmed UI input pipeline at ${rtt}ms RTT`,()=>{
 const result=simulate(rtt);console.log({rtt,...result});assert.ok(result.fps>55,JSON.stringify(result));assert.ok(result.lead.every(n=>n<=16));
});
test('configured input delay remains contiguous',()=>{assert.ok(simulate(100,4).fps>55);});

test('strict play waits at a gap, then commits two complete rows in seat order', () => {
 const rows=[], confirmed=[];
 const peer=new Netplay({
  _th19_network_step(frame,left,right,...rest){rows.push([frame,left,right,rest.at(-1)]);return 1;},
  _th19_played_frames:()=>1,
 });
 const now=performance.now();
 Object.assign(peer,{side:1,delay:0,driver:driver(1,0),lastTick:now,lastReceived:now,lastPing:now,
  active:true,connected:true,routeReady:true,socket:{readyState:WebSocket.OPEN},budget:2,inputBudget:2,nextInputFrame:0});
 const input=keys=>({keys,direct:0,x:0,y:0});
 peer.sample=()=>input(16);peer.send=()=>{};
 peer.confirm=frame=>confirmed.push(frame);
 peer.remote.set(1,input(4));
 peer.pump();
 assert.deepEqual(rows,[]);
 assert.equal(peer.driver.confirmed(),-1);
 peer.remote.set(0,input(1));
 peer.pump();
 assert.deepEqual(rows,[[0,1,16,0],[1,4,16,1]]);
 assert.deepEqual(confirmed,[0,1]);
 assert.equal(peer.driver.confirmed(),1);
});
