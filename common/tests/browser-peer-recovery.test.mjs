import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Execute the actual Emscripten transport body with deterministic browser
// stand-ins. Native C++ tests cannot exercise RTC's JavaScript health checks.
const source = readFileSync(new URL('../platform/web/netplay/BrowserPeerBridge.inc', import.meta.url), 'utf8');
const start = source.indexOf('EM_JS(int, eagler_peer_connect');
const bodyStart = source.indexOf('{', start);
const bodyEnd = source.indexOf('\n});\n\nEM_JS(int, eagler_spectator_connect', bodyStart);
assert(start >= 0 && bodyEnd > bodyStart);
const connect = new Function('relayUrlPtr', 'tagPtr', 'localPlayer', 'playerCount', 'stageSpectatorHistory',
    source.slice(bodyStart + 1, bodyEnd));

const timers = [];
globalThis.setTimeout = (fn, delay) => { timers.push({ fn, delay }); return timers.length; };
globalThis.clearTimeout = () => {};
globalThis.setInterval = () => 1;
globalThis.clearInterval = () => {};
globalThis.location = { href: 'https://example.test/' };
globalThis.Module = { eaglerOptions: {} };
globalThis.HEAPU8 = new Uint8Array(256);
HEAPU8.set(new TextEncoder().encode('wss://example.test/room'), 0);
HEAPU8.set(new TextEncoder().encode('th10'), 100);
class WebSocketStub {
    static OPEN = 1;
    static CONNECTING = 0;
    static CLOSING = 2;
    constructor() { this.readyState = WebSocketStub.OPEN; }
    sent = [];
    send(message) { this.sent.push(JSON.parse(message)); }
    close() { this.readyState = 3; }
}
globalThis.WebSocket = WebSocketStub;

assert.equal(connect(0, 100, 0, 2), 1);
const state = globalThis.__eaglerPeerTransport;
let bytesSent = 100;
let bytesReceived = 100;
const peer = {
    pc: {
        connectionState: 'connected', iceConnectionState: 'connected',
        async getStats() {
            return new Map([
                ['transport', { type: 'transport', selectedCandidatePairId: 'pair' }],
                ['pair', { type: 'candidate-pair', state: 'succeeded', nominated: true,
                    bytesSent, bytesReceived }],
            ]);
        },
    },
    inputDc: { bufferedAmount: 40000 }, controlDc: { bufferedAmount: 0 },
    lastReceivedAt: Date.now() - 6000, lastInputSentAt: Date.now() - 1000,
    restartInFlight: false, restartAttempts: 0, recoveryTimer: null,
};
state.peers.set(1, peer);
state.setRoute('rtc');
let restarts = 0;
state.requestPeerIceRestart = () => { ++restarts; };

await state.schedulePeerRecovery(1, false, true);
assert.equal(timers.length, 1, 'a connected but backed-up peer must be probed');
bytesSent += 5000;
await timers.shift().fn();
assert.equal(restarts, 1, 'outbound bytes alone must not mask a silent peer');

peer.lastReceivedAt = Date.now() - 6000;
await state.schedulePeerRecovery(1, false, true);
assert.equal(timers.length, 1);
peer.lastReceivedAt = Date.now();
await timers.shift().fn();
assert.equal(restarts, 1, 'received data cancels the recovery');

peer.lastReceivedAt = Date.now() - 6000;
peer.inputDc.bufferedAmount = 0;
await state.schedulePeerRecovery(1, false, true);
assert.equal(timers.length, 0, 'idle connected peers must not restart');

peer.pc.connectionState = 'disconnected';
await state.schedulePeerRecovery(1);
assert.equal(timers.length, 1);
bytesSent += 5000;
await timers.shift().fn();
assert.equal(restarts, 2, 'disconnected recovery must also ignore outbound-only traffic');

state.requestPeerIceRestart = async () => { throw new Error('unexpected restart request'); };
peer.pc.connectionState = 'connected';
peer.pc.restartIce = () => {};
peer.pc.createOffer = async () => ({ type: 'offer', sdp: 'test' });
peer.pc.setLocalDescription = async offer => { peer.pc.localDescription = offer; };
state.setupChannel(1, peer.inputDc, 'input');
await state.restartPeerIce(1);
assert.equal(peer.restartInFlight, true);
assert.equal(peer.restartAttempts, 1);
assert.equal(timers.length, 1, 'a restart waits for actual inbound data');
state.handlePeerConnectionState(1);
assert.equal(peer.restartInFlight, true, 'connected ICE alone cannot finish recovery');
peer.inputDc.onmessage({ data: new Uint8Array([1]).buffer });
assert.equal(peer.restartInFlight, false);
assert.equal(peer.restartAttempts, 0, 'inbound data finishes recovery');
peer.lastReceivedAt=Date.now()-6000;peer.inputDc.bufferedAmount=40000;
await state.schedulePeerRecovery(1,false,true);assert.equal(state.isRecovering(),true);
peer.inputDc.onmessage({data:new Uint8Array([2]).buffer});
assert.equal(state.isRecovering(),false,'Fresh data during the grace wait resumes gameplay immediately');

