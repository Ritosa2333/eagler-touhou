import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRoomHudBridge} from './room-hud-bridge.mjs';

class Socket extends EventTarget {
  static OPEN = 1;
  readyState = 1;
  sent = [];
  send(data) { this.sent.push(JSON.parse(data)); }
  receive(row) { this.dispatchEvent(new MessageEvent('message',{data:JSON.stringify(row)})); }
}

test('the game observes its own room, drops old actions and discards a late path sample',async t=>{
  const original = globalThis.WebSocket;
  globalThis.WebSocket = Socket;
  globalThis.document = {documentElement:{lang:'zh'}};
  t.after(()=>{
    globalThis.WebSocket = original;
    delete globalThis.document;
    delete globalThis.__eaglerPeerTransport;
  });
  const names = [], routes = [], messages = [];
  const heap = new Uint8Array(4096);
  const text = (index,len) => new TextDecoder().decode(heap.subarray(index,index+len));
  const module = {
    FS:{analyzePath:()=>({exists:true})},
    HEAPU8:heap,
    _eagler_room_hud_buffer:()=>0,
    _eagler_room_hud_open:versus=>assert.equal(versus,1),
    _eagler_room_hud_begin:()=>{messages.length=0;},
    _eagler_room_hud_name:(seat,index,len)=>{names[seat]=text(index,len);},
    _eagler_room_hud_peer:(seat,index,len,rtt)=>routes.push([seat,text(index,len),rtt]),
    _eagler_room_hud_message:(a,b,c,d)=>messages.push([text(a,b),text(c,d)]),
    _eagler_room_hud_input:()=>0,
    _eagler_room_hud_return_requested:()=>0,
    _eagler_room_hud_commit(){},
    _eagler_room_hud_favorite(){},
    _eagler_room_hud_close(){},
  };
  const hud = createRoomHudBridge({module,versus:true});
  t.after(()=>hud.close());
  const enter = serial=>{
    const socket=hud.openRoomSocket('ws://localhost/?room=ROOM&lobby=a',serial);
    socket.receive({type:'state',room:{startSerial:serial,seats:[
      {clientId:'a',name:'本地'},{clientId:'b',name:'对手'},null]}});
    assert.equal(hud.active,false);
    socket.receive({type:'room-handoff-result',ok:true,serial,owner:'game'});
    assert.equal(hud.active,true);
    return socket;
  };
  const first=enter(7);
  assert.deepEqual(names,['本地','对手']);
  const send=module.sendRoomHudChat;
  send(7,1,'未登录');
  assert.deepEqual(first.sent,[]);
  first.receive({type:'chat-status',registered:true,authorId:'local'});
  send(7,1,'  发送测试  ');
  assert.deepEqual(first.sent,[{type:'free-chat',serial:7,text:'发送测试'}]);
  assert.deepEqual(messages,[]);
  first.receive({type:'free-chat',room:'ROOM',serial:7,name:'本地',seat:0,
    clientId:'a',authorId:'local',messageId:1,text:'发送测试'});
  assert.deepEqual(messages,[['本地','发送测试']]);
  let complete;
  const transport=globalThis.__eaglerPeerTransport={
    playerCount:2,localPlayer:0,route:'rtc',peers:new Map([[1,{pc:{}}]]),
    selectedCandidateSummary:()=>new Promise(resolve=>{complete=resolve;}),
  };
  hud.frame();
  const next=enter(8);
  send(7,0,'nice');
  module.sendRoomHudChat(7,0,'nice');
  assert.deepEqual(next.sent,[]);
  assert.equal(first.sent.length,1);
  first.dispatchEvent(new Event('close'));
  complete({path:'direct',rtt:99});
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(routes,[]);
  transport.selectedCandidateSummary=async()=>({path:'direct',rtt:8});
  hud.frame();
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(routes,[[1,'direct',8]]);
  next.receive({type:'state',room:{startSerial:9,seats:[]}});
  assert.equal(hud.active,false);
  assert.equal(module.sendRoomHudChat,undefined);
});

test('a local wait can end before handoff and after a lost lobby, but never from a retired HUD',async t=>{
  const original = globalThis.WebSocket;
  globalThis.WebSocket = Socket;
  globalThis.document = {documentElement:{lang:'zh'}};
  t.after(()=>{globalThis.WebSocket = original; delete globalThis.document;});
  const rounds = [];
  let attached = false, requested = false, returns = 0;
  const module = {
    FS:{analyzePath:()=>({exists:true})},
    HEAPU8:new Uint8Array(4096),
    _eagler_room_hud_buffer:()=>0,
    _eagler_room_hud_open(){attached = true;},
    _eagler_room_hud_begin(round){rounds.push(round);},
    _eagler_room_hud_commit(){},
    _eagler_room_hud_favorite(){},
    _eagler_room_hud_input:()=>0,
    _eagler_room_hud_return_requested() {
      assert.ok(attached);
      const result = requested;
      requested = false;
      return result;
    },
    _eagler_room_hud_close(){attached = requested = false;},
  };
  const hud = createRoomHudBridge({module,onReturn:()=>{returns++;}});
  t.after(()=>hud.close());
  const url = 'ws://localhost/?room=TEST&lobby=a';
  const socket = hud.openRoomSocket(url,7);
  assert.equal(attached,true);
  assert.equal(hud.active,false);
  requested = true;
  hud.frame();
  await Promise.resolve();
  assert.equal(returns,1);
  socket.receive({type:'state',room:{startSerial:7,seats:[{clientId:'a'},{clientId:'b'}]}});
  socket.receive({type:'room-handoff-result',ok:true,serial:7,owner:'game'});
  assert.equal(hud.active,true);
  socket.dispatchEvent(new Event('close'));
  assert.equal(hud.active,false);
  assert.equal(module.sendRoomHudChat,undefined);
  assert.equal(rounds.at(-1),0);
  assert.equal(attached,true);
  requested = true;
  hud.frame();
  hud.frame();
  await Promise.resolve();
  assert.equal(returns,2);
  requested = true;
  hud.frame();
  hud.openRoomSocket(url,8);
  await Promise.resolve();
  assert.equal(returns,2);
  hud.close();
  assert.equal(attached,false);
  hud.frame();
});
