import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {after, test} from 'node:test';
import {setTimeout as delay} from 'node:timers/promises';
import {WebSocket} from 'ws';

const grace = 300;
const relay = spawn(process.execPath, ['src/netplay-relay.mjs'], {
  windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
  env: {...process.env, EAGLER_NETPLAY_RELAY_HOST: '127.0.0.1', EAGLER_NETPLAY_RELAY_PORT: '0',
    EAGLER_NETPLAY_STUN_URLS: '', EAGLER_NETPLAY_GAMEPLAY_RELAY_FALLBACK: '1',
    EAGLER_NETPLAY_LOBBY_RECONNECT_GRACE_MS: String(grace)},
});
let log = '';
for (const stream of [relay.stdout, relay.stderr]) stream.on('data', data => {log += data;});
after(async () => {
  if (relay.exitCode !== null) return;
  const exited = once(relay, 'exit');
  relay.kill();
  await exited;
});
async function until(read, context) {
  const deadline = Date.now() + 5000;
  do {
    const found = read();
    if (found) return found;
    await delay(10);
  } while (Date.now() < deadline);
  throw new Error(context + '\n' + log);
}

for (const mode of ['relay', 'rtc']) test(`the ${mode} run retains a player after the lobby reconnect grace`, async t => {
  const port = (await until(() => /listening ws:\/\/127\.0\.0\.1:(\d+)/.exec(log), 'relay startup'))[1];
  const room = mode === 'relay' ? 'th10mp-7131' : 'th10mp-7132';
  const players = ['test_host', 'test_guest'];
  const members = ['test_host_member', 'test_guest_member'];
  function connect(query) {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/?${new URLSearchParams({room, ...query})}`);
    t.after(() => ws.terminate());
    const messages = [];
    ws.on('message', (data, binary) => {if (!binary) messages.push(JSON.parse(String(data)));});
    return {ws, messages, send: value => ws.send(JSON.stringify(value)),
      wait: (check, context) => until(() => messages.find(check), context)};
  }
  const lobby = player => connect({lobby: players[player], member: members[player]});
  const host = lobby(0);
  let guest = lobby(1);
  await Promise.all([host, guest].map(client => client.wait(m => m.type === 'state', 'lobby joined')));
  for (const [player, client] of [host, guest].entries()) {
    client.send({type: 'take-seat', seat: player, loadout: player});
    await client.wait(m => m.room?.seats[player]?.clientId === players[player], 'seat taken');
  }
  for (const client of [host, guest]) client.send({type: 'set-ready', ready: true});
  await host.wait(m => m.room?.seats.slice(0, 2).every(seat => seat?.ready), 'both players ready');
  host.send({type: 'start'});
  const {serial, room: started} = await host.wait(m => m.type === 'start', 'run started');
  const transport = (player, signal) => connect({run: String(serial), players: '2',
    player: String(player), member: members[player], ...(signal ? {signal: '1'} : {})});
  const signals = players.map((_, player) => transport(player, true));
  const game = mode === 'rtc' ? signals : players.map((_, player) => transport(player, false));
  await Promise.all(signals.map(client => client.wait(m => m.type === 'peers', 'signaling joined')));
  for (const client of signals) client.send({type: mode === 'rtc' ? 'rtc-ready' : 'rtc-failed'});
  await Promise.all(game.map(client => client.wait(m => m.type === 'route' && m.mode === mode, 'run route selected')));
  await host.wait(m => m.room?.phase === 'running', 'running lobby state');
  if (mode === 'relay') for (const client of signals) client.ws.close(1000);

  async function loseLobby() {
    host.messages.length = 0;
    guest.ws.terminate();
    await host.wait(m => m.room?.seats[1]?.offline, 'player marked as reconnecting');
    await delay(grace + 100);
    host.messages.length = 0;
    host.send({type: 'start'});
    const {room: state} = await host.wait(m => m.type === 'state', 'fresh lobby snapshot');
    assert.equal(state.seats[1]?.clientId, players[1], 'lobby timeout must not clear a live player');
    assert.equal(state.settingsVersion, started.settingsVersion, 'lobby timeout must not invalidate the run seats');
  }
  await loseLobby();
  if (mode === 'relay') {
    const packet = Buffer.from([1, 2, 3, 4]);
    const delivered = once(game[0].ws, 'message', {signal: AbortSignal.timeout(5000)});
    game[1].ws.send(packet);
    assert.deepEqual((await delivered)[0], packet, 'game traffic survives the lobby timeout');
  }
  host.messages.length = 0;
  guest = lobby(1);
  const {room: resumed} = await guest.wait(m => m.type === 'state', 'lobby reconnected');
  assert.equal(resumed.seats[1].clientId, players[1]);
  assert.equal(resumed.seats[1].offline, false);
  await host.wait(m => m.room?.seats[1]?.offline === false, 'reconnection broadcast to the other player');

  await loseLobby();
  host.messages.length = 0;
  if (mode === 'rtc') game[1].send({type: 'peer-disconnected'});
  else game[1].ws.terminate();
  await host.wait(m => m.type === 'state' && m.room?.seats[1] === null, 'departed player seat cleared');
});

test('THkkd refresh retires its old player transport and retains immutable run loadouts', async t => {
  const port=(await until(()=>/listening ws:\/\/127\.0\.0\.1:(\d+)/.exec(log),'relay startup'))[1];
  const room='thkkdmp-7133',players=['thkkd_host','thkkd_guest'],members=['thkkd_host_member','thkkd_guest_member'];
  function connect(query){
    const ws=new WebSocket(`ws://127.0.0.1:${port}/?${new URLSearchParams({room,...query})}`),messages=[];
    t.after(()=>ws.terminate());ws.on('message',(data,binary)=>{if(!binary)messages.push(JSON.parse(String(data)));});
    return {ws,messages,send:value=>ws.send(JSON.stringify(value)),wait:(check,label)=>until(()=>messages.find(check),label)};
  }
  const lobby=players.map((lobby,i)=>connect({lobby,member:members[i]}));
  await Promise.all(lobby.map(c=>c.wait(m=>m.type==='state','lobby joined')));
  for(const [seat,c]of lobby.entries()){
    c.send({type:'take-seat',seat,loadout:[2,7][seat]});
    await c.wait(m=>m.room?.seats[seat]?.clientId===players[seat],'seated');
  }
  for(const c of lobby)c.send({type:'set-ready',ready:true});
  await lobby[0].wait(m=>m.room?.seats.slice(0,2).every(s=>s?.ready),'ready');lobby[0].send({type:'start'});
  const {serial,room:started}=await lobby[0].wait(m=>m.type==='start','started');assert.deepEqual(started.runLoadouts,[2,7]);
  const game=players.map((_,player)=>connect({run:String(serial),players:'2',player:String(player),member:members[player]}));
  const signals=players.map((_,player)=>connect({run:String(serial),players:'2',player:String(player),member:members[player],signal:'1'}));
  await Promise.all(signals.map(c=>c.wait(m=>m.type==='peers','signals joined')));
  for(const c of signals)c.send({type:'rtc-failed'});
  await Promise.all(game.map(c=>c.wait(m=>m.type==='route'&&m.mode==='relay','route selected')));
  await lobby[0].wait(m=>m.room?.phase==='running','running');
  for(const message of [{type:'spectate'},{type:'spectate',recover:true,serial:serial+1}]){
    lobby[1].messages.length=0;lobby[1].send(message);
    await lobby[1].wait(m=>m.type==='error'&&m.error==='对局中的玩家不能切换为观众','active player remains protected');
  }
  lobby[1].messages.length=0;lobby[1].send({type:'spectate',recover:true,serial});
  const admitted=await lobby[1].wait(m=>m.type==='spectator-waiting','recovered observer');
  assert.equal(admitted.room.seats[1],null);assert.deepEqual(admitted.room.runLoadouts,[2,7]);
  assert.ok(admitted.room.spectators.some(s=>s.clientId===players[1]));
  await until(()=>game[1].ws.readyState===WebSocket.CLOSED&&signals[1].ws.readyState===WebSocket.CLOSED,'old transports retired');
  lobby[0].messages.length=0;lobby[0].send({type:'run-returned',serial});
  const returned=await lobby[0].wait(m=>m.room?.phase==='lobby','remaining player returns');
  assert.equal(returned.room.runLoadouts,undefined);
});
