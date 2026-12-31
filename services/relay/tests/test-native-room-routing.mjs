import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import net from 'node:net';
import {createSocket} from 'node:dgram';
import {setTimeout as delay} from 'node:timers/promises';
import {WebSocket, WebSocketServer} from 'ws';
import {createNat4CandidateExchange, readNat4PortSteps} from '../src/nat4-candidates.mjs';

import {createSwarmStandbyPlanner, rankSwarmCandidates, selectSwarmRoute} from '../src/swarm-route-quality.mjs';

{
  const updates = [];
  const planner = createSwarmStandbyPlanner({workers:[], ordinaryTurn:true, dispatch:update=>updates.push(update)});
  try {
    assert.ok(planner.consider('turn',{sent:12,received:0,p95:null}));
    const trial = updates.at(-1);
    assert.deepEqual([trial.phase,trial.route],['measure','turn']);
    planner.report(0,trial.serial,{sent:12,received:12,p95:54});
    planner.report(1,trial.serial,{sent:12,received:12,p95:58});
    assert.deepEqual([updates.at(-1).phase,updates.at(-1).route],['select','turn']);
  } finally {
    planner.close();
  }
}

{
  const workers = [0, 12, 9].map(id => ({id, ip:`192.0.2.${id + 1}`}));
  const pings = times => ({at:100, samples:new Map(workers.map(({id,ip}, i) => [id, {ip, rtt:times[i]}]))});
  const ranked = rankSwarmCandidates(workers, null, null, 101, [pings([10, 44, 31]), pings([95, 20, 42])]);
  assert.deepEqual(ranked.map(({worker, estimatedRtt}) => [worker, estimatedRtt]), [[12,64], [9,73], [0,105]]);
  const distant = rankSwarmCandidates(workers, null, null, 101, [pings([140, 130, 160]), pings([160, 165, 145])]);
  assert.deepEqual(selectSwarmRoute(distant, true), {mode:'turn'});
  assert.equal(selectSwarmRoute(distant, false), null);
  assert.deepEqual(rankSwarmCandidates(workers, null, null, 101, [pings([10, 44, 31])]).map(({worker}) => worker), [0,9,12]);
  assert.equal(rankSwarmCandidates(workers, null, null, 300_000, [pings([10, 44, 31])])[0].measuredEndpoints, 0);

  const probes = new Map(workers.map(({id})=>['swarm-'+id,{sent:16,received:16,p95:205,at:100}]));
  const unsuitable = rankSwarmCandidates(workers, probes, probes, 101);
  assert.deepEqual(selectSwarmRoute(unsuitable, true), {mode:'turn'});
  assert.equal(selectSwarmRoute(unsuitable, false), null);
  probes.delete('swarm-0');
  assert.equal(selectSwarmRoute(rankSwarmCandidates(workers, probes, probes, 101), true), null);
  probes.set('swarm-0',{sent:16,received:16,p95:60,at:100});
  assert.deepEqual(selectSwarmRoute(rankSwarmCandidates(workers, probes, probes, 101), true), {mode:'swarm',worker:0});

  const updates = [];
  const survey = createSwarmStandbyPlanner({workers:[12, 9, 0],ordinaryTurn:true,dispatch:update=>updates.push(update)});
  const current = {sent:16, received:16, p95:80};
  try {
    assert.equal(survey.consider('direct', current, true), false);
    assert.equal(survey.consider('swarm-0', current), false);
    assert.equal(survey.consider('swarm-0', current, true), true);
    assert.equal(updates[0].route, 'direct');
  } finally {
    survey.close();
  }
}

for (const healthy of [true, false]) {
  const dispatched = [];
  const survey = createSwarmStandbyPlanner({workers:[5, 12, 0, 2, 3],ordinaryTurn:true,dispatch:update=>dispatched.push(update)});
  const quality = p95=>({sent:16, received:16, p95});
  const measure = (name, left, right) => {
    const trial = dispatched.at(-1);
    assert.deepEqual([trial.phase,trial.route],['measure',name]);
    survey.report(0,trial.serial,left == null ? null : quality(left));
    survey.report(1,trial.serial,right == null ? null : quality(right));
  };
  try {
    assert.ok(survey.consider('swarm-5',quality(250)));
    measure('direct',null,null);
    measure('turn',73,healthy ? 113 : 190);
    if (!healthy) {
      measure('swarm-12',71,125);
      measure('swarm-0',94,102);
    }
    assert.deepEqual([dispatched.at(-1).phase,dispatched.at(-1).route],['select',healthy ? 'turn' : 'swarm-0']);
  } finally {
    survey.close();
  }
}

for (const healthy of [true, false]) {
  const updates = [];
  const planner = createSwarmStandbyPlanner({workers:[0,12], ordinaryTurn:true, dispatch:update=>updates.push(update)});
  try {
    assert.ok(planner.consider('swarm-0',{sent:12,received:12,p95:220}));
    const direct = updates.at(-1);
    assert.equal(direct.route,'direct');
    assert.ok(planner.consider('swarm-0',{sent:8,received:0,p95:null}));
    const standby = updates.at(-1);
    assert.equal(standby.retired,direct.serial);
    assert.equal(standby.route,'turn');
    assert.equal(planner.acceptsSignal(direct.serial),false);
    planner.report(0,standby.serial,{sent:12,received:12,p95:40});
    planner.report(1,standby.serial,{sent:12,received:12,p95:healthy ? 80 : 225});
    if (!healthy) {
      const swarm = updates.at(-1);
      assert.deepEqual([swarm.phase,swarm.route],['measure','swarm-12']);
      planner.report(0,swarm.serial,{sent:12,received:12,p95:90});
      planner.report(1,swarm.serial,{sent:12,received:12,p95:100});
    }
    assert.deepEqual([updates.at(-1).phase,updates.at(-1).route],['select',healthy ? 'turn' : 'swarm-12']);
    assert.equal(planner.consider('swarm-0',{sent:8,received:0,p95:null}),false);
  } finally {
    planner.close();
  }
}

{
  const updates = [];
  const planner = createSwarmStandbyPlanner({workers:[0,12], ordinaryTurn:true, dispatch:update=>updates.push(update)});
  const report = (route, p95) => {
    const trial = updates.at(-1);
    assert.equal(trial.route, route);
    for (const player of [0,1])
      planner.report(player,trial.serial,p95 == null ? null : {sent:12,received:12,p95});
  };
  try {
    assert.ok(planner.consider('swarm-0',{sent:12,received:12,p95:400}));
    report('direct',null);
    report('turn',280);
    report('swarm-12',190);
    assert.deepEqual([updates.at(-1).phase,updates.at(-1).route],['select','swarm-12']);
    assert.equal(planner.consider('swarm-0',{sent:8,received:0,p95:null}),false);
  } finally {
    planner.close();
  }
}

{
  const updates = [];
  const planner = createSwarmStandbyPlanner({workers:[0,12], ordinaryTurn:true, dispatch:update=>updates.push(update)});
  try {
    assert.ok(planner.consider('swarm-0',{sent:12,received:12,p95:40},true));
    const direct = updates.at(-1);
    planner.report(0,direct.serial,null);
    const standby = updates.at(-1);
    assert.equal(standby.route,'turn');
    assert.ok(planner.consider('swarm-0',{sent:8,received:0,p95:null}));
    assert.equal(updates.at(-1),standby);
    assert.ok(planner.acceptsSignal(standby.serial));
    planner.report(0,standby.serial,null);
    assert.deepEqual([updates.at(-1).phase,updates.at(-1).route],['measure','swarm-12']);
  } finally {
    planner.close();
  }
}

const port = await new Promise(resolve => {
  const listener = net.createServer().listen(0, '127.0.0.1', () => {
    const {port} = listener.address();
    listener.close(() => resolve(port));
  });
});
const addresses = ['192.0.2.1', '198.51.100.2'];
const coordinated = [];
const asymmetric = createNat4CandidateExchange(addresses,
  readNat4PortSteps(`${addresses[0]}=0,${addresses[1]}=1`),
  (seat, signal) => coordinated.push({seat,...signal}));
