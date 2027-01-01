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
  assert.match(first.sent[0].chatRequest, /^[0-9-]+$/);
  assert.deepEqual(first.sent,[{type:'free-chat',serial:7,text:'发送测试',chatRequest:first.sent[0].chatRequest}]);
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

function waitingRoom(t) {
  const original = globalThis.WebSocket;
  globalThis.WebSocket = Socket;
  globalThis.document = {documentElement:{lang:'zh'}};
  t.mock.timers.enable({apis:['setTimeout']});
  const state = {input:0, requested:0, cleared:0, returned:0, failed:0};
  const module = {
    FS:{analyzePath:()=>({exists:true})}, HEAPU8:new Uint8Array(4096),
    _eagler_room_hud_buffer:()=>0, _eagler_room_hud_open(){}, _eagler_room_hud_close(){},
    _eagler_room_hud_begin(){}, _eagler_room_hud_name(){}, _eagler_room_hud_commit(){}, _eagler_room_hud_favorite(){},
    _eagler_room_hud_input:()=>state.input,
    _eagler_room_hud_return_requested(){const value=state.requested; state.requested=0; return value;},
    _eagler_room_hud_abandon_failed(){state.failed++;},
  };
  const hud = createRoomHudBridge({module,clearKeys(){state.cleared++;},onReturn(){state.returned++;}});
  t.after(()=>{hud.close();globalThis.WebSocket=original;delete globalThis.document;});
  const room = {roomInstance:'original',startSerial:7,phase:'running',playerCount:3,seats:['a','b','c'].map(clientId=>({clientId}))};
  function enter(snapshot=room, supported=true, url='ws://localhost/?room=ROOM&lobby=b&member=B') {
    const serial = snapshot.startSerial;
    const socket = hud.openRoomSocket(url,serial);
    socket.receive({type:'state',room:snapshot,roomDirectory:{runAbandon:supported}});
    socket.receive({type:'room-handoff-result',ok:true,owner:'game',serial});
    return socket;
  }
  function request(value=2) {state.requested=value;hud.frame();}
  return {state,hud,room,module,enter,request,tick:()=>t.mock.timers.tick(1000)};
}

test('the wait confirmation keeps battle keys out without chat, including during a lobby outage',t=>{
  const {state,hud,enter}=waitingRoom(t);
  const socket=enter();
  state.input=3;
  hud.frame();
  socket.dispatchEvent(new Event('close'));
  assert.equal(hud.active,false);
  hud.frame();
  assert.equal(state.cleared,1);
  for(const code of ['KeyZ','KeyX','Escape','Enter','ArrowLeft']) assert.equal(hud.ownsKey({code}),true);
  state.input=0;
  hud.frame();
  assert.equal(hud.ownsKey({code:'KeyZ'}),false);
  state.input=3;
  hud.frame();
  assert.equal(state.cleared,2);
  hud.close();
  assert.equal(hud.ownsKey({code:'Enter'}),false);
});

test('a confirmed abandonment retries the same run until a matching receipt arrives exactly once',async t=>{
  const {state,enter,request,room,tick}=waitingRoom(t);
  const socket=enter();
  request();
  request();
  await Promise.resolve();
  assert.equal(state.returned,0);
  assert.equal(socket.sent.length,1);
  const [out]=socket.sent;
  assert.match(out.id,/^[A-Za-z0-9_-]{1,64}$/);
  assert.deepEqual(out,{type:'run-abandon',id:out.id,serial:7,roomInstance:'original'});
  const receipt={...out,type:'run-abandon-result',ok:true,seat:1};
  socket.receive({type:'state',room:{...room,abandonedBy:1}});
  for(const wrong of [{serial:8},{roomInstance:'other'},{ok:false},{id:'expired'},{seat:3},{seat:2}]) socket.receive({...receipt,...wrong});
  tick();
  assert.deepEqual(socket.sent,[out,out]);
  socket.dispatchEvent(new Event('close'));
  tick();
  const resumed=enter({...room,abandonedBy:1});
  tick();
  assert.deepEqual(resumed.sent,[out]);
  socket.receive(receipt);
  await Promise.resolve();
  assert.equal(state.returned,0);
  resumed.receive(receipt);
  resumed.receive(receipt);
  await Promise.resolve();
  tick();
  assert.equal(state.returned,1);
  assert.equal(state.failed,0);
  assert.deepEqual(resumed.sent,[out]);
});

