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
    EAGLER_NETPLAY_SPECTATOR_CONNECT_GRACE_MS: '100', EAGLER_NETPLAY_RTC_TIMEOUT_MS: '4500',
    // Two simultaneous starts can overlap the previous test's reconnect grace.
    EAGLER_NETPLAY_MAX_ROOMS_PER_IP: '3', EAGLER_NETPLAY_LOBBY_RECONNECT_GRACE_MS: String(grace)},
});
let log = '';
for (const stream of [relay.stdout, relay.stderr]) stream.on('data', data => {log += data;});
after(async () => {
  if (relay.exitCode !== null) return;
  const exited = once(relay, 'exit');
  relay.kill();
  await exited;
});
async function until(read, context, timeout = 5000) {
  const deadline = Date.now() + timeout;
  do {
    const found = read();
    if (found) return found;
    await delay(10);
  } while (Date.now() < deadline);
  throw new Error(context + '\n' + log);
}

async function startLobby(t, room) {
  const port = (await until(() => /listening ws:\/\/127\.0\.0\.1:(\d+)/.exec(log), 'relay startup'))[1];
  const players = ['test_host', 'test_guest'].map(id => id + '_' + room.slice(-4));
  const members = players.map(id => id + '_member');
  function connect(query) {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/?${new URLSearchParams({room, ...query})}`);
    t.after(() => ws.terminate());
    const messages = [];
    ws.on('message', (data, binary) => {if (!binary) messages.push(JSON.parse(String(data)));});
    return {ws, messages, send: value => ws.send(JSON.stringify(value)),
      wait: (check, context, timeout) => until(() => messages.find(check), context, timeout)};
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
  return {host, guest, lobby, connect, players, members, serial, started, room};
}

async function admissionExpired(room, serial) {
  await until(() => log.includes(`SPECTATOR WINDOW CLOSE room=${room} run=${serial} `), 'spectator admission closed');
}

async function snapshot(host) {
  host.messages.length = 0;
  host.send({type: 'start'});
  return (await host.wait(m => m.type === 'state', 'current lobby state')).room;
}

for (const mode of ['relay', 'rtc']) test(`the ${mode} run retains players across startup and lobby reconnect grace`, async t => {
  const {host, lobby, connect, players, members, serial, started, room, guest: firstGuest} =
    await startLobby(t, mode === 'relay' ? 'th10mp-7131' : 'th10mp-7132');
  let guest = firstGuest;
  await admissionExpired(room, serial);
  const pending = await snapshot(host);
  assert.equal(pending.phase, 'starting', 'players loading the runtime still own this start');
  assert.equal(pending.settingsVersion, started.settingsVersion);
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

test('a pending start keeps a temporarily disconnected lobby seat', async t => {
  const {host, guest, lobby, serial, room} = await startLobby(t, 'th14mp-7140');
  guest.ws.terminate();
  await host.wait(m => m.room?.seats[1]?.offline, 'guest disconnected');
  await admissionExpired(room, serial);
  assert.equal((await snapshot(host)).phase, 'starting');
  const resumed = lobby(1);
  await resumed.wait(m => m.room?.seats[1]?.offline === false, 'guest resumed');
  await delay(grace + 100);
  const current = await snapshot(host);
  assert.equal(current.phase, 'starting');
  assert.equal(current.seats[1]?.offline, false);
});

for (const exit of ['leave', 'timeout', 'returned']) test(`a pending start is released after ${exit}`, async t => {
  const {host, guest, serial, started, room} = await startLobby(t,
    {leave: 'th14mp-7141', timeout: 'th14mp-7142', returned: 'th14mp-7143'}[exit]);
  await admissionExpired(room, serial);
  assert.equal((await snapshot(host)).phase, 'starting');
  if (exit === 'returned') {
    host.send({type: 'run-returned', serial});
    await delay(30);
    assert.equal((await snapshot(host)).phase, 'starting', 'other player still owns the pending start');
    guest.send({type: 'run-returned', serial});
  } else if (exit === 'leave') {
    guest.ws.close(1000, 'leave room');
  } else {
    guest.ws.terminate();
  }
  const state = (await host.wait(m => m.type === 'state' && m.room?.phase === 'lobby', 'start released')).room;
  assert.ok(state.settingsVersion > started.settingsVersion);
  assert.ok(state.seats.filter(Boolean).every(seat => !seat.ready));
  assert.equal(Boolean(state.seats[1]), exit === 'returned');
  const stale = guest.ws.readyState === WebSocket.OPEN ? guest : host;
  stale.send({type: 'run-returned', serial});
  await delay(30);
  const current = host.messages.findLast(m => m.type === 'state').room;
  assert.equal(current.phase, 'lobby');
  assert.equal(current.settingsVersion, state.settingsVersion);
});

test('a slow runtime can still join RTC while an actual signaling stall falls back', async t => {
  const slow = await startLobby(t, 'th08mp-7144');
  const stalled = await startLobby(t, 'th08mp-7145');
  function transport(run, player, signal) {
    return run.connect({run: String(run.serial), players: '2', player: String(player),
      member: run.members[player], ...(signal ? {signal: '1'} : {})});
  }
  const host = transport(slow, 0, true);
  await host.wait(m => m.type === 'peers', 'first player signaling');
  const fallback = [0, 1].map(player => transport(stalled, player, false));
  const signal = transport(stalled, 0, true);
  await signal.wait(m => m.type === 'peers', 'stalled pair signaling');
  // Both rooms cross the same signaling deadline. Only the second room
  // already has both runtimes connected through the gameplay relay.
  await Promise.all(fallback.map(client =>
    client.wait(m => m.type === 'route' && m.mode === 'relay', 'missing signal fallback', 25000)));
  assert.equal((await snapshot(slow.host)).phase, 'starting');
  const guest = transport(slow, 1, true);
  await guest.wait(m => m.type === 'peers', 'second player signaling');
  for (const client of [host, guest]) client.send({type: 'rtc-ready'});
  await Promise.all([host, guest].map(client =>
    client.wait(m => m.type === 'route' && m.mode === 'rtc', 'late player RTC route')));
});
