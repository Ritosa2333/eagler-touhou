import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {fileURLToPath} from 'node:url';
import {WebSocket} from 'ws';

const environment = {...process.env, EAGLER_NETPLAY_RELAY_HOST: '127.0.0.1',
  EAGLER_NETPLAY_RELAY_PORT: '0', EAGLER_NETPLAY_MAX_CONNECTIONS: '8', EAGLER_NETPLAY_MAX_ROOMS_PER_IP: '1'};
delete environment.EAGLER_RELEASE_CHANNEL;
const relay = spawn(process.execPath, [fileURLToPath(new URL('../src/netplay-relay.mjs', import.meta.url))], {
  env: environment, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
});
const sockets = [];
let log = '';
relay.stdout.on('data', bytes => {log += bytes;});
relay.stderr.on('data', bytes => {log += bytes;});

function nextMessage(socket, predicate, label) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {cleanup(); reject(new Error(`${label} timeout\n${log}`));}, 5000);
    const onMessage = bytes => {
      let value;
      try {value = JSON.parse(String(bytes));}
      catch (error) {cleanup(); reject(error); return;}
      if (!predicate(value)) return;
      cleanup(); resolve(value);
    };
    const onError = () => {cleanup(); reject(new Error(`${label}: Relay socket failed`));};
    const onClose = () => {cleanup(); reject(new Error(`${label}: Relay socket closed`));};
    const cleanup = () => {
      clearTimeout(timer);
      socket.off('message', onMessage); socket.off('error', onError); socket.off('close', onClose);
    };
    socket.on('message', onMessage); socket.once('error', onError); socket.once('close', onClose);
  });
}

async function connect(port, query) {
  const socket = new WebSocket(`ws://127.0.0.1:${port}/?${query}`);
  sockets.push(socket);
  const state = nextMessage(socket, message => message.type === 'state', 'initial room state');
  await new Promise((resolve, reject) => {
    socket.once('open', resolve); socket.once('error', reject);
  });
  return {socket, initial: await state};
}

function attempt(port, query) {
  const socket = new WebSocket(`ws://127.0.0.1:${port}/?${query}`);
  sockets.push(socket);
  return socket;
}