test('a missing receipt lets the player try again, without accepting a late first reply',async t=>{
  const {state,enter,request,tick}=waitingRoom(t);
  const socket=enter();
  request();
  for(let i=0;i<10;i++)tick();
  await Promise.resolve();
  assert.equal(state.failed,1);
  assert.equal(state.returned,0);
  assert.equal(socket.sent.length,10);
  request();
  const [first]=socket.sent, last=socket.sent.at(-1);
  assert.notEqual(first.id,last.id);
  socket.receive({...first,type:'run-abandon-result',ok:true,seat:1});
  await Promise.resolve();
  assert.equal(state.returned,0);
  socket.receive({...last,type:'run-abandon-result',ok:true,seat:1});
  await Promise.resolve();
  assert.equal(state.returned,1);
});

test('unsupported rooms keep waiting, and an ordinary return never requests a team exit',async t=>{
  const {state,enter,request,room}=waitingRoom(t);
  const old=enter(room,false);
  request();
  await Promise.resolve();
  assert.equal(state.failed,1);
  assert.equal(state.returned,0);
  assert.deepEqual(old.sent,[]);
  const socket=enter();
  request(1);
  await Promise.resolve();
  assert.equal(state.returned,1);
  assert.deepEqual(socket.sent,[]);
});

test('new runs, rooms and seats reject an old confirmation and its queued return',async t=>{
  const {state,enter,request,room,tick}=waitingRoom(t);
  for(const changed of [{startSerial:8},{roomInstance:'other'},{seats:[room.seats[1],room.seats[0],room.seats[2]]}]){
    const first=enter();
    request();
    assert.equal(first.sent.length,1);
    const reply={...first.sent[0],type:'run-abandon-result',ok:true,seat:1};
    const other=enter({...room,...changed});
    tick();
    first.receive(reply);
    other.receive(reply);
    await Promise.resolve();
    assert.deepEqual(other.sent,[]);
    assert.equal(state.returned,0);
  }
  const first=enter();
  request();
  first.receive({...first.sent[0],type:'run-abandon-result',ok:true,seat:1});
  enter({...room,startSerial:8});
  await Promise.resolve();
  assert.equal(state.returned,0);
});

test('confirmation while offline waits for a verified handoff and retries a thrown send',async t=>{
  const {state,hud,enter,request,tick,room}=waitingRoom(t);
  const lost=enter();
  lost.dispatchEvent(new Event('close'));
  request();
  tick();
  const interrupted=hud.openRoomSocket('ws://localhost/?room=ROOM&lobby=b&member=B',7);
  interrupted.receive({type:'state',room,roomDirectory:{runAbandon:true}});
  tick();
  assert.deepEqual(interrupted.sent,[]);
  const current=enter();
  interrupted.dispatchEvent(new Event('close'));
  let dropped;
  current.send=data=>{dropped=JSON.parse(data);throw Error('connection lost');};
  tick();
  delete current.send;
  tick();
  assert.deepEqual(current.sent,[dropped]);
  current.receive({...dropped,type:'run-abandon-result',ok:true,seat:2});
  await Promise.resolve();
  assert.equal(state.returned,1);
  assert.equal(state.failed,0);
});

function playingRoom(t) {
  const waiting=waitingRoom(t);
  const url='ws://localhost/?room=ROOM&lobby=b&member=B&roomInstance=original';
  const gameplay='ws://localhost/?room=ROOM&roomInstance=original&run=7&member=B&player=1';
  const failures=[];
  const transport=globalThis.__eaglerPeerTransport={
    route:'rtc',localPlayer:1,playerCount:3,signal:null,
    fail(message,notify){failures.push([message,notify]);this.disconnected=true;},
  };
  t.after(()=>{delete globalThis.__eaglerPeerTransport;});
  const options=waiting.module.eaglerOptions={netplayMode:'lan',netplayPlayer:1,netplayUrl:gameplay};
  return {...waiting,transport,options,url,gameplay,failures};
}

