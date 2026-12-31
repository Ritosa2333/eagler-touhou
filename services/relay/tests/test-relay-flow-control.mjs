// Owner behavior: memory/traffic budgets fail closed, including delayed sends
// and optional spectator history. Fake clocks avoid timing-dependent limits.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { RELAY_LIMITS, TH09_SPECTATOR_HISTORY_LIMITS, closeTh09HistoryAdmission, createRelayMessageGate, acceptRelayMessage, createBoundedRelaySender,
  normalizeRelaySignal, SpectatorHistory, appendSpectatorHistory, clearSpectatorHistory, hasPendingSpectators,
  validRelayControlMessage,relayGameplayPayload } from '../src/relay-flow-control.mjs';

class Socket extends EventEmitter {
  readyState = 1; bufferedAmount = 0; sent = []; closed = null;
  send(payload, options) { this.sent.push({ payload, options }); }
  close(code, reason) { this.closed = { code, reason }; this.readyState = 3; this.emit('close'); }
  terminate() { this.close(1006, 'terminated'); }
}

let time = 0;
const gate = createRelayMessageGate({ maxBytes: 100, messagesPerSecond: 2, bytesPerSecond: 100, now: () => time });
assert.equal(gate(100), null); assert.equal(gate(100), null);
assert.equal(gate(1).code, 1008, 'byte exhaustion cannot be bypassed by another small frame');
time = 1000; assert.equal(gate(100), null, 'budget refills without exceeding its burst ceiling');
assert.equal(gate(101).code, 1009);
for (const value of [NaN, Infinity, -1, undefined]) assert.equal(gate(value).code, 1009);
const tiny = createRelayMessageGate({ maxBytes: 100, messagesPerSecond: 2, bytesPerSecond: 100, now: () => 0 });
for (let i = 0; i < 4; i++) assert.equal(tiny(0), null);
assert.equal(tiny(0).code, 1008, 'empty frames still consume the message budget');
const utf8 = new Socket();
assert.equal(acceptRelayMessage(utf8, '汉汉', createRelayMessageGate({ maxBytes: 4, messagesPerSecond: 1, bytesPerSecond: 4 })), false);
assert.equal(utf8.closed.code, 1009, 'text limits count bytes, not UTF-16 characters');

const timers = new Map(); let nextTimer = 0;
const send = createBoundedRelaySender({ schedule: callback => { timers.set(++nextTimer, callback); return nextTimer; }, cancel: id => timers.delete(id) });
const slow = new Socket(); slow.bufferedAmount = RELAY_LIMITS.bufferedBytes - 4;
assert.equal(send(slow, Buffer.alloc(8), { binary: true }), false);
assert.equal(slow.sent.length, 0); assert.equal(slow.readyState, 3, 'slow peers are terminated to release queued buffers');
const combined = new Socket();
assert.equal(send(combined, Buffer.alloc(20), { binary: true, delayMs: 100, maxBufferedBytes: 64 }), true);
assert.equal(send(combined, Buffer.alloc(20), { binary: true, maxBufferedBytes: 64 }), false,
  'scheduled and immediate sends share one recipient budget');
assert.equal(timers.size, 0, 'termination releases retained delayed payloads');
const many = new Socket();
for (let i = 0; i < RELAY_LIMITS.delayedMessages; i++) assert.equal(send(many, Buffer.alloc(0), { delayMs: 100 }), true);
assert.equal(send(many, Buffer.alloc(0), { delayMs: 100 }), false, 'tiny delayed frames cannot create unlimited timers');
assert.equal(timers.size, 0);
const delayed = new Socket();
send(delayed, Buffer.from([1, 2]), { binary: true, delayMs: 100 });
const callback = [...timers.values()][0]; delayed.close(1000, 'left'); callback();
assert.equal(delayed.sent.length, 0, 'a stale timer cannot send after socket teardown');
const normal = new Socket(); send(normal, Buffer.from([3, 4]), { binary: true });
assert.deepEqual(normal.sent[0].payload, Buffer.from([3, 4]));
const inbound = Buffer.alloc(65536); const slice = inbound.subarray(0, 2); slice.set([5, 6]);
const exact = new Socket(); send(exact, slice, { binary: true });
assert.equal(exact.sent[0].payload.buffer.byteLength, 2, 'live sends cannot pin a large inbound TCP allocation');
const copied = new Socket(); send(copied, slice, { binary: true, delayMs: 100 });
slice.fill(0); const timerCallback = [...timers.values()][0]; timerCallback();
assert.deepEqual(copied.sent[0].payload, Buffer.from([5, 6]), 'delayed sends own an immutable exact-sized copy');

