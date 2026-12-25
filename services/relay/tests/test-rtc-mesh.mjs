import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createHmac} from 'node:crypto';
import {once} from 'node:events';
import {mkdtemp, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {setTimeout as delay} from 'node:timers/promises';
import {WebSocket} from 'ws';

const stun = 'stun:stun.example:3478';
const nodes = ['a', 'b', 'c', 'd'].map(name => ({
  urls: ['turn:' + name + '.example:3478?transport=udp', 'turn:' + name + '.example:443?transport=tcp'],
  sharedSecret: 'test-secret-' + name,
}));

async function startRelay(t, enabled) {
  const temp = await mkdtemp(join(tmpdir(), 'eagler-rtc-mesh-'));
  const config = join(temp, 'turn.json');
  const publish = nodes => writeFile(config, JSON.stringify({nodes}));
  await publish(nodes);
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(EAGLER_NETPLAY_|TH07_)/.test(key)));
  const relay = spawn(process.execPath, ['src/netplay-relay.mjs'], {
    windowsHide:true, stdio:['ignore', 'pipe', 'pipe'], env:{
      ...env, EAGLER_NETPLAY_RELAY_HOST:'127.0.0.1', EAGLER_NETPLAY_RELAY_PORT:'0',
      EAGLER_NETPLAY_STUN_URLS:stun, EAGLER_NETPLAY_TURN_CONFIG_FILE:config,
      EAGLER_NETPLAY_LOBBY_STATE_COALESCE_MS:'5', EAGLER_NETPLAY_PUBLIC_NICKNAMES:'0',
      ...(enabled && {EAGLER_NETPLAY_RTC_MESH:'1'}),
    },
  });
  let log = '';
  for (const stream of [relay.stdout, relay.stderr]) stream.on('data', data => {log += data;});
  const sockets = [];
  t.after(async () => {
    for (const socket of sockets) socket.terminate();
    if (relay.exitCode === null) {
      const exited = once(relay, 'exit');
      relay.kill();
      await exited;
    }
    await rm(temp, {recursive:true, force:true});
  });
  async function until(read) {
    const deadline = Date.now() + 5000;
    while (Date.now() < deadline) {
      const result = read();
      if (result) return result;
      await delay(5);
    }
    throw Error('Timed out waiting for Relay\n' + log);
  }
  const [, port] = await until(() => /listening ws:\/\/127\.0\.0\.1:(\d+)/.exec(log));
  function connect(params) {
    const socket = new WebSocket('ws://127.0.0.1:' + port + '/?' + new URLSearchParams(params));
    sockets.push(socket);
    const messages = [];
    socket.on('message', bytes => messages.push(JSON.parse(String(bytes))));
    return {socket, messages, send: m => socket.send(JSON.stringify(m)), wait: check => until(() => messages.find(check))};
  }
  async function start(room, players, {legacy, route} = {}) {
    const seats = Array.from({length:players}, (_, player) => player);
    const member = player => room + '_member_' + player;
    const lobby = [];
    for (const seat of seats) {
      const client = connect({room, players, lobby:room + '_client_' + seat, member:member(seat),
        intent:seat === 0 ? 'create' : 'join'});
      lobby.push(client);
      await client.wait(m => m.type === 'state');
      client.send({type:'take-seat', seat, loadout:seat});
      await client.wait(m => m.room?.seats[seat]);
    }
    if (route) lobby[1].send({type:'startup-route', route});
    for (const client of lobby) client.send({type:'set-ready', ready:true});
    await lobby[0].wait(m => m.room?.seats.slice(0, players).every(s => s?.ready));
    lobby[0].send({type:'start'});
    const {serial:run} = await lobby[0].wait(m => m.type === 'start');
    const signal = (player, extra) => connect({room, run, players, player, signal:1, member:member(player),
      ...(players === 2 && {rtcStartup:1, rtcTurnOnDemand:1, rtcRoute:'auto'}),
      ...(legacy !== player && {rtcMesh:1}), ...extra});
    const clients = seats.map(player => signal(player));
    const peers = await Promise.all(clients.map(client => client.wait(m => m.type === 'peers')));
    return {signal, clients, peers};
  }
  return {start, publish};
}

