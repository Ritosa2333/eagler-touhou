// Optional end of launcher/tests/browser/test-room-runtime-retention.mjs.
// Run with ROOM_RUNTIME_STALL=1 and the same local runtime and DATA inputs.
import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';

async function transferHud(frame, client, send, run) {
  const offer = await send(client, {type:'prepare-room-handoff', owner:'game', serial:run},
    row => row.type === 'room-handoff-ready');
  const url = new URL(client.url);
  url.searchParams.set('intent', 'handoff');
  await frame.evaluate(({url, ticket, run}) => new Promise((resolve, reject) => {
    const socket = window.__eaglerRoomHud.openRoomSocket(url, run);
    const timer = setTimeout(() => reject(Error('HUD handoff timeout')), 10000);
    socket.addEventListener('open', () => socket.send(JSON.stringify({type:'complete-room-handoff', ticket})));
    socket.addEventListener('message', function receive(event) {
      const row = JSON.parse(event.data);
      if (row.type !== 'room-handoff-result') return;
      clearTimeout(timer);
      socket.removeEventListener('message', receive);
      if (!row.ok || row.owner !== 'game' || row.serial !== run || !window.__eaglerRoomHud.active)
        reject(Error('Room HUD did not take ownership'));
      else resolve();
    });
  }), {url:url.href, ticket:offer.ticket, run});
}

export async function exerciseRoomStall({page, players, send, run}) {
  const both = (action, argument) => Promise.all(players.map(({frame}) => frame.evaluate(action, argument)));
  await Promise.all(players.map(({frame, client}) => transferHud(frame, client, send, run)));
  // Keep RTC and lobby traffic live. Drop gameplay packets immediately before
  // entering Wasm so both games have to repair the original captured inputs.
  await both(() => {
    const peer = window.__eaglerPeerTransport;
    if (peer?.route !== 'rtc') throw Error('This exercise needs a live RTC room');
    const receive = peer.receiveBinary;
    const gate = window.stallGate = {peer, dropped:0, blocked:false, receive};
    peer.receiveBinary = function (...args) {
      if (gate.blocked) { ++gate.dropped; return; }
      return receive.apply(this, args);
    };
  });
  const state = () => both(() => {
    const {peer, dropped} = window.stallGate;
    if (window.__eaglerPeerTransport !== peer || peer.closed || peer.failed ||
        !window.__eaglerRoomHud.active || Module !== retainedModule || document !== retainedDocument)
      throw Error('A stalled game lost its original room');
    return {frame:window.__eaglerNetplayLanConfirmed, dropped};
  });
  async function stall() {
    await both(() => { window.stallGate.blocked = true; });
    await delay(1200);
    const frozen = await state();
    // Cross the 15-second confirmed-input deadline while remaining in play.
    await delay(16000);
    const waiting = await state();
    waiting.forEach(({frame, dropped}, i) => {
      assert.ok(Number.isSafeInteger(frame) && frame > 0 && frame === frozen[i].frame, 'confirmed frame changed');
      assert.ok(dropped > frozen[i].dropped, 'no retry observed during the stall');
    });
    return waiting;
  }
  try {
    const waiting = await stall();
    await both(() => { window.stallGate.blocked = false; });
    await Promise.all(players.map(({frame}, i) => frame.waitForFunction(
      last => window.__eaglerNetplayLanConfirmed > last + 30, {timeout:15000}, waiting[i].frame)));
    const resumed = await state();
    const leaving = await stall();
    const {frame, actor, launchSerial} = players[0];
    // Project the center of the HUD exit button through the iframe's canvas.
    const point = await frame.evaluate(() => {
      const rect = document.querySelector('canvas').getBoundingClientRect();
      return {x:(rect.left + 454 * rect.width / 640) / innerWidth,
              y:(rect.top + 49 * rect.height / 480) / innerHeight};
    });
    const sendTouch = type => page.evaluate(({actor, point, type}) => type === 'touch-cancel'
      ? rpc(actor, 'touch-cancel')
      : rpc(actor, 'direct-touch', {...point, type, id:14}), {actor, point, type});
    for (const cancel of ['touch-cancel', 'cancel']) {
      await sendTouch('down');
      await delay(200);
      await sendTouch(cancel);
      await delay(400);
      await state();
      assert.equal(await page.evaluate(({actor, launchSerial}) => events.some(e =>
        e.event === 'room-menu' && e.epoch === actor + 1 && e.launchSerial === launchSerial),
        {actor, launchSerial}), false, cancel + ' must not activate the exit button');
    }
    await sendTouch('down');
    await delay(200);
    await sendTouch('up');
    await page.waitForFunction(({actor, launchSerial}) => events.some(e => e.event === 'room-menu' &&
      e.epoch === actor + 1 && e.launchSerial === launchSerial), {timeout:15000}, {actor, launchSerial});
    assert(await frame.evaluate(() => Module === retainedModule && document === retainedDocument &&
      (!window.__eaglerPeerTransport || window.__eaglerPeerTransport.closed)), 'touch did not return to the retained menu');
    return {waiting, resumed, leaving, touchExit:true};
  } finally {
    await both(() => {
      const {peer, receive} = window.stallGate;
      peer.receiveBinary = receive;
      delete window.stallGate;
    });
  }
}