assert.deepEqual(normalizeRelaySignal({ description: { type: 'offer', sdp: 'v=0', extra: { nested: true } } }),
  { description: { type: 'offer', sdp: 'v=0' }, candidate: null });
assert.deepEqual(normalizeRelaySignal({ candidate: { candidate: 'ice', sdpMid: '0', sdpMLineIndex: 0, usernameFragment: 'ufrag', unused: [] } }),
  { description: null, candidate: { candidate: 'ice', sdpMid: '0', sdpMLineIndex: 0, usernameFragment: 'ufrag' } });
for (const input of [null, [], { description: { type: 'offer', sdp: [] } },
  { description: { type: 'offer', sdp: 'x'.repeat(16385) } }, { candidate: { candidate: 'x'.repeat(2049) } },
  { candidate: { candidate: 'ice', sdpMid: {} } }, { candidate: { candidate: 'ice', sdpMLineIndex: 9 } }])
  assert.equal(normalizeRelaySignal(input), null);
const hostile = JSON.parse('{"toString":null,"valueOf":null}');
for (const input of [{ type: 'signal', to: hostile }, { type: 'set-name', name: hostile },
  { type: 'refresh', product: hostile }, { type: 'take-seat', seat: [] }]) assert.equal(validRelayControlMessage(input), false);
assert.equal(validRelayControlMessage({ type: 'take-seat', seat: 0, loadout: '1', name: 'Player' }), true);

function run() {
  const player = new Socket(), viewer = new Socket();
  return { clients: new Map([[0, player]]), signalClients: new Map([[0, player]]),
    spectatorClients: new Map([['viewer', viewer]]), admittedSpectators: new Set(['viewer', 'pending']),
    claimedSpectators: new Set(['viewer']), spectatorHistory: new SpectatorHistory(), spectatorHistoryBytes: 0,
    spectatorStopped: false, spectatorAdmissionOpen: true, spectatorGraceTimer: null };
}
const history = run(); const large = Buffer.alloc(65536); const view = large.subarray(0, 4);
view.fill(1); assert.equal(hasPendingSpectators(history), true);
assert.equal(appendSpectatorHistory(history, view, { historyFrames: 2, historyBytes: 10 }), true);
view.fill(9); assert.deepEqual([...history.spectatorHistory.at(0)], [1, 1, 1, 1]);
assert.notEqual(history.spectatorHistory.at(0).buffer, large.buffer, 'never pin the source allocation');
assert.equal(appendSpectatorHistory(history, view, { historyFrames: 2, historyBytes: 10 }), true);
assert.equal(appendSpectatorHistory(history, view, { historyFrames: 2, historyBytes: 10 }), false);
assert.equal(history.spectatorStopped, true); assert.equal(history.spectatorHistory.length, 0); assert.equal(history.spectatorHistoryBytes, 0);
assert.equal(history.spectatorClients.get('viewer').closed.code, 1011);
assert.equal(history.clients.get(0).readyState, 1); assert.equal(history.signalClients.get(0).readyState, 1,
  'history overflow stops optional spectators, never gameplay/signaling');
