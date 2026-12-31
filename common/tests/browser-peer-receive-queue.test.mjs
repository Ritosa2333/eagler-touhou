import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Run the shipped EM_JS bodies. Native transport tests do not execute queues.
const source = readFileSync(new URL('../platform/web/netplay/BrowserPeerBridge.inc', import.meta.url), 'utf8');
function embedded(name, args) {
  const start = source.indexOf(name);
  const body = source.indexOf('{', start) + 1;
  const end = source.indexOf('\n});', body);
  assert(start >= 0 && end > body);
  return new Function(...args, source.slice(body, end));
}
const connect = embedded('EM_JS(int, eagler_peer_connect,', ['relayUrlPtr', 'tagPtr', 'localPlayer', 'playerCount', 'stageSpectatorHistory']);
const copy = embedded('EM_JS(int, eagler_peer_poll_copy,', ['out', 'capacity']);
globalThis.setInterval = () => 1;
globalThis.clearInterval = () => {};
globalThis.location = { href: 'https://example.test/' };
globalThis.Module = { eaglerOptions: {} };
globalThis.HEAPU8 = new Uint8Array(512);
HEAPU8.set(new TextEncoder().encode('wss://example.test/room'), 0);
HEAPU8.set(new TextEncoder().encode('th07'), 100);
class Socket {
  static OPEN = 1;
  static CONNECTING = 0;
  static CLOSING = 2;
  readyState = 1;
  send() {}
  close() { this.readyState = 3; }
}
globalThis.WebSocket = Socket;
const fresh = () => {
  assert.equal(connect(0, 100, 0, 2), 1);
  return globalThis.__eaglerPeerTransport;
};
const byte = new Uint8Array([7]);
let state = fresh();
const sender = embedded('EM_JS(int, eagler_peer_poll_source,', []);
state.receivePeerData({id:1}, byte);
assert.equal(sender(), 1);
assert.equal(copy(144, 1), 1);
assert.equal(HEAPU8[144], 7);
state.receiveBinary(byte);
assert.equal(sender(), -1);
assert.equal(copy(144, 1), 1);
state = fresh();
assert.equal(state.maxReceivedPackets, 16384);
assert.equal(state.maxReceivedBytes, 16 * 1024 * 1024);
for (let i = 0; i < state.maxReceivedPackets; ++i) state.receiveBinary(byte);
assert.equal(state.receivedBytes, 16384);
const overflowSocket = state.relay;
const notifications = [];
state.onDisconnect = () => notifications.push('disconnected');
state.onReceive = () => notifications.push('receive');
state.receiveBinary(byte);
assert(state.failed && state.closed);
assert.match(state.error, /queue limit/);
assert.equal(state.receivedBytes, 0);
assert.equal(state.received.length, 0);
assert.deepEqual(notifications, ['disconnected','receive']);
assert.equal(state.onDisconnect, null);
assert.equal(state.onReceive, null);
assert.equal(overflowSocket.readyState, 3);
assert.equal(state.relay, null);
state.receiveBinary(byte);
assert.equal(state.received.length, 0, 'closed queues cannot grow again');

state = fresh();
state.maxReceivedBytes = 8;
state.receiveBinary(new Uint8Array(8));
assert.equal(state.receivedBytes, 8);
let copied = false;
byte.buffer.slice = () => { copied = true; throw new Error('must reject before copying'); };
state.receiveBinary(byte);
assert.equal(copied, false);
delete byte.buffer.slice;
assert(state.failed);

state = fresh();
state.maxReceivedPackets = 300;
for (let i = 0; i < 300; ++i) state.receiveBinary(byte.buffer);
for (let i = 0; i < 256; ++i) assert.equal(copy(200, 1), 1);
assert.equal(state.receivedBytes, 44);
assert.equal(state.receivedHead, 0, 'compaction does not lose byte accounting');
for (let i = 0; i < 256; ++i) state.receiveBinary(byte);
assert.equal(state.receivedBytes, 300);
assert(!state.failed, 'consumption releases both byte and packet capacity');

class DeferredBlob extends Blob {
  constructor(bytes) {
    super([new Uint8Array(bytes)]);
    this.conversion = new Promise((resolve, reject) => { this.finish = resolve; this.fail = reject; });
  }
  arrayBuffer() { return this.conversion; }
}
state = fresh();
state.maxReceivedBytes = 8;
const blob = new DeferredBlob(8);
state.receiveBinary(blob);
assert.equal(state.pendingReceivedBytes, 8);
assert.equal(state.pendingReceivedPackets, 1);
state.receiveBinary(byte);
assert(state.failed && state.closed, 'in-flight conversions reserve capacity');
blob.finish(new ArrayBuffer(8));
await Promise.resolve();
assert.equal(state.received.length, 0, 'late conversion cannot revive a failed queue');
assert.equal(state.pendingReceivedBytes, 0);

state = fresh();
const rejected = new DeferredBlob(8);
state.receiveBinary(rejected);
rejected.fail(new Error('decode failure'));
await Promise.resolve();
assert.equal(state.pendingReceivedBytes, 0);
assert.equal(state.pendingReceivedPackets, 0);
const accepted = new DeferredBlob(8);
state.receiveBinary(accepted);
accepted.finish(new ArrayBuffer(8));
await Promise.resolve();
assert.equal(state.receivedBytes, 8);
assert.equal(state.pendingReceivedBytes, 0);
assert.equal(copy(200, 8), 8);
assert.equal(state.receivedBytes, 0);
state.close();
console.log('browser player receive queue bounds and lifecycle: PASS');

