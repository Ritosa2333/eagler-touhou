import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {WebSocket} from 'ws';

const relayEntry = fileURLToPath(new URL('../src/netplay-relay.mjs', import.meta.url));
const external = process.env.EAGLER_TEST_RESTART_RELAY_URL;

test('restart votes use the current roster, preserve settings, and start one new run', async t => {
  const child = external ? null : spawn(process.execPath, [relayEntry], {
    stdio: ['ignore', 'pipe', 'inherit'],
    env: {...process.env, EAGLER_NETPLAY_RELAY_HOST: '127.0.0.1', EAGLER_NETPLAY_RELAY_PORT: '0',
      EAGLER_NETPLAY_GAMEPLAY_RELAY_FALLBACK: '1', EAGLER_NETPLAY_PUBLIC_NICKNAMES: '0',
      EAGLER_NETPLAY_STUN_URLS: '', EAGLER_NETPLAY_MAX_ROOMS_PER_IP: '8'},
  });
  const sockets = [];
  t.after(async () => {
    for (const socket of sockets) socket.terminate();
    if (child && child.exitCode === null) {
      const closed = once(child, 'exit');
      child.kill();
      await closed;
    }
  });
  const base = external || await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error('relay did not start')), 5000);
    child.stdout.on('data', data => {
      const match = /listening (ws:\/\/127\.0\.0\.1:\d+)/.exec(String(data));
      if (match) {
        clearTimeout(timer);
        resolve(match[1]);
      }
    });
    child.once('error', reject);
  });
  function connect(room, params) {
    const url = new URL(base);
    for (const [key, value] of Object.entries({room, ...params})) url.searchParams.set(key, value);
    const socket = new WebSocket(url);
    const messages = [];
    const waiters = new Set();
    sockets.push(socket);
    socket.on('message', (data, binary) => {
      messages.push(binary ? Buffer.from(data) : JSON.parse(String(data)));
      for (const waiter of waiters) waiter.check();
    });
    function wait(predicate) {
      const match = messages.find(predicate);
      if (match) return Promise.resolve(match);
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          waiters.delete(waiter);
          reject(Error('relay message not received: ' + predicate + ' at ' + room + '\n' + JSON.stringify(messages.slice(-3))));
        }, 25_000);
        const waiter = {check() {
          const match = messages.find(predicate);
          if (!match) return;
          clearTimeout(timer);
          waiters.delete(waiter);
          resolve(match);
        }};
        waiters.add(waiter);
      });
    }
    function send(message) { socket.send(JSON.stringify(message)); }
    async function barrier() {
      const pong = once(socket, 'pong');
      socket.ping();
      await pong;
    }
    return {socket, messages, wait, send, barrier};
  }
  async function lobby(room, count) {
    const players = [];
    for (let player = 0; player < count; ++player) {
      const lobby = room + '-player-' + player, member = room + '-' + player;
      const client = connect(room, {lobby, member});
      const initial = await client.wait(message => message.type === 'state');
      assert.equal(initial.roomDirectory.restartVote, !room.startsWith('th03mp-'));
      client.send({type: 'take-seat', seat: player, loadout: room.startsWith('th03mp-') ? 0 : player});
      await client.wait(message => message.room?.seats[player]?.clientId === lobby);
      if (player === 0) {
        client.send({type: 'settings', playerCount: count, difficulty: 2});
        await client.wait(message => message.room?.playerCount === count && message.room?.difficulty === 2);
      }
      players.push({...client, member, lobby});
    }
    const spectator = connect(room, {lobby: room + '-viewer', member: room + '-viewer-member'});
    await spectator.wait(message => message.type === 'state');
    spectator.send({type: 'spectate'});
    await spectator.wait(message => message.room?.spectatorCount === 1);
    for (const [player, client] of players.entries()) {
      client.send({type: 'set-ready', ready: true});
      await client.wait(message => message.room?.seats[player]?.ready);
    }
    players[0].send({type: 'start'});
    await Promise.all(players.map(client => client.wait(message => message.type === 'start' && message.serial === 1)));
    return {players, spectator};
  }
  async function run(room, serial, players, route) {
    const connections = players.map((client, player) => {
      const params = {run: serial, players: players.length, player, member: client.member};
      return {game: connect(room, params), signal: connect(room, {...params, signal: '1'})};
    });
    await Promise.all(connections.flatMap(({game, signal}) => [once(game.socket, 'open'), signal.wait(message => message.type === 'peers')]));
    for (const {signal} of connections) signal.send({type: route === 'rtc' ? 'rtc-ready' : 'rtc-failed'});
    await Promise.all(connections.map(({signal}) => signal.wait(message => message.type === 'route' && message.mode === route)));
    if (!room.startsWith('th03mp-')) await players[0].wait(message => message.room?.startSerial === serial && message.room?.restartAvailable);
    return connections;
  }
  const newRoom = (product) => product + '-' + Math.floor(100000 + Math.random() * 900000);
  const sendVote = (client, id, accept, serial = 1) => client.send({type: 'restart-vote', id, accept, serial});
  const pendingVote = message => message.room?.restartVote?.status === 'voting';
  const stateWithoutVote = message => message.type === 'state' && message.room?.phase === 'running' && !message.room.restartVote;

  const firstRoom = newRoom('th13mp');
  const {players, spectator} = await lobby(firstRoom, 3);
  const connections = await run(firstRoom, 1, players, 'relay');
  spectator.send({type: 'restart-request', serial: 1});
  players[0].send({type: 'restart-request', serial: 2});
  await Promise.all([spectator.barrier(), players[0].barrier()]);
  assert.equal(players[0].messages.some(pendingVote), false);
  connections[1].signal.send({type: 'restart-request'});
  const initial = (await spectator.wait(pendingVote)).room.restartVote;
  assert.deepEqual(initial.accepted, []);
  sendVote(spectator, initial.id, true);
  sendVote(players[0], initial.id, true);
  sendVote(players[0], initial.id, true);
  sendVote(players[1], initial.id, true, 2);
  sendVote(players[1], '00000000-0000-0000-0000-000000000000', true);
  await players[2].wait(message => message.room?.restartVote?.accepted.length === 1);
  await Promise.all([spectator.barrier(), players[0].barrier(), players[1].barrier()]);
  assert.deepEqual(players[2].messages.findLast(message => message.room?.restartVote)?.room.restartVote.accepted, [0]);
  sendVote(players[1], initial.id, false);
  await spectator.wait(message => message.room?.restartVote?.status === 'rejected');
  for (const client of [...players, spectator]) client.messages.length = 0;

  players[1].send({type: 'restart-request', serial: 1});
  const next = (await players[0].wait(pendingVote)).room.restartVote;
  assert.notEqual(next.id, initial.id);
  sendVote(players[1], initial.id, false);
  connections[1].signal.send({type: 'restart-request'});
  await connections[1].signal.barrier();
  // A replacement stays open beyond the previous result's display timeout.
  await delay(5100);
  assert.equal(players[0].messages.some(stateWithoutVote), false);
  for (const client of players) sendVote(client, next.id, true);
  const countdown = await spectator.wait(message => message.room?.restartVote?.status === 'countdown');
  assert.equal(countdown.room.startSerial, 1);
  assert.equal(countdown.room.restartVote.accepted.length, 3);
  await delay(250);
  assert.equal(players[0].messages.some(message => message.type === 'start'), false);
  const restarted = await Promise.all([...players, spectator].map(client => client.wait(message => message.type === 'start' && message.serial === 2)));
  assert.equal(restarted[0].room.restartFrom, 1);
  assert.equal(restarted[0].room.difficulty, 2);
  assert.deepEqual(restarted[0].room.seats.slice(0, 3).map(seat => seat.loadout), [0, 1, 2]);
  assert.equal(restarted[0].room.spectatorCount, 1);
  for (const {game, signal} of connections) {
    game.socket.close();
    signal.socket.close();
  }
  await run(firstRoom, 2, players, 'relay');
  const viewer = connect(firstRoom, {run: 2, players: 3,
    spectator: firstRoom + '-viewer', member: firstRoom + '-viewer-member'});
  await once(viewer.socket, 'open');
  await viewer.barrier();
  assert.equal(viewer.socket.readyState, WebSocket.OPEN);
  sendVote(players[0], next.id, true, 2);
  players[0].send({type: 'run-returned', serial: 1});
  await players[0].barrier();
  assert.equal(players[0].messages.filter(message => message.type === 'start').length, 1);

  const th03Room = newRoom('th03mp');
  const th03 = await lobby(th03Room, 2);
  const active = await run(th03Room, 1, th03.players, 'rtc');
  for (const client of [th03.players[0], active[0].signal, active[1].game]) {
    client.send({type: 'restart-request', serial: 1});
    await client.barrier();
  }
  for (const client of [...th03.players, th03.spectator]) {
    await client.barrier();
    assert.equal(client.messages.some(message => message.room?.restartAvailable || message.room?.restartVote), false);
  }

  const secondRoom = newRoom('th13mp');
  const duel = await lobby(secondRoom, 2);
  await run(secondRoom, 1, duel.players, 'rtc');
  duel.players[0].send({type: 'restart-request', serial: 1});
  const vote = (await duel.players[1].wait(pendingVote)).room.restartVote;
  for (const client of duel.players) sendVote(client, vote.id, true);
  await duel.spectator.wait(message => message.room?.restartVote?.status === 'countdown');
  const disconnected = duel.players[1];
  disconnected.socket.close(1001);
  await duel.players[0].wait(message => message.room?.restartVote?.status === 'cancelled');
  const rejoined = connect(secondRoom, {lobby: disconnected.lobby, member: disconnected.member});
  const snapshot = await rejoined.wait(message => message.type === 'state');
  assert.equal(snapshot.room.restartVote.status, 'cancelled');
  await delay(3100);
  assert.equal(duel.players[0].messages.some(message => message.serial === 2), false);
  await rejoined.wait(stateWithoutVote);
  duel.players[0].send({type: 'restart-request', serial: 1});
  await rejoined.wait(pendingVote);
  await rejoined.wait(message => message.room?.restartVote?.status === 'expired');
  assert.equal(rejoined.messages.some(message => message.serial === 2), false);
});
