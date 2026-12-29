// Production local Relay with two native peers, the browser bridge, or one of each.
// Run after npm ci in services/relay, with Playwright Chromium available:
// cmake --build <native build directory> --target eagler_common_rtc_room_browser
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createSocket} from 'node:dgram';
import {once} from 'node:events';
import {access, constants, readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';

const udpOnly = process.argv[3] === '--udp-only';
assert.equal(process.argv.length, udpOnly ? 4 : 3, 'pass the built eagler_common_native_room_echo executable');
const native = resolve(process.argv[2]);
await access(native, constants.X_OK);
const source = udpOnly ? '' : await readFile(new URL('../platform/web/netplay/BrowserPeerBridge.inc', import.meta.url), 'utf8');
function binding(name, signature) {
  const start = source.indexOf('EM_JS(int, eagler_peer_' + name + ',');
  const body = source.indexOf('{', start);
  const end = source.indexOf('\n});', body);
  assert.ok(start >= 0 && end > body, name);
  return 'window.' + name + ' = (' + signature + ') => ' + source.slice(body, end + 2);
}
const bridge = udpOnly ? null : [
  binding('connect', 'relayUrlPtr,tagPtr,localPlayer,playerCount,stageSpectatorHistory'),
  binding('is_open', ''),
  binding('send', 'data,size,control'),
  binding('send_to', 'peerId,data,size'),
].join(';\n');
let browser;
if (!udpOnly) {
  const {launchBrowser} = await import('../../tools/browser/launch.mjs');
  browser = await launchBrowser();
}
const socket = createSocket('udp4');
socket.bind(0, '127.0.0.1');
await once(socket, 'listening');
const endpoint = '127.0.0.1:' + socket.address().port;
socket.close();
await once(socket, 'close');
const relay = spawn(process.execPath, ['src/netplay-relay.mjs'], {
  cwd:new URL('../../services/relay/', import.meta.url),
  env:{PATH:process.env.PATH, EAGLER_NETPLAY_RELAY_HOST:'127.0.0.1',
    EAGLER_NETPLAY_NATIVE_UDP_ADDRESS:endpoint, EAGLER_NETPLAY_NATIVE_UDP_BIND:'127.0.0.1',
    EAGLER_NETPLAY_SWARM_CONTROL_URL:'ws://127.0.0.1:1/',
    // An empty comma-separated list overrides the public STUN default.
    EAGLER_NETPLAY_RELAY_PORT:'0', EAGLER_NETPLAY_STUN_URLS:',', EAGLER_NETPLAY_RTC_TIMEOUT_MS:'12000'},
});
let log = '';
relay.stdout.on('data', chunk => { log += chunk; });
relay.stderr.on('data', chunk => { log += chunk; });
async function until(ready, label) {
  const end = Date.now() + 12000;
  while (Date.now() < end && relay.exitCode === null) {
    if (ready()) return;
    await delay(20);
  }
  throw Error(label + '\n' + log);
}

async function run(origin, nativeSeat, retry = false) {
  const room = 'th09mp-loopback-' + (nativeSeat ?? 'web') + (retry ? '-retry' : '');
  const generation = 'a'.repeat(64);
  const clients = [], pages = [], errors = [], peers = [];
  const udp = nativeSeat === 'both';
  const isNative = seat => udp || seat === nativeSeat;
  try {
    for (const seat of [0, 1]) {
      const ws = new WebSocket(origin + '/?room=' + room + '&lobby=local_client_' + seat + '&member=local_member_' + seat);
      const client = {ws, send:data => ws.send(JSON.stringify(data))};
      clients.push(client);
      ws.onmessage = event => {
        const message = JSON.parse(event.data);
        if (['state', 'start'].includes(message.type)) client.state = message.room;
        if (message.type === 'start') client.started = true;
      };
      await once(ws, 'open', {signal:AbortSignal.timeout(5000)});
      client.send({type:'take-seat', seat, loadout:seat});
    }
    await until(() => clients[0].state?.seats[1] && clients[0].state.seats[0], 'seat negotiation failed');
    clients.forEach((client, seat) => client.send({type:'set-ready', ready:true,
      nativeRuntime:isNative(seat), runtimeGeneration:generation}));
    await until(() => clients[0].state.seats.slice(0, 2).every(seat => seat?.ready), 'not ready');
    clients[0].send({type:'start'});
    await until(() => clients[1].started, 'start not confirmed');
    for (const seat of [0, 1]) {
      const url = origin + '/?room=' + room + '&run=1&players=2&player=' + seat +
        '&member=local_member_' + seat + '&runtimeGeneration=' + generation;
      if (isNative(seat)) {
        const args = [url + '&signal=1', String(seat)];
        if (udp) args.push('udp');
        peers.push(spawn(native, args, {stdio:['ignore', 'inherit', 'inherit']}));
        continue;
      }
      const page = await browser.newPage();
      pages.push(page);
      page.on('pageerror', error => errors.push(error.message));
      await page.evaluate(bridge);
      await page.evaluate(({url, seat, retry}) => {
        window.Module = {eaglerOptions:{}};
        window.HEAPU8 = new Uint8Array(1024);
        HEAPU8.set(new TextEncoder().encode(url), 0);
        HEAPU8.set(new TextEncoder().encode('th09'), 512);
        window.__eaglerNetplayLanActive = true;
        if (!connect(0, 512, seat, 2, retry ? 4 : 0)) throw Error(__eaglerPeerTransport.error);
        window.state = __eaglerPeerTransport;
        window.other = 1 - seat;
        window.peer = () => state.peers.get(other);
        window.publish = sequence => {
          HEAPU8.set([sequence, seat], 640);
          return sequence === 2 ? send_to(other, 640, 2) : send(640, 2, 1);
        };
      }, {url, seat, retry});
    }
    if (udp) {
      await until(() => peers.every(peer => peer.exitCode !== null || peer.signalCode !== null),
        'native UDP peers did not finish');
      assert.deepEqual(peers.map(peer => peer.exitCode), [0, 0]);
      assert.ok(log.includes('ROUTE room=' + room + ' run=1 mode=native-udp'));
      console.log(JSON.stringify({room, nativeSeat, route:'native-udp', path:'direct'}));
      return;
    }
    const [echo] = peers;
    const page = pages[0];
    const remote = pages[1] ?? page;
    const wait = (target, check) => target.waitForFunction(check, undefined, {timeout:15000});
    const receive = async (target, sequence, sender) => {
      await wait(target, () => state.received.length > 0);
      assert.deepEqual(await target.evaluate(() => [...state.received.shift()]), [sequence, sender]);
    };
    for (const target of pages)
      await wait(target, () => is_open() && state.route === 'rtc' && peer()?.pc.connectionState === 'connected');
    assert.equal(await page.evaluate(() => publish(1)), 1);
    await receive(remote, 1, nativeSeat ?? 0);
    await page.evaluate(() => {
      window.first = peer().pc;
      window.oldSignal = state.signal;
      // Send in the close event itself. A slow test driver must not turn
      // the outage check into a send after automatic signal reconnection.
      oldSignal.addEventListener('close', () => {
        window.sentDuringOutage = state.signal?.readyState !== WebSocket.OPEN && publish(2);
      }, {once:true});
      oldSignal.close();
    });
    await wait(page, () => window.sentDuringOutage !== undefined);
    assert.equal(await page.evaluate(() => sentDuringOutage), 1);
    await receive(remote, 2, nativeSeat ?? 0);
    await wait(page, () => state.signal !== oldSignal && state.signal?.readyState === WebSocket.OPEN);
    assert.ok(await page.evaluate(() => first === peer().pc && !state.disconnected));
    if (echo) {
      await wait(page, () => state.rtcReplaceCapable);
      await page.evaluate(retry => {
        // Keep both signaling sockets open, but withhold the first replacement's
        // SDP and ICE from the browser so that the real relay timer expires.
        window.withheld = 0;
        if (retry) {
          const receive = state.signal.onmessage;
          state.signal.onmessage = event => {
            const packet = JSON.parse(event.data);
            if (packet.type === 'signal' && packet.generation === 1) ++withheld;
            else receive(event);
          };
        }
        peer().inputDc.close();
      }, retry);
      await page.waitForFunction(generation => state.rtcGeneration === generation &&
        !state.rtcReplacing && is_open() && peer().pc !== first, retry ? 2 : 1, {timeout:retry ? 35000 : 15000});
      if (retry) assert.ok(await page.evaluate(() => withheld > 0 && !state.disconnected));
    } else {
      await page.evaluate(() => {
        window.iceId = () => first.localDescription.sdp.match(/^a=ice-ufrag:(.+)$/m)[1];
        window.initialIce = iceId();
        return state.restartPeerIce(other);
      });
      await wait(page, () => first.signalingState === 'stable' && first.connectionState === 'connected' &&
        peer().pc === first && initialIce !== iceId());
    }
    assert.equal(await page.evaluate(() => state.route === 'rtc' && publish(3)), 1);
    await receive(remote, 3, nativeSeat ?? 0);
    if (echo) {
      const exit = once(echo, 'exit', {signal:AbortSignal.timeout(5000)});
      assert.equal(await page.evaluate(() => publish(4)), 1);
      const [code] = await exit;
      assert.equal(code, 0);
      assert.ok(log.includes('RTC REPLACE room=' + room + ' run=1 generation=1'));
      if (retry) assert.ok(log.includes('RTC REPLACE room=' + room + ' run=1 generation=2'));
    } else {
      assert.equal(await remote.evaluate(() => publish(4)), 1);
      await receive(page, 4, 1);
    }
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({room, nativeSeat, signalReconnect:true, sameRun:true,
      recovery:retry ? 'replacement retry' : echo ? 'replacement' : 'ICE restart'}));
  } catch (error) {
    console.error(log);
    for (const page of pages) console.error(await page.evaluate(() => ({
      error:window.state?.error, failed:window.state?.failed, disconnected:window.state?.disconnected,
      route:window.state?.route, generation:window.state?.rtcGeneration,
      pc:window.peer?.()?.pc.connectionState, received:window.state?.received?.length,
    })).catch(String));
    throw error;
  } finally {
    for (const page of pages) await page.close();
    for (const peer of peers) if (peer.exitCode === null) peer.kill();
    for (const {ws} of clients) ws.close();
  }
}

try {
  const address = /listening (ws:\/\/127\.0\.0\.1:\d+)/;
  await until(() => address.test(log), 'local Relay did not start');
  const origin = address.exec(log)[1];
  await run(origin, 'both');
  if (!udpOnly) {
    await run(origin);
    await run(origin, 0);
    await run(origin, 1);
    await run(origin, 0, true);
    await run(origin, 1, true);
  }
} finally {
  relay.kill();
  await browser?.close();
}
