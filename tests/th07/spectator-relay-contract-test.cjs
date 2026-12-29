const test = require('node:test');
const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {setTimeout: wait} = require('node:timers/promises');
const {requireHostFile} = require('./integration-support.cjs');

// TH07's stage initializer and End delimit the live timeline. The former
// grace-period timeout applies only to rooms without a spectator timeline.
function stagePacket(kind, frame) {
  const bytes = Buffer.alloc(kind === 1 ? 44 : 32);
  bytes.set([69, 55, 83, 86, 2, kind, 2, 0]);
  bytes.writeBigUInt64LE(9n, 8);
  bytes.writeUInt32LE(7, 16);
  bytes.writeUInt32LE(frame, 20);
  bytes.writeUInt32LE(1, 24);
  bytes.writeUInt32LE(kind === 1 ? 1 : 2, 28);
  if (kind === 1) {
    bytes.writeUInt32LE(1, 32);
    bytes.writeUInt32LE(4, 36);
    bytes.set([4, 3, 2, 1], 40);
  }
  return bytes;
}

test('TH07 admits a late spectator from frame zero and keeps the live stream read-only', async t => {
  const relay = spawn(process.execPath, [requireHostFile('server/netplay-relay.mjs', 'netplay relay')], {
    env: {...process.env, EAGLER_NETPLAY_RELAY_HOST: '127.0.0.1', EAGLER_NETPLAY_RELAY_PORT: '0',
      EAGLER_NETPLAY_STUN_URLS: '', EAGLER_NETPLAY_PUBLIC_NICKNAMES: '0'},
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  const sockets = [];
  t.after(() => {
    for (const ws of sockets) ws.close();
    relay.kill();
  });
  for (const stream of [relay.stdout, relay.stderr]) stream.on('data', text => log += text);
  async function until(check, description) {
    const end = Date.now() + 5500;
    while (!check()) {
      if (relay.exitCode !== null || Date.now() >= end) assert.fail(description + '\n' + log);
      await wait(10);
    }
  }
  const address = /listening (ws:\/\/127\.0\.0\.1:\d+)/;
  await until(() => address.test(log), 'Relay startup');
  const base = address.exec(log)[1] + '/?room=th07mp-6713';
  async function connect(query, id) {
    const ws = new WebSocket(base + '&' + query + '&member=private_' + id);
    sockets.push(ws);
    const client = {ws, json: [], binary: []};
    ws.binaryType = 'arraybuffer';
    ws.onmessage = ({data}) => typeof data === 'string'
      ? client.json.push(JSON.parse(data)) : client.binary.push(Buffer.from(data));
    ws.onclose = event => client.closed = event.code;
    await until(() => ws.readyState === 1 || client.closed, query);
    return client;
  }
  const lobby = id => connect('lobby=' + id, id);
  const send = (client, message) => client.ws.send(JSON.stringify(message));
  const state = client => client.json.findLast(m => m.room?.seats)?.room;
  const host = await lobby('player_one'), guest = await lobby('player_two');
  const viewer = await lobby('early_viewer'), waiting = await lobby('unseated_viewer');
  send(host, {type: 'take-seat', seat: 0, loadout: 0});
  send(guest, {type: 'take-seat', seat: 1, loadout: 1});
  send(viewer, {type: 'spectate'});
  await until(() => state(host)?.spectatorCount === 1 && state(host).seats[1], 'explicit spectator');
  for (const player of [host, guest]) {
    send(player, {type: 'resource-progress', stage: 'runtime', status: 'ready', percent: 100});
    send(player, {type: 'set-ready', ready: true});
  }
  await until(() => state(host).seats.slice(0, 2).every(seat => seat?.ready && seat.resource?.status === 'ready'), 'ready');
  send(host, {type: 'start'});
  await until(() => viewer.json.some(m => m.type === 'start' && m.serial === 1), 'observer start');
  assert.equal(state(viewer).spectatorCount, 1);
  const play = 'run=1&players=2&';
  const watch = id => connect(play + 'spectator=' + id, id);
  async function refused(id) {
    const client = await watch(id);
    await until(() => client.closed, id + ' rejected');
    assert.equal(client.closed, 1008);
  }
  const publisher = await connect(play + 'player=0', 'player_one');
  const early = await watch('early_viewer');
  await refused('unseated_viewer');
  await refused('early_viewer');
  const upload = packet => publisher.ws.send(Buffer.concat([Buffer.from([0xe8]), packet]));
  const first = stagePacket(1, 0), input = Buffer.alloc(48);
  input.set([69, 55, 78, 80, 4, 3, 2, 0]);
  input.writeBigUInt64LE(9n, 8);
  input.writeUInt32LE(7, 20);
  upload(first);
  upload(input);
  await until(() => early.binary.some(packet => packet.equals(input)), 'publisher frame');
  early.ws.send(new Uint8Array([1]));
  await until(() => early.closed, 'observer write');
  assert.equal(early.closed, 1008);

  send(waiting, {type: 'spectate'});
  await until(() => waiting.json.some(m => m.type === 'spectator-start' && m.serial === 1), 'late admission');
  const late = await watch('unseated_viewer');
  await until(() => late.binary.length >= 2, 'frame-zero history');
  assert.deepEqual(late.binary.slice(0, 2), [first, input]);
  const end = stagePacket(3, 1);
  upload(end);
  await until(() => late.binary.some(packet => packet.equals(end)), 'timeline completion');
  const expired = await lobby('after_end');
  send(expired, {type: 'spectate'});
  await until(() => expired.json.some(m => m.type === 'spectator-waiting'), 'wait for next run');
  await refused('after_end');
});