test('waiting requires a live handoff for the same player, transport and run',t=>{
  const {room,hud,url,gameplay,options,transport,enter}=playingRoom(t);
  const socket=hud.openRoomSocket(url,7);
  const state={type:'state',room,roomDirectory:{runAbandon:true}};
  socket.receive(state);
  assert.equal(hud.canWaitForPeer,false);
  socket.receive({type:'room-handoff-result',ok:true,owner:'game',serial:7});
  assert.equal(hud.canWaitForPeer,true);
  socket.receive({...state,roomDirectory:{runAbandon:false}});
  assert.equal(hud.active,true);
  assert.equal(hud.canWaitForPeer,false);
  socket.receive(state);
  assert.equal(hud.canWaitForPeer,true);
  options.netplayPlayer=0;
  assert.equal(hud.canWaitForPeer,false);
  options.netplayPlayer=1;
  globalThis.__eaglerPeerTransport={...transport};
  assert.equal(hud.canWaitForPeer,false);
  globalThis.__eaglerPeerTransport=transport;
  socket.receive({...state,room:{...room,phase:'lobby'}});
  assert.equal(hud.canWaitForPeer,false);
  for(const [name,value] of [['room','other'],['roomInstance','new'],['member','C'],['player','0'],['run','6'],['spectator','a']]){
    const other=new URL(gameplay);
    other.searchParams.set(name,value);
    options.netplayUrl=other.href;
    enter(room,true,url);
    assert.equal(hud.canWaitForPeer,false,name);
  }
  options.netplayUrl=gameplay;
  const relay=enter(room,true,url);
  transport.route='relay';
  assert.equal(hud.canWaitForPeer,true);
  relay.dispatchEvent(new Event('close'));
  assert.equal(hud.canWaitForPeer,false);
});

test('the room can end an offline peer connection on behalf of seat zero, without echoing',t=>{
  const {state,room,enter,url,failures}=playingRoom(t);
  const socket=enter(room,true,url);
  const announce=abandonedBy=>socket.receive({type:'state',room:{...room,abandonedBy}});
  for(const value of [undefined,null,'','0',' ',true,-1,1,1.5,3]) announce(value);
  assert.deepEqual(failures,[]);
  announce(0);
  announce(0);
  assert.deepEqual(failures,[['RTC peer P1 disconnected',false]]);
  assert.deepEqual(socket.sent,[]);
  assert.equal(state.returned,0);
});

test('the original room decision survives a handoff, but does not end another game or viewer',t=>{
  const {room,hud,enter,options,url,gameplay,transport,failures}=playingRoom(t);
  const ended={...room,abandonedBy:2};
  for(const [name,value] of [['room','other'],['roomInstance','other'],['roomInstance',''],['member','A'],['member',''],
      ['run','8'],['player','0'],['spectator','b']]){
    const other=new URL(gameplay);
    other.searchParams.set(name,value);
    options.netplayUrl=other.href;
    enter(ended,true,url);
  }
  options.netplayUrl=gameplay;
  for(const flag of ['netplaySpectator','replayViewer']){
    options[flag]=true;
    enter(ended,true,url);
    options[flag]=false;
  }
  enter(ended,false,url);
  enter({...ended,phase:'lobby'},true,url);
  enter({...ended,seats:[room.seats[0],room.seats[1],{clientId:' '}]},true,url);
  enter({...ended,seats:[room.seats[0],room.seats[1],room.seats[1]]},true,url);
  enter(ended,true,url.replace('member=B','member='));
  enter(ended,true,url.replace('roomInstance=original','roomInstance='));
  enter({...ended,startSerial:8},true,url);
  enter({...ended,roomInstance:'other'},true,url);
  for(const flag of ['closed','relayReleased','failed']){
    transport[flag]=true;
    enter(ended,true,url);
    transport[flag]=false;
  }
  const old=enter(room,true,url);
  const current=enter(room,true,url);
  old.receive({type:'state',room:ended});
  globalThis.__eaglerPeerTransport={...transport};
  current.receive({type:'state',room:ended});
  assert.deepEqual(failures,[]);
  globalThis.__eaglerPeerTransport=transport;
  hud.close();
  enter(ended,true,url);
  assert.deepEqual(failures,[['RTC peer P3 disconnected',false]]);
});