const observedCandidate = address => ({sdpMid:'0',candidate:`candidate:42 1 UDP 1 ${address} 34000 typ srflx`});
try {
  for (const [seat, address] of addresses.entries()) {
    asymmetric.send(seat, {description:{type:seat?'answer':'offer',sdp:'v=0\r\n'}});
    asymmetric.send(seat, {candidate:observedCandidate(address)});
  }
  const delivered = coordinated.filter(signal => signal.candidate);
  assert.equal(delivered.length, 5);
  assert.deepEqual(delivered[0].candidate, observedCandidate(addresses[0]));
  assert.deepEqual(delivered[1].candidate, observedCandidate(addresses[1]));
  assert.match(delivered[2].candidate.candidate, /^candidate:42next 1 UDP 1 198\.51\.100\.2 34001 typ srflx$/);
  assert.deepEqual(delivered.slice(2).map(signal => Number(signal.candidate.candidate.split(' ')[5])), [34001,34002,34003]);
} finally {
  asymmetric.close();
}
const observers = ['stun:a.example.test:3478', 'stun:b.example.test:3478', 'stun:c.example.test:3478'];
const partialSignals = [];
const partialExchange = createNat4CandidateExchange(addresses, new Map(),
  (seat, signal) => partialSignals.push({seat, ...signal}), observers);
partialExchange.send(0, {description:{type:'offer',sdp:'v=0\r\n'}});
partialExchange.send(1, {description:{type:'answer',sdp:'v=0\r\n'}});
partialExchange.send(0, {candidate:observedCandidate(addresses[0])});
const ordinaryRelay = {sdpMid:'0',candidate:'candidate:99 1 UDP 1 192.0.2.9 35000 typ relay'};
partialExchange.send(0, {candidate:ordinaryRelay});
assert.deepEqual(partialSignals.filter(signal => signal.candidate).map(signal => signal.candidate),
  [observedCandidate(addresses[0]), ordinaryRelay], 'direct and TURN candidates are forwarded while observations are pending');
for (const [index, observer] of observers.entries()) {
  const candidate = observedCandidate(addresses[1]);
  partialExchange.send(1, {observer, candidate:{...candidate,
    candidate:candidate.candidate.replace('34000', String(34000 + index))}});
}
const partialResult = delay(4600).then(() => {
  try {
    const firstCandidate = partialSignals.find(signal => signal.candidate?.candidate.includes('42next'));
    assert.equal(firstCandidate?.seat, 1);
    assert.match(firstCandidate?.candidate.candidate, / 34003 typ srflx$/);
  } finally {
    partialExchange.close();
  }
});
const inferred = [];
const automaticExchange = createNat4CandidateExchange(addresses, new Map(),
  (seat, signal) => inferred.push({seat, ...signal}), observers);
try {
  for (const seat of [0, 1])
    automaticExchange.send(seat, {description: {type: seat ? 'answer' : 'offer', sdp: 'v=0\r\n'}});
  for (const observer of observers)
    automaticExchange.send(0, {candidate: observedCandidate(addresses[0]), observer});
  // A different local ICE base reporting first must not consume an observer
  // slot in the base that has all three observations.
  automaticExchange.send(1, {candidate: {sdpMid:'0',
    candidate:`candidate:other 1 UDP 1 ${addresses[1]} 36000 typ srflx`}, observer: observers[0]});
  for (const [index, port] of [[1, 34002], [0, 34000], [1, 34002], [2, 34004]]) {
    const candidate = observedCandidate(addresses[1]);
    automaticExchange.send(1, {candidate: {...candidate, candidate: candidate.candidate.replace('34000', String(port))},
      observer: observers[index]});
  }
  assert.deepEqual(inferred.find(signal => signal.seat === 0 && signal.candidate)?.candidate, observedCandidate(addresses[0]));
  assert.match(inferred.find(signal => signal.seat === 1 && signal.candidate)?.candidate.candidate, / 34006 typ srflx$/);
} finally {
  automaticExchange.close();
}
const irregular = [];
const irregularExchange = createNat4CandidateExchange(addresses, new Map([[addresses[0], 0]]),
  (seat, signal) => irregular.push({seat, ...signal}), observers);