for (const players of [2, 3]) test(players + ' browser seats negotiate all TURN nodes and route only between peers', async t => {
  const {start, publish} = await startRelay(t, true);
  const {signal, clients, peers} = await start(players === 2 ? 'th09mp-7112' : 'th07mp-7113', players);
  for (const [seat, peer] of peers.entries()) {
    assert.equal(peer.rtcMesh, true);
    assert.equal(peer.peers.length, players - 1);
    assert.deepEqual(peer.iceServers, [{urls:[stun]}]);
    assert.equal(peer.adaptiveSwarm, undefined);
    assert.equal(peer.onDemandTurn, undefined);
    assert.deepEqual(peer.meshServers.map(s => s.urls), peers[0].meshServers.map(s => s.urls));
    assert.deepEqual(peer.meshServers.map(s => s.urls).sort(), nodes.map(s => s.urls).sort());
    for (const server of peer.meshServers) {
      const node = nodes.find(n => n.urls[0] === server.urls[0]);
      const {username} = server;
      assert.ok(username.endsWith('-p' + seat));
      const credential = createHmac('sha1', node.sharedSecret).update(username).digest('base64');
      assert.deepEqual(server, {urls:node.urls, username, credential});
    }
  }
  const from = players - 1, sender = clients[from], recipient = clients[0];
  for (const extra of [{member:'unknown_member'}, {rtcMesh:0}]) {
    const [code] = await once(signal(0, extra).socket, 'close', {signal:AbortSignal.timeout(3000)});
    assert.equal(code, 1008);
    assert.equal(recipient.socket.readyState, WebSocket.OPEN);
  }
  const description = {type:'offer', sdp:'v=0\r\n'};
  const candidate = {candidate:'candidate:1 1 UDP 1 192.0.2.2 3478 typ relay', sdpMid:'0', sdpMLineIndex:0};
  const send = (data, to = 0) => sender.send({type:'rtc-mesh', to, from:0, data});
  send({kind:'signal', serial:0, description});
  send({kind:'signal', serial:1, description, candidate});
  send({kind:'signal', serial:1, candidate:{candidate:'x'.repeat(2049)}});
  send({kind:'unknown', serial:1});
  send({kind:'ready', serial:-1});
  send({kind:'quality', serial:1, extra:'x'.repeat(1024)});
  send({kind:'ready', serial:1}, from);
  send({kind:'ready', serial:1}, '0');
  send({kind:'signal', serial:1, description, ignored:true});
  send({kind:'signal', serial:1, candidate});
  sender.send({type:'signal', to:0, description});
  await recipient.wait(m => m.type === 'signal' && m.from === from);
  assert.deepEqual(recipient.messages.filter(m => m.type === 'rtc-mesh'), [
    {type:'rtc-mesh', from, data:{kind:'signal', serial:1, description}},
    {type:'rtc-mesh', from, data:{kind:'signal', serial:1, candidate}},
  ]);
  for (const client of clients) client.send({type:'rtc-ready', rtcRouteSurvey:true});
  for (const client of clients) {
    await client.wait(m => m.type === 'route' && m.mode === 'rtc');
    assert.ok(!client.messages.some(m => m.type === 'rtc-startup'));
    if (client !== recipient) assert.ok(!client.messages.some(m => m.type === 'rtc-mesh'));
  }
  const quality = {kind:'quality', serial:0, sent:300, received:297};
  send(quality);
  assert.deepEqual(await recipient.wait(m => m.data?.kind === 'quality'), {type:'rtc-mesh', from, data:quality});
  await publish(nodes.slice(1));
  await delay(1100);
  const rejoined = signal(0);
  assert.deepEqual((await rejoined.wait(m => m.type === 'peers')).meshServers, peers[0].meshServers);
  const next = await start('th07mp-7211', players);
  for (const peer of next.peers) assert.deepEqual(peer.meshServers.map(s => s.urls).sort(), nodes.slice(1).map(s => s.urls).sort());
  next.clients[0].send({type:'rtc-failed'});
  await next.clients[1].wait(m => m.type === 'route' && m.mode === 'failed');
});

for (const players of [2, 3]) test(players + ' browser seats retain direct ICE with the whole TURN pool withdrawn', async t => {
  const {start, publish} = await startRelay(t, true);
  await publish([]);
  const direct = await start('th07mp-7311', players);
  for (const peer of direct.peers) {
    assert.equal(peer.meshServers, undefined);
    assert.deepEqual(peer.iceServers, [{urls:[stun]}]);
  }
});

for (const enabled of [false, true]) test(enabled ? 'mixed browsers and manual modes retain old signaling' : 'mesh requires server opt-in', async t => {
  const {start} = await startRelay(t, enabled);
  const {clients, peers} = await start('th09mp-7114', 2, enabled ? {legacy:1} : {});
  for (const peer of peers) {
    assert.equal(peer.rtcMesh, undefined);
    assert.equal(peer.onDemandTurn, true);
  }
  await clients[0].wait(m => m.type === 'rtc-startup');
  clients[0].send({type:'rtc-mesh', to:1, data:{kind:'ready', serial:0}});
  clients[0].send({type:'rtc-startup-quality', serial:0, quality:null});
  await clients[1].wait(m => m.type === 'rtc-standby');
  assert.ok(!clients[1].messages.some(m => m.type === 'rtc-mesh'));
  const manual = await start('th07mp-7115', 3, {route:'turn'});
  for (const peer of manual.peers) {
    assert.equal(peer.meshServers, undefined);
    assert.equal(peer.initialIceRelayOnly, true);
    assert.deepEqual(peer.iceServers.map(s => s.urls), nodes.map(s => s.urls));
  }
});
