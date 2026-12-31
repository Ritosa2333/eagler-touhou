import {createManagedTransport} from '../browser/managed-transport.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
test('TH04 reports the Relay route failure reason on either socket',()=>{
 for(const source of [0,1]){
  const sockets=[],errors=[];
  class Socket {constructor(){sockets.push(this);}close(){}}
  const transport=createManagedTransport({netplayPlayer:1,netplayPlayerCount:3,netplayUrl:'ws://example.test/?member=member&run=1'},
   ['host','guest','guest2'],error=>errors.push(error.message),'TH04',{WebSocket:Socket});
  transport.connect();
  const reason='WebRTC connection timed out';
  sockets[source].onmessage({data:JSON.stringify({type:'route',mode:'failed',reason})});
  assert.deepEqual(errors,[reason]);
  assert.equal(transport.status.disconnected,true);
 }
});
test(`th04 keeps an established direct game running if signaling disconnects`,async(t)=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const sockets=[];class Socket {constructor(url){this.url=url;this.readyState=1;this.sent=[];sockets.push(this);}send(value){this.sent.push(value);}close(){this.readyState=3;this.onclose?.({code:1006,reason:''});}}
 const environment={WebSocket:Socket},failures=[],roles=['host','guest'];
 const transport=createManagedTransport({netplayPlayer:0,netplayPlayerCount:2,netplayUrl:'ws://example.test/?member=member&run=1'},roles,e=>failures.push(e),'TH04',environment);
 const channel=transport.channelFor('guest');let opened=0;channel.onopen=()=>opened++;
 transport.connect();const status=transport.status,peer=status.peers.get(1),sent=[];
 peer.rtc={readyState:'open',bufferedAmount:0,send:value=>sent.push(value),close(){}};
 sockets[1].onmessage({data:JSON.stringify({type:'route',mode:'rtc'})});
 assert.equal(opened,1);sockets[1].close();sockets[0].close();
 assert.equal(channel.readyState,'open');assert.equal(status.disconnected,false);assert.deepEqual(failures,[]);
 channel.send('{"type":"input","frame":1}');assert.equal(sent.length,1);
 t.mock.timers.tick(1000);assert.equal(sockets.length,3,'signaling reconnects while RTC stays active');
 sockets[2].onmessage({data:JSON.stringify({type:'peers',peers:[1],route:'rtc'})});assert.equal(peer.rtc.readyState,'open');assert.equal(channel.readyState,'open');assert.deepEqual(failures,[]);transport.close();
});

test(`th04 keeps relayed gameplay running while signaling reconnects`,async(t)=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const sockets=[];class Socket {constructor(){this.readyState=1;this.sent=[];sockets.push(this);}send(value){this.sent.push(value);}close(){this.readyState=3;this.onclose?.({code:1006,reason:''});}}
 const environment={WebSocket:Socket},failures=[];
 const transport=createManagedTransport({netplayPlayer:0,netplayPlayerCount:2,netplayUrl:'ws://example.test/?member=member&run=1'},['host','guest'],e=>failures.push(e),'TH04',environment);
 const channel=transport.channelFor('guest');transport.connect();sockets[1].onmessage({data:JSON.stringify({type:'route',mode:'relay'})});
 sockets[1].close();channel.send('{"type":"input","frame":1}');assert.equal(sockets[0].sent.length,1);assert.equal(channel.readyState,'open');
 t.mock.timers.tick(1000);assert.equal(sockets.length,3);sockets[2].onmessage({data:JSON.stringify({type:'peers',peers:[1],route:'relay'})});assert.deepEqual(failures,[]);assert.equal(channel.readyState,'open');transport.close();
});