// A hidden player's rAF is suspended while other seats keep retransmitting.
// Exercise both the enqueue turn and retirement before the deferred native poll.
globalThis.document = {hidden: true};
globalThis.__eaglerNetplayLanActive = true;
const burst = (peer, count = 32) => {
  for (let i = 0; i < count; ++i) peer.receiveBinary(byte, 1);
};
let polls = 0;
function hiddenPlayer(count = 2, flags = 4) {
  assert.equal(connect(0, 100, 0, count, flags), 1);
  const peer = globalThis.__eaglerPeerTransport;
  peer.route = 'rtc';
  peer.pollHiddenInput = () => {
    ++polls;
    while (peer.receivedBytes) {
      assert.equal(sender(), 1);
      assert.equal(copy(144, 1), 1);
      assert.equal(HEAPU8[144], 7);
    }
    return true;
  };
  return peer;
}
state = hiddenPlayer(3);
burst(state, 31);
await Promise.resolve();
assert.equal(polls, 0);
burst(state, 2);
assert.equal(polls, 0, 'never re-enter a native call on the enqueue stack');
await Promise.resolve();
assert.equal(polls, 1);
assert.equal(state.receivedBytes, 0);
const batches = state.maxReceivedPackets / 32 + 1;
for (let round = 0; round < batches; ++round) {
  burst(state);
  await Promise.resolve();
}
assert.equal(polls, 1 + batches);
assert(!state.failed);
polls = 0;
assert.equal(state.receivedBytes, 0);

for (const invalidate of [
  () => { document.hidden = false; },
  () => { globalThis.__eaglerNetplayLanActive = false; },
  () => { globalThis.__eaglerNetplayCalibrationSuspended = true; },
  peer => { peer.onReceive = () => {}; },
  peer => { peer.route = 'relay'; },
  peer => { peer.rtcReplacing = true; },
  peer => { peer.relayReleased = true; },
  peer => { peer.disconnected = true; },
  peer => { peer.failed = true; },
  peer => { peer.pollHiddenInput = () => assert.fail('stale work entered the next launch'); },
  peer => { peer.close(); },
  () => { globalThis.__eaglerPeerTransport = {}; },
  () => { assert.equal(copy(144, 1), 1); },
]) {
  state = hiddenPlayer();
  burst(state);
  invalidate(state);
  await Promise.resolve();
  assert.equal(polls, 0, String(invalidate));
  state.close();
  document.hidden = true;
  globalThis.__eaglerNetplayLanActive = true;
  globalThis.__eaglerNetplayCalibrationSuspended = false;
}
state = hiddenPlayer(2, 0);
burst(state);
await Promise.resolve();
assert.equal(polls, 0);
state = hiddenPlayer();
let notices = 0;
state.onReceive = () => ++notices;
burst(state);
state.onReceive = null;
await Promise.resolve();
assert.equal(notices, 32);
assert.equal(polls, 0);
burst(state, 1);
await Promise.resolve();
assert.equal(polls, 1);
state.pollHiddenInput = () => { ++polls; return false; };
burst(state);
await Promise.resolve();
burst(state);
await Promise.resolve();
assert.equal(polls, 2, 'preserve the first native failure for the normal runtime error path');
state.close();
console.log('hidden interactive player receive ownership: PASS');

const send = embedded('EM_JS(int, eagler_peer_send,', ['data','size','control']);
const sendTo = embedded('EM_JS(int, eagler_peer_send_to,', ['peerId','data','size']);
const repair = embedded('EM_JS(int, eagler_peer_send_repair_to,', ['peerId','data','size']);
const open = embedded('EM_JS(int, eagler_peer_is_open,', []);
const blocked = embedded('EM_JS(int, eagler_peer_recovering,', []);
state = hiddenPlayer(3);
let sent = 0;
const lane = {readyState:'open',send(){++sent;},close(){}};
state.peers.set(1,{inputOpen:true,controlOpen:true,inputDc:lane,controlDc:lane});
assert.equal(open(),1);
assert.equal(sendTo(1,144,1),1);
const signal = state.signal, pending = new DeferredBlob(1);
state.onDisconnect = () => assert.fail('the waiting HUD needs its draw loop');
state.receiveBinary(pending);
burst(state);
state.stopGameplayForAbandonment();
state.stopGameplayForAbandonment();
assert.equal(signal.readyState,1);
signal.close();
signal.onclose?.();
state.fail('late channel close');
pending.finish(new ArrayBuffer(1));
await Promise.resolve();
burst(state);
assert.equal(state.receivedBytes,0);
assert.equal(state.pendingReceivedBytes,0);
assert.equal(copy(144,1),0);
assert.equal(open(),0);
assert.equal(blocked(),1);
assert(!state.closed && !state.disconnected && !state.failed && !state.rtcReplacing && !state.signalReconnectTimer);
assert.equal(send(144,1,0),0);
assert.equal(send(144,1,1),0);
assert.equal(sendTo(1,144,1),0);
assert.equal(repair(1,144,1),0);
assert.equal(sent,1);
const next = hiddenPlayer(3);
assert(state.closed);
assert.equal(blocked(),0);
next.receiveBinary(byte);
assert.equal(copy(144,1),1);
next.close();
console.log('confirmed abandonment blocks game data until cleanup: PASS');