try {
  for (const seat of [0, 1])
    irregularExchange.send(seat, {description: {type: seat ? 'answer' : 'offer', sdp: 'v=0\r\n'}});
  irregularExchange.send(0, {candidate: observedCandidate(addresses[0])});
  for (const [index, port] of [[0, 34000], [1, 34002], [2, 34005]]) {
    const candidate = observedCandidate(addresses[1]);
    irregularExchange.send(1, {candidate: {...candidate, candidate: candidate.candidate.replace('34000', String(port))},
      observer: observers[index]});
  }
  assert.deepEqual(irregular.filter(signal => signal.candidate).map(signal => signal.candidate),
    [observedCandidate(addresses[0])], 'irregular observations produce no predicted candidate');
} finally {
  irregularExchange.close();
}
const stunUrl = 'stun:stun.example.test:3478';
const ordinaryTurnUrl = 'turn:ordinary.example.test:3478';
const swarmUrl = 'turn:swarm.example.test:3478?transport=udp';
const control = new WebSocketServer({host:'127.0.0.1', port:0});
let refuseSwarmGrant = false;
let swarmAllocations = 0;
let nativeAllocations = false;
await new Promise(resolve => control.once('listening', resolve));
control.on('connection', ws => ws.once('message', raw => {
  const {data} = JSON.parse(raw);
  if (data.n === 'new_naive_udp_relay') {
    ++swarmAllocations;
    if (!nativeAllocations) assert.equal(data.p.worker_id, 12);
    assert.equal(data.p.access_token, 'integration-swarm-access-token');
    ws.send(JSON.stringify({event:'result', data:{i:data.i, r:refuseSwarmGrant ? null : {relay_addr:`198.51.100.2:${nativeAllocations ? 35000 + swarmAllocations : 35000}`, relay_code:0}}}));
    return;
  }
  assert.equal(data.n, 'list_workers');
  ws.send(JSON.stringify({event:'result', data:{i:data.i, r:[
    {id:0, ip:addresses[0], active_at:Date.now()}, {id:12, ip:addresses[1], active_at:Date.now()},
  ]}}));
}));
const temporaryUdp = createSocket('udp4');
await new Promise(resolve => temporaryUdp.bind(0, '127.0.0.1', resolve));
const nativeUdpAddress = temporaryUdp.address();
await new Promise(resolve => temporaryUdp.close(resolve));
const relay = spawn(process.execPath, ['src/netplay-relay.mjs'], {
  windowsHide: true,
  env: {
    ...process.env,
    EAGLER_NETPLAY_RELAY_HOST: '127.0.0.1',
    EAGLER_NETPLAY_RELAY_PORT: String(port),
    EAGLER_NETPLAY_RTC_TIMEOUT_MS: '4500',
    EAGLER_NETPLAY_NATIVE_UDP_ADDRESS: `127.0.0.1:${nativeUdpAddress.port}`,
    EAGLER_NETPLAY_MAX_ROOMS_PER_IP: '4',
    EAGLER_NETPLAY_LOBBY_RECONNECT_GRACE_MS: '1000',
    EAGLER_NETPLAY_TH09_SPECTATOR_TIMELINE: '1',
    EAGLER_NETPLAY_TRUSTED_PROXIES: '127.0.0.1',
    EAGLER_NETPLAY_NAT4_PORT_STEPS: addresses.map(address => address + '=1').join(','),
    EAGLER_NETPLAY_NAT4_OBSERVERS: observers.join(','),
    EAGLER_NETPLAY_STUN_URLS: stunUrl,
    EAGLER_NETPLAY_TURN_URLS: ordinaryTurnUrl,
    EAGLER_NETPLAY_TURN_CONFIG_FILE: '',
    EAGLER_NETPLAY_TURN_SHARED_SECRET: 'integration-ordinary-credential-secret',
    EAGLER_NETPLAY_SWARM_TURN_URLS: swarmUrl,
    EAGLER_NETPLAY_SWARM_CONTROL_URL: `ws://127.0.0.1:${control.address().port}/core`,
    EAGLER_NETPLAY_SWARM_TURN_SHARED_SECRET: 'integration-swarm-credential-secret',
    SWARM_ACCESS_TOKEN: 'integration-swarm-access-token',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});
const sockets = [];
let log = '';
for (const stream of [relay.stdout, relay.stderr]) stream.on('data', chunk => { log += chunk; });

async function until(find) {
  const deadline = Date.now() + 5000;
  for (let result; Date.now() < deadline; await delay(10)) if ((result = find())) return result;
  throw new Error('room exchange timed out\n' + log);
}

async function connect(seat, query, address = addresses[seat]) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/?${query}`, {
    headers: {'x-real-ip': address},
  });
  sockets.push(ws);
  const received = [];
  ws.on('message', data => received.push(JSON.parse(data)));
  await once(ws, 'open', {signal:AbortSignal.timeout(5000)});
  return {
    ws,
    received,
    send: message => ws.send(JSON.stringify(message)),
    state: () => received.findLast(message => ['state', 'start'].includes(message.type))?.room,
  };
}

try {
  await until(() => log.includes('listening'));
  const query = 'room=th09mp-native-routing';
  const generation = 'b'.repeat(64);
  const host = await connect(0, query + '&lobby=client_host&member=private_host');
  const guest = await connect(1, query + '&lobby=client_guest&member=private_guest');
  host.send({type: 'take-seat', seat: 0, loadout: 0});
  guest.send({type: 'take-seat', seat: 1, loadout: 1});
  await until(() => host.state()?.seats[1]);
  assert.equal(host.state().swarmAvailable, true);
  guest.send({type: 'resource-progress', status: 'ready', stage: 'runtime', percent: 100, nativeRuntime: true});
  await until(() => host.state()?.seats[1]?.nativeRuntime);
  assert.equal(host.state().seats[1].ready, false);
  assert.equal(host.state().seats[1].preferSwarm, undefined);
  host.send({type: 'resource-progress', status: 'ready', stage: 'runtime', percent: 100, nativeRuntime: true});
  await until(() => guest.state()?.seats[0]?.preferSwarm);
  host.send({type: 'set-ready', ready: true, nativeRuntime: false, runtimeGeneration: generation});
  guest.send({type: 'set-ready', ready: true, nativeRuntime: true, runtimeGeneration: generation});
  await until(() => host.state()?.seats.slice(0, 2).every(seat => seat?.ready));
  await until(() => host.state()?.swarmWorkers?.length === 2);
  host.send({type: 'relay-preference', swarm: false});
  await until(() => guest.state()?.seats[0]?.preferSwarm === undefined);
  host.send({type: 'relay-preference', swarm: true, worker:12});
  await until(() => guest.state()?.seats[0]?.preferSwarm);
  assert.equal(guest.state().seats[0].ready, true);
  host.send({type: 'start'});
  await until(() => guest.state()?.swarmSelected);
  const signal = query + '&run=1&players=2&signal=1&runtimeGeneration=' + generation;
  const browser = await connect(0, signal + '&player=0&member=private_host');
  const native = await connect(1, signal + '&player=1&member=private_guest');
  for (const client of [browser, native]) {
    const peers = await until(() => client.received.find(message => message.type === 'peers'));
    assert.deepEqual(peers.iceServers.map(server => server.urls), [[stunUrl], [swarmUrl]]);
    assert.equal(peers.turnMode, 'swarm');
    assert.ok(peers.iceServers[1].credential);
    assert.match(peers.iceServers[1].username, /^\d+:swarm-12\//);
  }
  await until(() => browser.received.some(message => message.type === 'peer-join'));
  const offer = 'v=0\r\na=candidate:host 1 UDP 1 10.0.0.3 12345 typ host\r\na=end-of-candidates\r\n';
  browser.send({type: 'signal', to: 1, description: {type: 'offer', sdp: offer}});
  native.send({type: 'signal', to: 0, description: {type: 'answer', sdp: 'v=0\r\n'}});
  const candidate = address => ({sdpMid: '0', candidate: `candidate:42 1 UDP 1 ${address} 34000 typ srflx raddr 0.0.0.0 rport 0`});
  browser.send({type: 'signal', to: 1, candidate: candidate(addresses[0])});
  native.send({type: 'signal', to: 0, candidate: candidate('203.0.113.3')});
  native.send({type: 'signal', to: 0, candidate: candidate(addresses[1])});
  assert.equal((await until(() => native.received.find(message => message.description))).description.sdp,
    offer.replace('a=end-of-candidates\r\n',''));
  for (const [client, address] of [[browser, addresses[1]], [native, addresses[0]]]) {
    const predicted = await until(() => client.received.find(message => message.candidate?.candidate.includes('42next')));
    assert.match(predicted.candidate.candidate, new RegExp(`candidate:42next 1 UDP 1 ${address.replaceAll('.', '\\.')} 34001 typ srflx`));
    await until(() => client.received.some(message => message.candidate?.candidate === candidate(address).candidate));
  }
  const automatic = await connect(0, 'room=th09mp-native-automatic&run=0&players=2&signal=1&player=0');
  const peers = await until(() => automatic.received.find(message => message.type === 'peers'));
  assert.deepEqual(peers.iceServers.map(server => server.urls), [[stunUrl], [ordinaryTurnUrl]]);
  assert.equal(peers.turnMode, undefined);

  const mixed = 'room=th09mp-swarm-direct';
  const desktop = await connect(0, mixed + '&lobby=client_desktop&member=private_desktop');
  const web = await connect(1, mixed + '&lobby=client_web&member=private_web');
  desktop.send({type:'take-seat',seat:0,loadout:0});
  web.send({type:'take-seat',seat:1,loadout:1});
  await until(() => desktop.state()?.seats[1]);
  desktop.send({type:'relay-preference',swarm:true,worker:12});
  desktop.send({type:'relay-preference',swarm:true,worker:0,automatic:true});
  desktop.send({type:'take-seat',seat:0,loadout:1});
  await until(() => web.state()?.seats[0]?.loadout === 1);
  desktop.send({type:'set-ready',ready:true,nativeRuntime:true,swarmDirect:true,runtimeGeneration:generation});
  web.send({type:'set-ready',ready:true,runtimeGeneration:generation});
  await until(() => desktop.state()?.seats.slice(0, 2).every(seat => seat?.ready));
  desktop.send({type:'start'});
  await until(() => web.state()?.swarmSelected);
  await until(() => swarmAllocations === 1);
  const mixedSignal = mixed + '&run=1&players=2&signal=1&runtimeGeneration=' + generation;
  const webSignal = await connect(1, mixedSignal + '&player=1&member=private_web');
  const desktopSignal = await connect(0, mixedSignal + '&player=0&member=private_desktop&nativeUdp=1');
  const desktopPeers = await until(() => desktopSignal.received.find(message => message.type === 'peers'));
  const webPeers = await until(() => webSignal.received.find(message => message.type === 'peers'));
  assert.equal(swarmAllocations, 1, 'signaling reuses the port requested at room start');
  assert.deepEqual(desktopPeers.iceServers, [{urls:[stunUrl]}]);
  assert.deepEqual(webPeers.iceServers.map(server => server.urls), [[stunUrl], [swarmUrl]]);
  assert.equal(desktopPeers.turnMode, 'swarm');
  assert.equal(webPeers.turnMode, 'swarm');
  assert.equal(desktopPeers.nat4Observers, undefined, 'the configured mapping does not use STUN observers');
  assert.equal(desktopPeers.swarmGrant.address, '198.51.100.2:35000');
  assert.equal(desktopPeers.swarmGrant.code, 0);
  assert.ok(desktopPeers.swarmGrant.credential);
  assert.equal(webPeers.swarmGrant, undefined);
  desktopSignal.send({type:'signal',to:1,description:{type:'offer',sdp:'v=0\r\n'}});
  webSignal.send({type:'signal',to:0,description:{type:'answer',sdp:'v=0\r\n'}});
  desktopSignal.send({type:'signal',to:1,candidate:candidate(addresses[0])});
  webSignal.send({type:'signal',to:0,candidate:candidate(addresses[1])});
  await until(() => webSignal.received.some(message => message.candidate?.candidate.includes('42next')));
  desktopSignal.send({type:'rtc-ready',rtcReplace:true,rtcWait:true,swarmDirect:true});
  webSignal.send({type:'rtc-ready',rtcReplace:true});
  await until(() => webSignal.received.some(message => message.type === 'route' && message.mode === 'rtc'));
  assert.ok(desktopSignal.received.some(message => message.type === 'rtc-replace-capable'));
  webSignal.send({type:'rtc-replace-request',generation:0});
  for (const peer of [desktopSignal,webSignal]) {
    await until(() => peer.received.some(message => message.type === 'rtc-replacing' && message.generation === 1));
    await until(() => peer.received.some(message => message.type === 'rtc-replace' && message.generation === 1));
  }
  assert.equal(desktopSignal.received.find(message => message.type === 'rtc-replacing').rtcWait, undefined,
    'one capable seat must not change a legacy peer’s replacement deadline');
  const newGrant = desktopSignal.received.find(message => message.type === 'rtc-replace').swarmGrant;
  assert.ok(newGrant && newGrant.credential !== desktopPeers.swarmGrant.credential);
  assert.equal(webSignal.received.find(message => message.type === 'rtc-replace').swarmGrant, undefined);
  desktopSignal.send({type:'signal',to:1,generation:0,description:{type:'offer',sdp:'v=0\r\na=stale\r\n'}});
  desktopSignal.send({type:'signal',to:1,generation:1,description:{type:'offer',sdp:'v=0\r\n'}});
  webSignal.send({type:'signal',to:0,generation:1,description:{type:'answer',sdp:'v=0\r\n'}});
  desktopSignal.send({type:'signal',to:1,generation:1,candidate:candidate(addresses[0])});
  webSignal.send({type:'signal',to:0,generation:1,candidate:candidate(addresses[1])});
  await until(() => webSignal.received.some(message => message.generation === 1 && message.candidate?.candidate.includes('42next')));
  assert.ok(!webSignal.received.some(message => message.description?.sdp.includes('a=stale')));
  desktopSignal.send({type:'rtc-ready',generation:1});
  webSignal.send({type:'rtc-ready',generation:0});
  await delay(50);
  assert.ok(!desktopSignal.received.some(message => message.type === 'rtc-replaced'));
  webSignal.send({type:'rtc-ready',generation:1});
  await until(() => desktopSignal.received.some(message => message.type === 'rtc-replaced' && message.generation === 1));

  // A simultaneous network interruption can drop both signaling sockets
  // before either peer detects that its UDP path also stopped responding.
  desktopSignal.ws.terminate();
  webSignal.ws.terminate();
  await until(() => log.includes('SIGNAL LEAVE room=th09mp-swarm-direct run=1 player=0') &&
    log.includes('SIGNAL LEAVE room=th09mp-swarm-direct run=1 player=1'));
  const desktopReconnected = await connect(0, mixedSignal + '&player=0&member=private_desktop');
  const retained = await until(() => desktopReconnected.received.find(message => message.type === 'peers'));
  assert.equal(retained.route, 'rtc');
  assert.equal(retained.rtcReplace, true);
  desktopReconnected.send({type:'rtc-replace-request',generation:1});
  await delay(40);
  assert.ok(!desktopReconnected.received.some(message => message.type === 'rtc-replacing'));
  const webReconnected = await connect(1, mixedSignal + '&player=1&member=private_web');
  for (const peer of [desktopReconnected, webReconnected])
    await until(() => peer.received.some(message => message.type === 'rtc-replace' && message.generation === 2));
  assert.ok(desktopReconnected.received.find(message => message.type === 'rtc-replace').swarmGrant);
  desktopReconnected.send({type:'rtc-ready',generation:2});
  webReconnected.send({type:'rtc-ready',generation:2});
  await until(() => desktopReconnected.received.some(message => message.type === 'rtc-replaced' && message.generation === 2));
  desktopReconnected.ws.terminate();
  webReconnected.ws.terminate();
  await until(() => desktop.state()?.phase === 'lobby' && web.state()?.phase === 'lobby');
  assert.equal(web.state().seats[1].ready, false);

  refuseSwarmGrant = true;
  desktop.send({type:'set-ready',ready:true,nativeRuntime:true,swarmDirect:true,runtimeGeneration:generation});
  web.send({type:'set-ready',ready:true,runtimeGeneration:generation});
  await until(() => desktop.state()?.seats.slice(0, 2).every(seat => seat?.ready));
  desktop.send({type:'start'});
  await until(() => web.received.some(message => message.type === 'start' && message.serial === 2));
  const retrySignal = mixed + '&run=2&players=2&signal=1&runtimeGeneration=' + generation;
  const retryDesktop = await connect(0, retrySignal + '&player=0&member=private_desktop');
  const retryWeb = await connect(1, retrySignal + '&player=1&member=private_web');
  for (const peer of [retryDesktop, retryWeb]) {
    const retryPeers = await until(() => peer.received.find(message => message.type === 'peers'));
    assert.equal(retryPeers.swarmGrant, undefined);
    assert.equal(retryPeers.turnMode, 'swarm');
    assert.deepEqual(retryPeers.iceServers.map(server => server.urls), [[stunUrl], [swarmUrl]]);
    peer.send({type:'rtc-ready'});
  }
  await until(() => retryWeb.received.some(message => message.type === 'route' && message.mode === 'rtc'));
  const priorSwarmAllocations = swarmAllocations;

  retryDesktop.ws.terminate();
  retryWeb.ws.terminate();
  await until(() => desktop.state()?.phase === 'lobby');
  desktop.send({type:'relay-preference',swarm:true});
  desktop.send({type:'set-ready',ready:true,nativeRuntime:true,swarmDirect:true,runtimeGeneration:generation});
  web.send({type:'set-ready',ready:true,runtimeGeneration:generation});
  await until(() => desktop.state()?.seats.slice(0,2).every(seat => seat?.ready));
  for (const [lane, quality] of [
    ['swarm-0',{sent:12,received:0,p95:null}],
    ['swarm-12',{sent:12,received:12,p95:205}],
  ]) {
    const token = 'fallback-'+lane;
    desktop.send({type:'room-probe-report',to:'client_web',lane,token,quality});
    web.send({type:'room-probe-report',to:'client_desktop',lane,token,quality});
    for (const peer of [desktop,web])
      await until(() => peer.received.some(message => message.type === 'room-probe-report' && message.token === token));
  }
  desktop.send({type:'start'});
  const fallback = await until(() => web.received.find(message => message.type === 'start' && message.serial === 3));
  assert.equal(fallback.room.swarmSelected, undefined);
  const fallbackSignal = mixed + '&run=3&players=2&signal=1&runtimeGeneration=' + generation;
  const fallbackDesktop = await connect(0, fallbackSignal + '&player=0&member=private_desktop');
  const fallbackWeb = await connect(1, fallbackSignal + '&player=1&member=private_web');
  for (const peer of [fallbackDesktop,fallbackWeb]) {
    const firstPartyPeers = await until(() => peer.received.find(message => message.type === 'peers'));
    assert.equal(firstPartyPeers.turnMode, 'first-party');
    assert.equal(firstPartyPeers.swarmGrant, undefined);
    assert.deepEqual(firstPartyPeers.iceServers.map(server => server.urls), [[stunUrl], [ordinaryTurnUrl]]);
  }
  assert.equal(swarmAllocations, priorSwarmAllocations);
  fallbackDesktop.ws.terminate();
  fallbackWeb.ws.terminate();
  await until(() => desktop.state()?.phase === 'lobby');
  for (const [mode0,mode1,turnMode,turn,relayOnly] of [
    ['auto','turn','first-party',ordinaryTurnUrl,true],
    ['direct','turn','direct',undefined,false],
    ['auto','swarm','swarm',swarmUrl,true],
  ]) {
    const serial = desktop.state().startSerial + 1;
    desktop.send({type:'set-ready',ready:true,nativeRuntime:true,runtimeGeneration:generation});
    web.send({type:'set-ready',ready:true,runtimeGeneration:generation});
    await until(() => desktop.state()?.seats.slice(0,2).every(seat => seat?.ready));
    desktop.send({type:'start'});
    await until(() => web.received.some(message => message.type === 'start' && message.serial === serial));
    const join = mixed + '&run=' + serial + '&players=2&signal=1&rtcStartup=1&runtimeGeneration=' + generation;
    const chosen = await Promise.all([
      connect(0, join + '&player=0&member=private_desktop&rtcRoute=' + mode0),
      connect(1, join + '&player=1&member=private_web&rtcRoute=' + mode1),
    ]);
    for (const peer of chosen) {
      const peers = await until(() => peer.received.find(message => message.type === 'peers'));
      assert.equal(peers.turnMode, turnMode);
      assert.equal(peers.initialIceRelayOnly === true, relayOnly);
      assert.deepEqual(peers.iceServers.map(server => server.urls), turn ? [[turn]] : [[stunUrl]]);
      assert.ok(peers.fallbackIceServers.flatMap(server => server.urls).includes(ordinaryTurnUrl));
      assert.equal(peer.received.some(message => message.type === 'rtc-startup'), false);
      peer.send({type:'rtc-ready'});
    }
    await until(() => chosen[1].received.some(message => message.type === 'route' && message.mode === 'rtc'));
    for (const peer of chosen) peer.ws.terminate();
    await until(() => desktop.state()?.phase === 'lobby');
  }

  const shared = 'room=th07mp-route-choice';
  const sharedAddresses = ['192.0.2.17','198.51.100.18'];
  const sharedSeats = await Promise.all([0, 1].map(seat =>
    connect(seat, shared + '&lobby=route_seat_' + seat + '&member=route_member_' + seat, sharedAddresses[seat])));
  await until(() => sharedSeats[0].state()?.startupRoutes?.includes('turn'));
  assert.deepEqual(sharedSeats[0].state().startupRoutes, ['auto', 'direct', 'turn', 'swarm']);
  for (const [seat, connection] of sharedSeats.entries()) connection.send({type:'take-seat', seat, loadout:0});
  await until(() => sharedSeats[0].state()?.seats.slice(0, 2).every(Boolean));
  sharedSeats[1].send({type:'startup-route', route:'turn'});
  await until(() => sharedSeats[0].state()?.seats[1]?.startupRoute === 'turn');
  for (const connection of sharedSeats) connection.send({type:'set-ready', ready:true, runtimeGeneration:generation});
  await until(() => sharedSeats[0].state()?.seats.slice(0, 2).every(seat => seat?.ready));
  sharedSeats[0].send({type:'start'});
  await until(() => sharedSeats[1].received.some(message => message.type === 'start'));
  const sharedSignals = await Promise.all([0, 1].map(seat => connect(seat,
    shared + '&run=1&players=2&signal=1&player=' + seat + '&member=route_member_' + seat + '&runtimeGeneration=' + generation,
    sharedAddresses[seat])));
  for (const connection of sharedSignals) {
    const peers = await until(() => connection.received.find(message => message.type === 'peers'));
    assert.equal(peers.turnMode, 'first-party');
    assert.deepEqual(peers.iceServers.map(ice => ice.urls), [[ordinaryTurnUrl]]);
  }
  const hostCandidate = 'candidate:host 1 UDP 2122252543 192.0.2.1 34000 typ host';
  const turnCandidate = 'candidate:turn 1 UDP 1677734911 192.0.2.1 34001 typ relay raddr 0.0.0.0 rport 0';
  sharedSignals[0].send({type:'signal', to:1, description:{type:'offer', sdp:'v=0\r\na=' + hostCandidate + '\r\na=' + turnCandidate + '\r\n'}});
  for (const candidate of [hostCandidate, turnCandidate]) sharedSignals[0].send({type:'signal', to:1, candidate:{candidate, sdpMid:'0'}});
  await until(() => sharedSignals[1].received.some(message => message.candidate?.candidate === turnCandidate));
  assert.equal(sharedSignals[1].received.find(message => message.description)?.description.sdp, 'v=0\r\na=' + turnCandidate + '\r\n');
  assert.ok(!sharedSignals[1].received.some(message => message.candidate?.candidate === hostCandidate));
  for (const {ws} of [...sharedSignals, ...sharedSeats]) ws.terminate();

  for (const keepPrimary of [false, true]) {
    const automaticRoom = 'room=th09mp-turn-retry' + (keepPrimary ? '-keep' : '');
    const retryAddresses = ['192.0.2.19', '198.51.100.20'];
    const autoSeats = await Promise.all([0, 1].map(seat =>
      connect(seat, automaticRoom + '&lobby=auto_seat_' + seat + '&member=auto_member_' + seat, retryAddresses[seat])));
    for (const [seat, peer] of autoSeats.entries()) peer.send({type:'take-seat', seat, loadout:seat});
    await until(() => autoSeats[0].state()?.seats.slice(0, 2).every(Boolean));
    autoSeats[0].send({type:'relay-preference', swarm:false});
    autoSeats[0].send({type:'set-ready', ready:true, nativeRuntime:true, runtimeGeneration:generation});
    autoSeats[1].send({type:'set-ready', ready:true, runtimeGeneration:generation});
    await until(() => autoSeats[0].state()?.seats.slice(0, 2).every(seat => seat?.ready));
    autoSeats[0].send({type:'start'});
    const automaticStart = await until(() => autoSeats[1].received.find(message => message.type === 'start'));
    assert.equal(automaticStart.room.swarmSelected, undefined);
    const autoRun = seat => automaticRoom + '&run=1&players=2&player=' + seat +
      '&member=auto_member_' + seat + '&runtimeGeneration=' + generation;
    const signalAuto = seat => connect(seat, autoRun(seat) + '&signal=1&rtcStartup=1&rtcRoute=auto' + (keepPrimary || seat === 0 ? '&rtcKeepPrimary=1' : ''), retryAddresses[seat]);
    const autoGames = await Promise.all([0, 1].map(seat => connect(seat, autoRun(seat), retryAddresses[seat])));
    const earlySignal = await signalAuto(0);
    // A late signaling socket must get a fresh ICE budget even when both gameplay sockets opened earlier.
    if (!keepPrimary) await delay(4700);
    assert.equal(earlySignal.ws.readyState, WebSocket.OPEN);
    const autoSignals = [earlySignal, await signalAuto(1)];
    for (const peer of autoSignals) await until(() => peer.received.some(message => message.type === 'rtc-startup'));
    // Primary signaling reached both players, but the original game channels never opened.
    for (const peer of autoSignals) {
      const backup = await until(() => peer.received.find(message => message.type === 'rtc-standby'));
      assert.equal(backup.route, 'turn');
      assert.deepEqual(backup.iceServers.map(server => server.urls), [[ordinaryTurnUrl]]);
      peer.send({type:'rtc-startup-quality', serial:1, quality:{sent:6, received:6, p95:52}});
    }
    for (const peer of autoSignals) {
      const selected = await until(() => peer.received.find(message => message.type === 'rtc-startup-select'));
      assert.equal(selected.serial, 1);
      assert.equal(selected.keepPrimary === true, keepPrimary);
      peer.send({type:'rtc-startup-selected', serial:1});
    }
    await until(() => autoSignals.every(peer => peer.received.some(message => message.type === 'route' && message.mode === 'rtc')));
    const trickle = 'candidate:kept 1 UDP 1 192.0.2.19 34003 typ srflx';
    autoSignals[0].send({type:'signal', to:1, candidate:{candidate:trickle, sdpMid:'0'}});
    if (!keepPrimary) {
      await delay(150);
      assert.ok(!autoSignals[1].received.some(message => message.candidate?.candidate === trickle));
    } else {
      await until(() => autoSignals[1].received.some(message => message.candidate?.candidate === trickle));
      for (const [seat, peer] of autoSignals.entries()) {
        peer.send({type:'signal', to:1-seat, description:{type:seat ? 'answer' : 'offer', sdp:'v=0\r\n'}});
        for (const [index, observer] of observers.entries()) {
          const candidate = 'candidate:kept 1 UDP 1 ' + retryAddresses[seat] + ' ' + (34000 + index) + ' typ srflx';
          peer.send({type:'signal', to:1-seat, observer, candidate:{candidate, sdpMid:'0'}});
        }
      }
      for (const peer of autoSignals) {
        const prediction = await until(() => peer.received.find(message => message.candidate?.candidate.startsWith('candidate:keptnext ')));
        assert.match(prediction.candidate.candidate, / 34003 typ srflx$/);
      }
    }
    for (const {ws} of [...autoSignals, ...autoGames, ...autoSeats]) ws.terminate();
  }

  for (const [index, {modernPair, nativeSeats}] of [
    {modernPair:true,nativeSeats:0},
    {modernPair:false,nativeSeats:0},
    {modernPair:true,nativeSeats:1},
    {modernPair:true,nativeSeats:2},
  ].entries()) {
    const query = 'room=th09mp-on-demand-turn-' + index;
    const webAddresses = ['192.0.2.' + (31 + index),'198.51.100.' + (31 + index)];
    const web = await Promise.all([0,1].map(seat =>
      connect(seat, query + '&lobby=web_client_' + seat + '&member=web_member_' + seat, webAddresses[seat])));
    for (const [seat,peer] of web.entries()) peer.send({type:'take-seat',seat,loadout:seat});
    await until(() => web[0].state()?.seats.slice(0,2).every(Boolean));
    for (const [seat,peer] of web.entries())
      peer.send({type:'set-ready',ready:true,nativeRuntime:seat < nativeSeats,runtimeGeneration:generation});
    await until(() => web[0].state()?.seats.slice(0,2).every(seat => seat?.ready));
    web[0].send({type:'start'});
    await until(() => web[1].received.some(message => message.type === 'start'));
    const signal = await Promise.all([0,1].map(seat => connect(seat,
      query + '&run=1&players=2&signal=1&rtcStartup=1&player=' + seat + '&member=web_member_' + seat +
      '&runtimeGeneration=' + generation + (modernPair || seat === 0 ? '&rtcTurnOnDemand=1' : ''), webAddresses[seat])));
    if (nativeSeats === 2) {
      for (const peer of signal) {
        const route = await until(() => peer.received.find(message => message.type === 'route'));
        assert.equal(route.mode, 'failed');
        assert.match(route.reason, /must support the native UDP transport/);
        assert.ok(!peer.received.some(message => ['peers','signal','rtc-startup'].includes(message.type)));
      }
      for (const {ws} of [...signal,...web]) ws.terminate();
      continue;
    }
    for (const peer of signal) {
      const peers = await until(() => peer.received.find(message => message.type === 'peers'));
      assert.equal(peers.onDemandTurn === true,modernPair);
      assert.deepEqual(peers.iceServers.map(server => server.urls),
        modernPair ? [nativeSeats ? observers : [stunUrl]] : [[stunUrl],[ordinaryTurnUrl]]);
      if (modernPair) {
        assert.equal(peers.turnMode,'direct');
        assert.equal(peers.swarmGrant,undefined);
      }
    }
    if (modernPair) {
      for (const peer of signal)
        await until(() => peer.received.some(message => message.type === 'rtc-startup'));
      signal[0].send({type:'rtc-startup-quality',serial:0,quality:null});
      for (const peer of signal) {
        const standby = await until(() => peer.received.find(message => message.type === 'rtc-standby'));
        assert.equal(standby.route,'turn');
        assert.deepEqual(standby.iceServers.map(server => server.urls),[[ordinaryTurnUrl]]);
        peer.send({type:'rtc-startup-quality',serial:1,quality:{sent:6,received:6,p95:45}});
      }
      for (const peer of signal) {
        await until(() => peer.received.some(message => message.type === 'rtc-startup-select' && message.serial === 1));
        peer.send({type:'rtc-startup-selected',serial:1,rtcRouteSurvey:true,rtcReplace:true,rtcWait:true});
      }
      await until(() => signal.every(peer => peer.received.some(message => message.type === 'route' && message.mode === 'rtc')));
      signal[0].send({type:'rtc-route-unavailable',route:'turn'});
      for (const peer of signal) {
        const standby = await until(() => peer.received.find(message => message.type === 'rtc-standby' && message.serial > 1));
        assert.equal(standby.route,'turn');
        assert.deepEqual(standby.iceServers.map(server => server.urls),[[ordinaryTurnUrl]]);
      }
      if (nativeSeats === 1) {
        // Only established, consenting peers retry transport loss. Old signals,
        // delayed failures and stale ready messages cannot finish the new pair.
        signal[0].send({type:'rtc-replace-request',generation:0});
        for (const current of [1,2]) {
          for (const peer of signal) {
            const replacing = await until(() => peer.received.find(m => m.type === 'rtc-replacing' && m.generation === current));
            assert.equal(replacing.rtcWait, true);
            const replace = await until(() => peer.received.find(m => m.type === 'rtc-replace' && m.generation === current));
            assert.equal(replace.rtcWait, true);
            assert.ok(replace.iceServers.some(server => server.urls.includes(ordinaryTurnUrl)));
          }
          if (current === 1) {
            for (const peer of signal) peer.send({type:'rtc-replace-failed',generation:1});
            for (const peer of signal) peer.send({type:'rtc-ready',generation:1});
          }
        }
        signal[0].send({type:'rtc-ready',generation:2});
        signal[1].send({type:'rtc-ready',generation:1});
        signal[1].send({type:'rtc-replace-failed',generation:1});
        await delay(50);
        assert.ok(signal.every(peer => !peer.received.some(m => ['rtc-replaced','rtc-replace-failed'].includes(m.type))));
        signal[1].send({type:'rtc-ready',generation:2});
        await until(() => signal.every(peer => peer.received.some(m => m.type === 'rtc-replaced' && m.generation === 2)));
        assert.ok(web.every(peer => peer.state()?.phase === 'running' && peer.state().startSerial === 1));
        signal[1].send({type:'rtc-replace-request',generation:2});
        await until(() => signal[0].received.some(m => m.type === 'rtc-replace' && m.generation === 3));
        signal[1].ws.close(1000);
        await until(() => signal[0].received.some(m => m.type === 'rtc-replace-failed' && m.generation === 3));
        await until(() => web.every(peer => peer.state()?.phase === 'lobby'));
      }
    }
    for (const {ws} of [...signal,...web]) ws.terminate();
  }

  // Three-player recovery requires a full native mesh and unanimous opt-in.
  // Even a capable pair must not announce replacement to its legacy third seat.
  const meshCases = ['interactive','mixed','legacy','no-wait','old-retry','closed','released','abandon','retire'];
  for (const [index, mode] of meshCases.entries()) {
    const replacement = !['mixed','legacy','no-wait'].includes(mode);
    const room = 'room=th08mp-853' + index + '&players=3';
    const seats = [0,1,2];
    const network = seats.map(seat => '203.0.113.' + (60 + 3 * index + seat));
    const open = (seat,params,address = network[seat]) =>
      connect(seat,room + '&member=mesh_member_' + index + '_' + seat + params,address);
    const lobby = [];
    for (const seat of seats) {
      const intent = seat === 0 ? 'create' : 'join';
      lobby.push(await open(seat,'&lobby=mesh_client_' + index + '_' + seat + '&intent=' + intent));
      await until(() => lobby[seat].state());
    }
    lobby.forEach((peer,seat) => peer.send({type:'take-seat',seat,loadout:seat}));
    await until(() => lobby[0].state()?.seats.filter(Boolean).length === 3);
    lobby.forEach((peer,seat) => peer.send({type:'set-ready',ready:true,runtimeGeneration:generation,
      nativeRuntime:mode !== 'mixed' || seat !== 2}));
    await until(() => lobby[0].state()?.seats.every(seat => seat?.ready));
    lobby[0].send({type:'start'});
    await until(() => lobby.every(peer => peer.received.some(m => m.type === 'start')));
    const connectSignal = seat =>
      open(seat,'&run=1&signal=1&rtcWaitReconnect=1&player=' + seat + '&runtimeGeneration=' + generation,
        mode === 'interactive' ? addresses[seat] : network[seat]);
    const signal = await Promise.all(seats.map(connectSignal));
    for (const [seat,peer] of signal.entries()) {
      const peers = await until(() => peer.received.find(m => m.type === 'peers'));
      assert.equal(peers.nat4Observers,undefined);
      peer.send({type:'rtc-ready',rtcReplace:seat !== 2 || mode !== 'legacy',
        rtcWait:seat !== 2 || mode !== 'no-wait', rtcWaitReconnect:seat !== 2 || mode !== 'old-retry'});
    }
    const received = (type,gen) => signal.every(peer => peer.received.some(m =>
      m.type === type && (gen === undefined || m.generation === gen)));
    await until(() => received('route'));
    for (const peer of signal) {
      assert.equal(peer.received.find(m => m.type === 'route').mode,'rtc');
      assert.equal(peer.received.some(m => m.type === 'rtc-replace-capable'), replacement);
    }
    signal[1].send({type:'rtc-replace-request',generation:0});
    if (replacement && mode !== 'interactive') {
      await until(() => received('rtc-replace',1));
      const offer = signal[0].received.find(m => m.type === 'rtc-replacing');
      assert.equal(offer.rtcWaitReconnect, mode === 'old-retry' ? undefined : true);
      const closed = once(signal[2].ws, 'close');
      if (mode === 'closed') signal[2].ws.close(1000);
      else signal[2].ws.terminate();
      await closed;
      if (mode === 'retire') {
        for (const {ws} of [...signal,...lobby]) ws.terminate();
        await delay(1250);
        const stale = await connectSignal(2);
        await until(() => stale.received.some(m => m.type === 'route-error'));
        assert.equal(stale.received.length,1);
        const fresh = await open(0,'&lobby=mesh_client_' + index + '_0&intent=create');
        await until(() => fresh.state());
        assert.notEqual(fresh.state().roomInstance, lobby[0].state().roomInstance);
        assert.equal(fresh.state().startSerial,0);
        fresh.ws.terminate();
      } else if (mode === 'abandon') {
        lobby[1].send({type:'run-abandon',roomInstance:lobby[1].state().roomInstance,serial:1,id:'confirm'});
        await until(() => lobby[1].received.some(m => m.type === 'run-abandon-result' && m.ok));
        const late = await connectSignal(2);
        await until(() => late.received.some(m => m.type === 'peer-disconnected' && m.from === 1));
        assert.ok(!late.received.some(m => m.type === 'rtc-replacing'));
      } else {
        if (mode === 'released') lobby[2].ws.close(1000, 'leave room');
        await until(() => signal[0].received.some(m => m.type === 'rtc-replace-failed'));
        if (mode === 'released') {
          const expired = await connectSignal(2);
          await until(() => expired.received.some(m => m.type === 'route-error'));
          assert.equal(expired.received.length,1);
        }
      }
      for (const {ws} of [...signal,...lobby]) ws.terminate();
      continue;
    }
    if (mode === 'interactive') {
      await until(() => received('rtc-replace',1));
      for (const peer of signal) {
        const setup = peer.received.find(m => m.type === 'rtc-replace');
        assert.equal(setup.rtcWait,true);
        assert.equal(setup.nat4Observers,undefined);
      }
      signal[2].send({type:'rtc-replace-failed',generation:1});
      await until(() => received('rtc-replace',2));
      signal[0].send({type:'rtc-ready',generation:2});
      signal[1].send({type:'rtc-ready',generation:2});
      signal[2].send({type:'rtc-ready',generation:1});
      signal[2].send({type:'rtc-replace-failed',generation:1});
      // The pair-only NAT4 exchange must never redirect P2's candidate to P1.
      for (const generation of [1,2])
        signal[1].send({type:'signal',to:2,generation,candidate:candidate(addresses[1])});
      await until(() => signal[2].received.some(m => m.type === 'signal' && m.from === 1 && m.generation === 2));
      assert.ok(!signal[0].received.some(m => m.type === 'signal'));
      assert.ok(!signal[2].received.some(m => m.type === 'signal' && m.generation === 1));
      assert.ok(signal.every(peer => !peer.received.some(m => m.type === 'rtc-replaced')));
      signal[2].send({type:'rtc-ready',generation:2});
      await until(() => received('rtc-replaced',2));
      assert.ok(lobby.every(peer => peer.state().phase === 'running' && peer.state().startSerial === 1));
      // A transient signaling loss must not end an opted-in mesh halfway
      // through replacement. Retire the partial barrier with its old socket.
      signal[0].send({type:'rtc-replace-request',generation:2});
      await until(() => received('rtc-replace',3));
      signal[2].send({type:'rtc-ready',generation:3});
      const closed = once(signal[2].ws, 'close');
      signal[2].ws.terminate();
      await closed;
      await delay(100);
      assert.equal(signal[0].received.some(m => m.type === 'rtc-replace-failed'), false,
        'a dropped signaling socket is not a deliberate exit');
      signal[2] = await connectSignal(2);
      await until(() => received('rtc-replace',4));
      signal[0].send({type:'rtc-ready',generation:4});
      signal[1].send({type:'rtc-ready',generation:4});
      signal[2].send({type:'rtc-ready',generation:3});
      await delay(50);
      assert.ok(signal.every(peer => !peer.received.some(m => m.type === 'rtc-replaced' && m.generation > 2)));
      signal[2].send({type:'rtc-ready',generation:4});
      await until(() => received('rtc-replaced',4));
      // Even a simultaneous outage longer than the 1 s lobby grace period
      // belongs to the same game while the three lobby seats are still live.
      signal[0].send({type:'rtc-replace-request',generation:4});
      await until(() => received('rtc-replace',5));
      for (const peer of signal) peer.ws.terminate();
      await delay(1250);
      for (const seat of seats) signal[seat] = await connectSignal(seat);
      await until(() => received('rtc-replace',6));
      for (const peer of signal) {
        assert.deepEqual(peer.received.filter(m => m.type === 'rtc-replacing').map(m => m.generation), [5,6]);
        assert.equal(peer.received.some(m => m.type === 'peers'), false);
        peer.send({type:'rtc-ready',generation:6});
      }
      await until(() => received('rtc-replaced',6));
      // A replacement socket can reach the server before the old one
      // reports its network loss. It cannot inherit the old ready vote.
      signal[0].send({type:'rtc-replace-request',generation:6});
      await until(() => received('rtc-replace',7));
      signal[2].send({type:'rtc-ready',generation:7});
      signal[2] = await connectSignal(2);
      await until(() => signal[2].received.length);
      assert.equal(signal[2].received[0].type,'rtc-replacing');
      await until(() => received('rtc-replace',8));
      for (const peer of signal) peer.send({type:'rtc-ready',generation:8});
      await until(() => received('rtc-replaced',8));
      assert.ok(lobby.every(peer => peer.state().phase === 'running' && peer.state().startSerial === 1));
    }
    signal[1].send({type:'peer-disconnected'});
    await until(() => received('peer-disconnected'));
    if (mode !== 'interactive')
      assert.ok(signal.every(peer => !peer.received.some(m => m.type === 'rtc-replacing')));
    for (const {ws} of [...signal,...lobby]) ws.terminate();
  }

  const abandoned = 'room=th09mp-abandoned';
  const abandonedHost = await connect(0, abandoned + '&lobby=abandoned_host&member=abandoned_host_key');
  const abandonedGuest = await connect(1, abandoned + '&lobby=abandoned_guest&member=abandoned_guest_key');
  abandonedHost.send({type:'take-seat',seat:0,loadout:0});
  abandonedGuest.send({type:'take-seat',seat:1,loadout:1});
  await until(() => abandonedHost.state()?.seats[1]);
  abandonedHost.send({type:'set-ready',ready:true,runtimeGeneration:generation});
  abandonedGuest.send({type:'set-ready',ready:true,runtimeGeneration:generation});
  await until(() => abandonedHost.state()?.seats.slice(0,2).every(seat => seat?.ready));
  abandonedHost.send({type:'start'});
  await until(() => abandonedGuest.received.some(message => message.type === 'start'));
  for (const {ws} of [abandonedHost, abandonedGuest]) {
    await new Promise(resolve => {ws.once('close', resolve); ws.close(1000,'leave room');});
  }
  const replacement = await connect(0, 'room=th09mp-replacement&lobby=replacement_host&member=replacement_key');
  await until(() => replacement.state());

  refuseSwarmGrant = false;
  nativeAllocations = true;
  for (const [product, fallback] of ['th09mp', 'th10mp'].flatMap(product => [[product, false], [product, true]])) {
    const beforeNativeRooms = swarmAllocations;
    const roomName = `room=${product}-native-udp-${fallback ? 'fallback' : 'direct'}`;
    const network = [`192.0.2.${fallback ? 111 : 110}`, `198.51.100.${fallback ? 111 : 110}`];
    const lobby = await Promise.all([0, 1].map(seat => connect(seat,
      `${roomName}&lobby=native_client_${seat}&member=native_member_${seat}`, network[seat])));
    const udpSockets = [];
    let players = [];
    try {
      lobby.forEach((peer, seat) => peer.send({type:'take-seat',seat,loadout:seat}));
      await until(() => lobby[0].state()?.seats.slice(0,2).every(Boolean));
      for (const peer of lobby)
        peer.send({type:'set-ready',ready:true,nativeRuntime:true,runtimeGeneration:generation});
      await until(() => lobby[0].state()?.seats.slice(0,2).every(seat => seat?.ready));
      lobby[0].send({type:'start'});
      await until(() => lobby[1].received.some(message => message.type === 'start'));
      const signal = `${roomName}&run=1&players=2&signal=1&rtcStartup=1&nativeUdp=1&runtimeGeneration=${generation}${product === 'th09mp' ? '&udpSwitch=1' : ''}`;
      players = await Promise.all([0,1].map(seat => connect(seat, signal + `&player=${seat}&member=native_member_${seat}`, network[seat])));
      const start = await until(() => {
        const first = players.map(peer => peer.received.find(message => message.type === 'native-udp-start'));
        return first.every(Boolean) && first;
      });
      assert.equal(start[0].roomKey, start[1].roomKey);
      assert.notEqual(start[0].registration,start[1].registration);
      assert.ok(start.every(message => message.rendezvous === `127.0.0.1:${nativeUdpAddress.port}`));
      if (product === 'th10mp') assert.ok(start.every(message => !('th09MatchReport' in message) && !('th09ReplayUpload' in message)));
      if (!fallback) {
        for (const message of start) {
          const sender = createSocket('udp4');
          udpSockets.push(sender);
          await new Promise(resolve => sender.bind(0, '127.0.0.1', resolve));
          sender.send(message.registration, nativeUdpAddress.port, nativeUdpAddress.address);
        }
        for (const [seat, player] of players.entries()) {
          const mapped = await until(() => player.received.find(message => message.type === 'native-udp-peer'));
          assert.equal(mapped.endpoint, `127.0.0.1:${udpSockets[1-seat].address().port}`);
        }
        players[0].send({type:'native-udp-ready',path:'direct'});
        await delay(60);
        assert.ok(players.every(peer => !peer.received.some(message => message.type === 'route')));
        players[1].send({type:'native-udp-ready',path:'direct'});
        assert.equal(swarmAllocations, beforeNativeRooms);
      } else {
        players[0].send({type:'native-udp-ready',path:'direct'});
        players[1].send({type:'native-udp-failed'});
        const grants = await until(() => {
          const paired = players.map(peer => peer.received.find(message => message.type === 'native-udp-swarm'));
          return paired.every(Boolean) && paired;
        });
        assert.notEqual(grants[0].address, grants[1].address);
        assert.equal(grants[0].peer, grants[1].address);
        assert.equal(grants[1].peer, grants[0].address);
        players[0].send({type:'native-udp-ready',path:'swarm'});
        players[1].send({type:'native-udp-ready',path:'direct'});
        await delay(60);
        assert.ok(players.every(peer => !peer.received.some(message => message.type === 'route')));
        players[1].send({type:'native-udp-ready',path:'swarm'});
        assert.equal(swarmAllocations, beforeNativeRooms + 2);
      }
      for (const peer of players) {
        const selected = await until(() => peer.received.find(message => message.type === 'route'));
        assert.equal(selected.mode, 'native-udp');
        assert.ok(!peer.received.some(message => ['peers','signal','rtc-startup'].includes(message.type)));
      }
      if (product === 'th09mp' && !fallback) {
        const options = await until(() => players[0].received.find(m => m.type === 'udp-routes'));
        assert.deepEqual(options.workers, [0,12]);
        assert.equal(options.worker, null);
        players[1].send({type:'udp-switch', worker:999});
        await until(() => players[1].received.some(m => m.type === 'udp-switch-rejected'));
        assert.equal(swarmAllocations, beforeNativeRooms);
        players[1].send({type:'udp-switch', worker:0});
        const {id, player} = await until(() => players[0].received.find(m => m.type === 'udp-switch-start'));
        assert.equal(player, 1);
        await until(() => players.every(p => p.received.some(m => m.type === 'udp-switch-prepare' && m.id === id)));
        players[0].send({type:'udp-switch-ready', id});
        players[0].send({type:'udp-switch-ready', id});
        players[1].send({type:'udp-switch-ready', id:id+1});
        players[0].send({type:'udp-switch', worker:12});
        await until(() => players[0].received.some(m => m.type === 'udp-switch-rejected'));
        assert.equal(swarmAllocations, beforeNativeRooms + 2);
        assert.ok(players.every(p => !p.received.some(m => m.type === 'udp-switch-commit')));
        players[1].send({type:'udp-switch-ready', id});
        await until(() => players.every(p => p.received.some(m => m.type === 'udp-switch-commit' && m.id === id)));
      } else if (product === 'th09mp') {
        players[0].send({type:'udp-switch', worker:null});
        const next = await until(() => players[1].received.find(m => m.type === 'udp-switch-prepare'));
        assert.ok(next.registration && next.roomKey !== start[0].roomKey);
        players[1].send({type:'udp-switch-failed', id:next.id});
        await until(() => players.every(p => p.received.some(m => m.type === 'udp-switch-abort')));
        players[0].send({type:'udp-routes'});
        await until(() => players[0].received.filter(m => m.type === 'udp-routes').length === 2);
        assert.equal(players[0].received.at(-1).worker, players[0].received.find(m => m.type === 'udp-routes').worker);
      } else {
        assert.ok(players.every(p => !p.received.some(m => m.type === 'udp-routes')));
      }
      players[0].send({type:'peer-disconnected'});
      await until(() => players[1].received.some(message => message.type === 'peer-disconnected'));
    } finally {
      for (const handle of udpSockets) handle.close();
      for (const peer of [...players, ...lobby]) peer.ws.terminate();
    }
  }
} finally {
  for (const ws of sockets) ws.terminate();
  relay.kill();
  for (const ws of control.clients) ws.terminate();
  control.close();
}
await partialResult;