try {
  const port = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Relay startup timeout\n${log}`)), 10000);
    const onData = bytes => {
      const match = /listening ws:\/\/127\.0\.0\.1:(\d+)/.exec(log);
      if (match) {clearTimeout(timer); relay.stdout.off('data', onData); resolve(Number(match[1]));}
    };
    relay.stdout.on('data', onData);
    relay.once('exit', () => {clearTimeout(timer); reject(new Error(`Relay exited\n${log}`));});
  });
  const room = 'th08mp-19283746';
  const ordinaryClient = 'ordinary_client_01', oldChannelClient = 'old_beta_client_01';
  const ordinary = await connect(port, `room=${room}&lobby=${ordinaryClient}&member=ordinary_member_01&intent=create&players=2&difficulty=1&visibility=private`);
  const oldChannel = await connect(port, `room=${room}&lobby=${oldChannelClient}&member=old_beta_member_01&channel=beta&intent=join&players=2&difficulty=1`);
  assert.equal(ordinary.initial.room.phase, 'lobby');
  assert.equal(oldChannel.initial.room.phase, 'lobby');
  assert.equal(new URL(oldChannel.socket.url).searchParams.get('channel'), 'beta');

  const ordinaryHost = nextMessage(ordinary.socket, message => message.type === 'state' &&
    message.room.seats[0]?.clientId === ordinaryClient, 'ordinary client seat update');
  const oldChannelHost = nextMessage(oldChannel.socket, message => message.type === 'state' &&
    message.room.seats[0]?.clientId === ordinaryClient, 'old-channel view of ordinary client');
  ordinary.socket.send(JSON.stringify({type: 'take-seat', seat: 0, loadout: 0}));
  await Promise.all([ordinaryHost, oldChannelHost]);

  const ordinaryGuest = nextMessage(ordinary.socket, message => message.type === 'state' &&
    message.room.seats[1]?.clientId === oldChannelClient, 'ordinary view of old-channel client');
  const oldChannelGuest = nextMessage(oldChannel.socket, message => message.type === 'state' &&
    message.room.seats[1]?.clientId === oldChannelClient, 'old-channel client seat update');
  oldChannel.socket.send(JSON.stringify({type: 'take-seat', seat: 1, loadout: 0}));
  const [ordinaryState, oldChannelState] = await Promise.all([ordinaryGuest, oldChannelGuest]);
  for (const state of [ordinaryState, oldChannelState]) {
    assert.equal(state.room.seats[0]?.clientId, ordinaryClient);
    assert.equal(state.room.seats[1]?.clientId, oldChannelClient);
  }

  const otherRoom = 'th09mp-19283746';
  for (const [target, intent, expected] of [
    [otherRoom, 'create', /房间号已被使用/],
    [room, 'create', /房间号已被使用/],
    ['th08mp-81927364', 'join', /房间已关闭/],
    [room + '&roomInstance=old-room', 'join', /房间已关闭/],
  ]) {
    const rejected = attempt(port, `room=${target}&lobby=collision_client&member=collision_member&intent=${intent}`);
    const closed = once(rejected, 'close');
    const error = await nextMessage(rejected, message => message.type === 'error', `${intent} ${target}`);
    assert.match(error.error, expected);
    assert.equal(error.code, 'room-unavailable', 'the localized close owns the notice');
    assert.deepEqual((await closed).map(String), ['4007', 'room unavailable']);
  }

  const wrongGame = attempt(port, `room=${otherRoom}&lobby=lookup_client&member=lookup_member&intent=join`);
  const redirected = await nextMessage(wrongGame, message => message.type === 'room-product', 'resolve room across titles');
  assert.equal(redirected.product,'th08mp');
  assert.equal(redirected.code,'19283746');
  const instance = ordinary.initial.room.roomInstance;
  assert.ok(instance);
  assert.equal(redirected.roomInstance, instance);
  assert.equal(oldChannel.initial.room.roomInstance, instance);
  // No stale connection may reach a replacement match or create an old one.
  for (const target of [room, 'th08mp-81927364']) {
    const stale = attempt(port, `room=${target}&roomInstance=old-room&run=1&players=2&player=0`);
    assert.deepEqual((await once(stale,'close')).map(String), ['1008','room unavailable']);
  }

  const guestReady = nextMessage(oldChannel.socket, message => message.room?.seats[1]?.ready, 'guest still in original room');
  oldChannel.socket.send(JSON.stringify({type:'switch-product',product:'th09mp'}));
  oldChannel.socket.send(JSON.stringify({type:'set-ready',ready:true}));
  await guestReady;

  const directory = attempt(port, 'directory=1&member=old_beta_member_01');
  const first = await nextMessage(directory, m => m.type === 'directory', 'guest membership');
  const original = oldChannel.initial.roomDirectory.recoveryToken;
  assert.ok(original);
  assert.equal(first.mine.recoveryToken, original);
  assert.notEqual(original, ordinary.initial.roomDirectory.recoveryToken);
  const reserved = nextMessage(directory, m => m.mine?.product === 'th09mp', 'guest reservation after title change');
  const switched = [ordinary,oldChannel].map(({socket}) =>
    nextMessage(socket, message => message.type === 'room-product', 'move room member'));
  ordinary.socket.send(JSON.stringify({type:'switch-product',product:'th09mp'}));
  for (const message of await Promise.all(switched)) {
    assert.equal(message.product,'th09mp');
    assert.equal(message.code,'19283746');
    assert.equal(message.roomInstance, instance);
  }
  assert.notEqual((await reserved).mine.recoveryToken, original);
  const hostMoved = await connect(port, `room=${otherRoom}&lobby=${ordinaryClient}&member=ordinary_member_01&intent=join&roomInstance=${instance}`);
  const guestMoved = await connect(port, `room=${otherRoom}&lobby=${oldChannelClient}&member=old_beta_member_01&intent=join`);
  assert.deepEqual(guestMoved.initial.room.seats.slice(0,2).map(seat=>[seat.clientId,seat.ready,seat.loadout]),
    [[ordinaryClient,false,0],[oldChannelClient,false,0]]);
  assert.equal(hostMoved.initial.room.roomInstance, instance);
  assert.equal(hostMoved.initial.room.seats[0].offline,false);
  assert.equal(hostMoved.initial.room.visibility,'private');
  const oldLink = attempt(port, `room=${room}&lobby=old_link_client&member=old_link_member&intent=join`);
  assert.equal((await nextMessage(oldLink,message=>message.type==='room-product','old invite follows room')).product,'th09mp');
  const oldRun = attempt(port,`room=${room}&run=1&player=0&players=2`);
  assert.equal((await once(oldRun,'close'))[0],1008);
  const back = nextMessage(hostMoved.socket, message=>message.type==='room-product','switch back using the same room code');
  hostMoved.socket.send(JSON.stringify({type:'switch-product',product:'th08mp'}));
  const returned = await back;
  assert.equal(returned.product,'th08mp');
  assert.equal(returned.roomInstance, instance);

  // A reconnect can miss both changes of title. Restoring the original
  // difficulty must not make an old ready click valid again.
  const hostBack = await connect(port, `room=${room}&lobby=${ordinaryClient}&member=ordinary_member_01&intent=join&roomInstance=${instance}`);
  for (const difficulty of [2, 1]) {
    const applied = nextMessage(hostBack.socket, m => m.room?.difficulty === difficulty, 'restore difficulty');
    hostBack.socket.send(JSON.stringify({type:'settings', playerCount:2, difficulty}));
    await applied;
  }
  const guestBack = await connect(port, `room=${room}&lobby=${oldChannelClient}&member=old_beta_member_01&intent=join&roomInstance=${instance}`);
  const current = guestBack.initial.room;
  assert.equal(current.roomInstance, instance);
  assert.equal(current.seats[1]?.clientId, oldChannelClient);
  assert.equal(current.difficulty, oldChannelState.room.difficulty);
  const ready = async settingsVersion => {
    const reply = nextMessage(guestBack.socket, m => m.type === 'state', 'ready after switching back');
    guestBack.socket.send(JSON.stringify({type:'set-ready', ready:true, settingsVersion}));
    return (await reply).room.seats[1].ready;
  };
  assert.equal(await ready(oldChannelState.room.settingsVersion), false, 'discard ready from the first title');
  assert.ok(hostMoved.initial.room.settingsVersion > ordinaryState.room.settingsVersion);
  assert.ok(hostBack.initial.room.settingsVersion > hostMoved.initial.room.settingsVersion);
  assert.equal(await ready(current.settingsVersion), true);

  // After switching back, a delayed leave click still carries the previous
  // binding even though room, product and seat all match.
  const binding = guestBack.initial.roomDirectory.recoveryToken;
  assert.ok(binding);
  assert.notEqual(binding, hostBack.initial.roomDirectory.recoveryToken);
  assert.notEqual(binding, original);
  assert.ok(!JSON.stringify(current).includes(binding), 'shared snapshots omit personal membership');
  const preserved = nextMessage(directory, m => m.mine?.recoveryToken === binding, 'current membership');
  directory.send(JSON.stringify({type:'release-membership', recoveryToken:original}));
  await preserved;
  const offline = nextMessage(hostBack.socket, m => m.room?.seats[1]?.offline, 'seat kept on disconnect');
  guestBack.socket.terminate();
  const notice = await offline;
  assert.equal(notice.room.seats[1].clientId, oldChannelClient);
  assert.ok(!JSON.stringify(notice).includes(binding), 'room notices omit personal membership');
  const released = nextMessage(hostBack.socket, m => m.room?.seats[1] === null, 'explicit departure during grace');
  const clear = nextMessage(directory, m => m.type === 'directory' && m.mine === null, 'membership cleared');
  directory.send(JSON.stringify({type:'release-membership', recoveryToken:binding}));
  await Promise.all([released, clear]);
  console.log('Relay: shared room codes, host-only title change, preserved seats and old invites PASS');
} finally {
  for (const socket of sockets) if (socket.readyState < WebSocket.CLOSING) socket.terminate();
  if (relay.exitCode === null) {
    const ended = new Promise(resolve => relay.once('exit', resolve));
    relay.kill(); await ended;
  }
}