test('a restored game sees the first confirmer even when that player has left the room',t=>{
  const {room,enter,url,failures}=playingRoom(t);
  const ended={...room,seats:[null,...room.seats.slice(1)],abandonedBy:0};
  enter(ended,false,url);
  enter(ended,true,url.replace('member=B','member=A'));
  enter({...ended,startSerial:8},true,url);
  enter({...ended,playerCount:2,seats:[room.seats[0],room.seats[1],null],abandonedBy:2},true,url);
  assert.deepEqual(failures,[]);
  const socket=enter(ended,true,url);
  socket.receive({type:'state',room:ended});
  assert.deepEqual(failures,[['RTC peer P1 disconnected',false]]);
  assert.deepEqual(socket.sent,[]);
});

test('simultaneous confirmations use the original run seats across a reconnect',async t=>{
  const {room,state,module,enter,request,tick}=waitingRoom(t);
  const game='ws://localhost/?room=ROOM&run=7&member=B';
  module.eaglerOptions={netplayUrl:game};
  const socket=enter(room);
  request();
  const [out]=socket.sent;
  const receipt={...out,type:'run-abandon-result',ok:true,seat:0};
  socket.dispatchEvent(new Event('close'));
  const ended={...room,seats:[null,...room.seats.slice(1)],abandonedBy:0};
  const unsupported=enter(ended,false);
  unsupported.receive(receipt);
  const current=enter(ended);
  socket.receive(receipt);
  module.eaglerOptions.netplayUrl=game.replace('member=B','member=A');
  current.receive(receipt);
  module.eaglerOptions.netplayUrl=game;
  for(const wrong of [{id:'expired'},{serial:6},{roomInstance:'other'},{seat:-1},{seat:1}])
    current.receive({...receipt,...wrong});
  tick();
  await Promise.resolve();
  assert.equal(state.returned,0);
  assert.deepEqual(current.sent,[out]);
  current.receive(receipt);
  current.receive(receipt);
  await Promise.resolve();
  tick();
  assert.equal(state.returned,1);
  assert.equal(state.failed,0);
  assert.deepEqual(current.sent,[out]);
});

test('a later lobby seat cannot be the first confirmer in a smaller run',async t=>{
  const {room,state,enter,request,tick}=waitingRoom(t);
  const socket=enter({...room,playerCount:2,seats:[...room.seats.slice(0,2),null]});
  request();
  const [out]=socket.sent;
  const resumed=enter({...room,phase:'lobby'});
  const reply={...out,type:'run-abandon-result',ok:true,seat:2};
  resumed.receive(reply);
  tick();
  assert.deepEqual(resumed.sent,[out]);
  resumed.receive({...reply,seat:0});
  await Promise.resolve();
  assert.equal(state.returned,1);
});

test('our own decision stops play, yet only a live receipt returns us to the room',async t=>{
  const {module,state,room,enter,request,tick,transport,url,failures}=playingRoom(t);
  module._eagler_room_hud_peer=()=>{};
  transport.peers=new Map();
  let stops=0;
  transport.stopGameplayForAbandonment=()=>{transport.gameplayStopped=true;stops++;};
  const socket=enter(room,true,url);
  request();
  const [first]=socket.sent;
  const ended={...room,abandonedBy:1};
  socket.receive({type:'state',room:ended,roomDirectory:{runAbandon:false}});
  assert.equal(stops,0);
  socket.receive({type:'state',room:ended,roomDirectory:{runAbandon:true}});
  socket.receive({type:'state',room:ended});
  socket.receive({type:'state',room:ended});
  assert.equal(stops,1);
  socket.dispatchEvent(new Event('close'));
  tick();
  const resumed=enter(ended,true,url);
  for(let i=0;i<9;i++)tick();
  assert.equal(stops,1);
  assert.equal(state.failed,1);
  assert.deepEqual(failures,[]);
  request();
  const next=resumed.sent.at(-1);
  assert.notEqual(next.id,first.id);
  const receipt={...first,type:'run-abandon-result',seat:1,ok:true};
  resumed.receive(receipt);
  await Promise.resolve();
  assert.equal(state.returned,0);
  resumed.receive({...receipt,id:next.id});
  await Promise.resolve();
  assert.equal(state.returned,1);
});