assert.equal(appendSpectatorHistory(history, view), false);
const bytes = run(); appendSpectatorHistory(bytes, Buffer.alloc(6), { historyFrames: 10, historyBytes: 10 });
assert.equal(appendSpectatorHistory(bytes, Buffer.alloc(5), { historyFrames: 10, historyBytes: 10 }), false);
const clear = run(); appendSpectatorHistory(clear, view); clearSpectatorHistory(clear);
assert.equal(clear.spectatorHistoryBytes, 0); assert.equal(clear.spectatorHistory.length, 0);
const tape = new SpectatorHistory();
const sequence = [40, 102, ...Array(520).fill(126), 28, 24, 65536, 65408, 48, 60];
const frames = sequence.map((size, i) => Buffer.alloc(size, i));
for (const [index, packet] of frames.entries()) {
  const inbound = Buffer.from(packet);
  tape.push(inbound);
  inbound.fill(0);
  assert.deepEqual(tape.at(index), packet);
  assert.equal(tape.at(index + 1), undefined);
}
assert.deepEqual([...tape], frames, 'late replay preserves packet boundaries across storage pages');
assert.equal(tape.at(2).buffer, tape.at(3).buffer, 'adjacent inputs share an owned page');
const pendingSend = tape.at(1);
tape.clear();
tape.push(Buffer.alloc(65536));
assert.deepEqual(pendingSend, frames[1], 'an outstanding send survives the next game');
assert.equal(tape.length, 1);
clear.claimedSpectators.add('pending'); assert.equal(hasPendingSpectators(clear), false);
const charged = run();
for (const size of [40, 102])
  assert.equal(appendSpectatorHistory(charged, Buffer.alloc(size), TH09_SPECTATOR_HISTORY_LIMITS), true);
for (let frame = 0; frame < 72000; ++frame)
  assert.equal(appendSpectatorHistory(charged, Buffer.alloc(126), TH09_SPECTATOR_HISTORY_LIMITS), true,
    `charged input ${frame} must fit the complete native match window`);
for (let round = 0; round < 1024; ++round)
  assert.equal(appendSpectatorHistory(charged, Buffer.alloc(28), TH09_SPECTATOR_HISTORY_LIMITS), true);
assert.equal(appendSpectatorHistory(charged, Buffer.alloc(24), TH09_SPECTATOR_HISTORY_LIMITS), true);
assert.equal(charged.spectatorHistoryBytes, 72000 * 126 + 1024 * 28 + 40 + 102 + 24);
assert.equal(charged.spectatorStopped, false);
const live = run(), catchingUp = new Socket();catchingUp.spectatorReplaying=true;
live.spectatorClients.set('catching-up',catchingUp);
appendSpectatorHistory(live, Buffer.alloc(6), {historyFrames:10,historyBytes:10}, closeTh09HistoryAdmission);
assert.equal(appendSpectatorHistory(live, Buffer.alloc(6), {historyFrames:10,historyBytes:10}, closeTh09HistoryAdmission), false);
assert.equal(live.spectatorStopped,false);assert.equal(live.spectatorAdmissionOpen,false);
assert.equal(live.spectatorHistoryUnavailable,true);assert.equal(live.spectatorHistory.length,0);
assert.equal(live.spectatorClients.get('viewer').readyState,1,'live spectator survives history exhaustion');
assert.equal(catchingUp.readyState,3,'an incomplete replay prefix cannot silently become live');
assert.equal(live.clients.get(0).readyState,1);assert.equal(live.signalClients.get(0).readyState,1);
console.log('PASS payload/rate budgets, bounded live/delayed sends, signaling schema and complete-history overflow isolation');

const nativePayload=Buffer.from([0xe6,0,7,8]);
assert.deepEqual(relayGameplayPayload({relaySourceEnvelope:true},2,nativePayload),Buffer.from([0xe6,2,0xe6,0,7,8]));
assert.equal(relayGameplayPayload({},2,nativePayload),nativePayload,'other products retain their relay wire format');