state.close();
timers.length=0;
assert.equal(connect(0,100,0,2),1);
const relayState=globalThis.__eaglerPeerTransport;
relayState.setRoute('relay');
const firstSocket=relayState.relay;
firstSocket.readyState=3;firstSocket.onclose({code:1006});
assert.equal(relayState.failed,false);assert.equal(relayState.disconnected,true);
assert.equal(relayState.isRecovering(),false);assert.equal(timers.length,0,'Retired relay streams must not pretend to reconnect');
relayState.close();

for(const kind of ['input','control']){
 timers.length=0;connect(0,100,0,2);const s=globalThis.__eaglerPeerTransport;
 const p={pc:{connectionState:'connected',iceConnectionState:'connected',close(){},async getStats(){return new Map();}},inputOpen:true,controlOpen:true};
 const dc={readyState:'open',close(){}};s.peers.set(1,p);s.setupChannel(1,dc,kind);s.setRoute('rtc');
 dc.onclose();assert.equal(s.failed,false);assert.equal(s.disconnected,true);assert.equal(s.isRecovering(),false);
 s.close();
}

timers.length = 0;
connect(0, 100, 0, 2);
const standbyMixed = globalThis.__eaglerPeerTransport;
standbyMixed.rtcReplaceCapable = true;
standbyMixed.setRoute('rtc');
let standbyReady = true;
const standbyPeer = {adaptive: {recover: () => standbyReady, close() {}}};
standbyMixed.handleChannelUnavailable(standbyPeer, 'primary channel closed');
assert.equal(standbyMixed.rtcReplaceRequested, false, 'a working standby keeps the current game transport');
standbyReady = false;
standbyMixed.handleChannelUnavailable(standbyPeer, 'primary channel closed');
assert.equal(standbyMixed.rtcReplaceRequested, true, 'full replacement is available when the standby cannot recover');
standbyMixed.close();

timers.length=0;connect(0,100,1,2);const clientState=globalThis.__eaglerPeerTransport;
clientState.peers.set(0,{pc:{connectionState:'connected',iceConnectionState:'connected',close(){}},inputDc:{bufferedAmount:0},controlDc:{bufferedAmount:0},lastReceivedAt:Date.now()-10_000,lastInputSentAt:Date.now(),restartAttempts:0});
clientState.setRoute('rtc');globalThis.__eaglerNetplayLanActive=true;
clientState.requestPeerIceRestart(0);
assert.equal(clientState.peers.get(0).restartAttempts,1);
timers.at(-1).fn();assert.equal(clientState.peers.get(0).restartAttempts,2);
timers.at(-1).fn();assert.equal(clientState.disconnected,true,'A client also has a bounded ICE recovery wait');
assert.equal(clientState.failed,false);clientState.close();delete globalThis.__eaglerNetplayLanActive;

timers.length = 0;
assert.equal(connect(0, 100, 1, 2), 1);
const mixed = globalThis.__eaglerPeerTransport;
mixed.setRoute('rtc');
mixed.rtcReplaceCapable = true;
const oldSignal = mixed.signal, lateMessage = oldSignal.onmessage;
const notices = [];
mixed.onRoomMessage = message => notices.push(message.type);
oldSignal.readyState = 3;
oldSignal.onclose({code: 1006});
timers.shift().fn();
const newSignal = mixed.signal;
assert.notEqual(newSignal, oldSignal);
assert.equal(timers[0].delay, 2500, 'a replacement signaling handshake has a deadline');
newSignal.onopen();
lateMessage({data: JSON.stringify({type: 'peer-disconnected', from: 0})});
assert.equal(mixed.disconnected, false, 'late frames from the old socket cannot retire the game');
newSignal.onmessage({data: JSON.stringify({type:'room-notice'})});
assert.deepEqual(notices,['room-notice']);
assert.equal(oldSignal.onmessage, null);
mixed.requestRtcReplacement();
assert.deepEqual(newSignal.sent.at(-1), {type: 'rtc-replace-request', generation: 0});
newSignal.onmessage({data: JSON.stringify({type: 'peers', peers: [], route: 'rtc', rtcReplace: true})});
assert.deepEqual(newSignal.sent.at(-1), {type: 'rtc-replace-request', generation: 0});
assert.equal(newSignal.sent.filter(m => m.type === 'rtc-replace-request').length, 2);
newSignal.onmessage({data: JSON.stringify({type: 'peers', peers: [], route: null})});
assert.equal(mixed.disconnected, true, 'a fresh run cannot claim the established game');
mixed.close();
assert.equal(newSignal.onmessage,null);
assert.equal(mixed.rtcHealthTimer,null);
assert.equal(mixed.rtcReplaceTimer,null);
assert.equal(mixed.pendingSignals.length,0);

timers.length = 0;
assert.equal(connect(0, 100, 1, 2), 1);
const stalledMixed = globalThis.__eaglerPeerTransport;
stalledMixed.setRoute('rtc');
stalledMixed.rtcReplaceCapable = true;
stalledMixed.peers.set(0, {
    pc: {connectionState: 'connected', iceConnectionState: 'connected', close() {}},
    inputDc: {bufferedAmount: 40000}, lastInputSentAt: Date.now(), lastReceivedAt: Date.now() - 3500,
});
await stalledMixed.schedulePeerRecovery(0, false, true);
assert.equal(timers.shift().delay, 1000, 'a sustained mixed-client stall uses the shorter recovery grace');
stalledMixed.close();

for (const [flags, replacement, delay] of [[0, false, 2500], [4, true, 1000]]) {
    timers.length = 0;
    assert.equal(connect(0, 100, 1, 2, flags), 1);
    const room = globalThis.__eaglerPeerTransport;
    room.setRoute('rtc');
    room.rtcReplaceCapable = replacement;
    room.peers.set(0, {
        pc: {connectionState:'connected', iceConnectionState:'connected', close() {}},
        inputDc: {readyState:'open', bufferedAmount:0}, controlDc: {readyState:'open', bufferedAmount:0},
        lastInputSentAt: Date.now(), lastReceivedAt: Date.now() - 45_000,
    });
    globalThis.__eaglerNetplayLanActive = true;
    try {
        await room.schedulePeerRecovery(0, false, true);
        assert.equal(timers.shift().delay, delay, 'legacy and replacement-capable rooms retain their probes');
    } finally {
        room.close();
        delete globalThis.__eaglerNetplayLanActive;
    }
}

// A browser can park a background tab's game loop while its data channels
// keep draining. The foreground seat must still be able to wait or leave.
for (const count of [2, 3]) for (const local of [0, 1]) {
    timers.length = 0;
    assert.equal(connect(0, 100, local, count, 4), 1);
    const room = globalThis.__eaglerPeerTransport;
    const other = 1 - local;
    const quiet = {
        pc: {connectionState:'connected', iceConnectionState:'completed', close() {}},
        inputDc: {readyState:'open', bufferedAmount:0}, controlDc: {readyState:'open', bufferedAmount:0},
        inputOpen:true, controlOpen:true, lastInputSentAt: Date.now(), lastReceivedAt: Date.now() - 45_000,
        restartAttempts:0,
    };
    room.peers.set(other, quiet);
    if (count === 3) room.peers.set(2, {pc:{close() {}}, inputOpen:true, controlOpen:true});
    room.maybeReportRtcReady();
    assert.equal(room.signal.sent.at(-1).rtcWait, count === 2 ? true : undefined);
    room.setRoute('rtc');
    globalThis.__eaglerNetplayLanActive = true;
    try {
        await room.schedulePeerRecovery(other, false, true);
        assert.equal(room.isRecovering(), false, 'a paused peer with draining RTC channels is not a broken route');
        assert.equal(timers.length, 0);
        assert.equal(room.disconnected, false);
        quiet.inputDc.bufferedAmount = 32768;
        await room.schedulePeerRecovery(other, false, true);
        assert.equal(timers.length, 1, 'real backpressure still triggers recovery');
        quiet.inputDc.bufferedAmount = 0;
        await timers.shift().fn();
        assert.equal(quiet.restartAttempts, 0, 'the lane drained during the grace period');
        assert.equal(room.isRecovering(), false);
        quiet.pc.connectionState = 'disconnected';
        await room.schedulePeerRecovery(other, false, true);
        assert.equal(timers.length, 1, 'an actual disconnect still triggers recovery');
        room.notifyRunDeparture();
        assert.equal(room.signal.sent.at(-1).type, 'peer-disconnected');
    } finally {
        room.close();
        delete globalThis.__eaglerNetplayLanActive;
    }
}
console.log('browser peer silent recovery: PASS');
