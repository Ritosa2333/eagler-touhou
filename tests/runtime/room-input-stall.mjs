// Optional end of launcher/tests/browser/test-room-runtime-retention.mjs.
// Run with ROOM_RUNTIME_STALL=1 and the same local runtime and DATA inputs.
import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';

async function transferHud(frame, client, send, run) {
  const offer = await send(client, {type:'prepare-room-handoff', owner:'game', serial:run},
    row => row.type === 'room-handoff-ready');
  const url = new URL(client.url);
  url.searchParams.set('intent', 'handoff');
  const {roomInstance, startSerial} = client.retentionRoom;
  assert.ok(roomInstance && startSerial === run);
  url.searchParams.set('roomInstance', roomInstance);
  await frame.evaluate(({url, ticket, run}) => new Promise((resolve, reject) => {
    const socket = window.__eaglerRoomHud.openRoomSocket(url, run);
    // Drop the first explicit exit on the real connection. Let the test
    // check both peers before a retry can race it on a slow browser.
    const send = socket.send;
    const attempts = [];
    const gate = window.stallRoom = {attempts, blocked:true, restore() { socket.send = send; }};
    socket.send = function (data) {
      const row = JSON.parse(data);
      if (row.type === 'run-abandon') {
        attempts.push(row.id);
        if (gate.blocked) return;
      }
      send.call(this, data);
    };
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

// Read the composited picture, not the transient WebGL drawing buffer. The
// top and bottom strips contain independent HUD controls even if the entire
// game surface goes black.
async function gamePictures(page, players) {
  const png = await page.screenshot({encoding:'base64'});
  return page.evaluate(async ({png, actors}) => {
    const shot = new Image();
    shot.src = 'data:image/png;base64,' + png;
    await shot.decode();
    const sample = document.createElement('canvas');
    sample.width = 64;
    sample.height = 32;
    const ctx = sample.getContext('2d', {willReadFrequently:true});
    const scale = shot.width / innerWidth;
    return actors.map(actor => {
      const host = document.querySelector('#p' + actor);
      const box = host.getBoundingClientRect();
      const game = host.contentDocument.querySelector('canvas').getBoundingClientRect();
      ctx.drawImage(shot, (box.x + game.x + game.width / 10) * scale,
        (box.y + game.y + game.height / 4) * scale, game.width * .8 * scale,
        game.height * .5 * scale, 0, 0, sample.width, sample.height);
      return ctx.getImageData(0, 0, sample.width, sample.height).data.some((value, i) => i % 4 !== 3 && value > 0);
    });
  }, {png, actors:players.map(p => p.actor)});
}

export async function exerciseRoomStall({page, players, send, run}) {
  const both = (action, argument) => Promise.all(players.map(({frame}) => frame.evaluate(action, argument)));
  await Promise.all(players.map(({frame, client}) => transferHud(frame, client, send, run)));
  // Keep RTC and lobby traffic live. Drop gameplay packets immediately before
  // entering Wasm so both games have to repair the original captured inputs.
  await both(() => {
    const peer = window.__eaglerPeerTransport;
    if (peer?.route !== 'rtc') throw Error('This exercise needs a live RTC room');
    if (!window.__eaglerRoomHud?.canWaitForPeer) throw Error('Room handoff did not grant input waiting');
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
  const assertVisible = async () => {
    const visible = await gamePictures(page, players);
    assert.deepEqual(visible, players.map(() => true), 'waiting HUD lost the last game picture');
  };
  async function stall() {
    // A scene transition can legitimately fade to black. Retry later if
    // either side entered the stall without a visible game picture.
    let frozen;
    for (let attempt = 0; ; ++attempt) {
      await both(() => { window.stallGate.blocked = true; });
      await delay(1200);
      frozen = await state();
      if ((await gamePictures(page, players)).every(Boolean)) break;
      assert.ok(attempt < 4, 'could not find a visible scene for the stall');
      await both(() => { window.stallGate.blocked = false; });
      await delay(1300);
    }
    // Cross the 15-second confirmed-input deadline while remaining in play.
    await delay(16000);
    const waiting = await state();
    waiting.forEach(({frame, dropped}, i) => {
      assert.ok(Number.isSafeInteger(frame) && frame > 0 && frame === frozen[i].frame, 'confirmed frame changed');
      assert.ok(dropped > frozen[i].dropped, 'no retry observed during the stall');
    });
    await assertVisible();
    return waiting;
  }
  const {frame, actor, launchSerial} = players[0];
  const sendTouch = async (type, x = 454, y = 49) => {
    const point = await frame.evaluate(({x, y}) => {
      const rect = document.querySelector('canvas').getBoundingClientRect();
      return {x:(rect.left + x * rect.width / 640) / innerWidth,
              y:(rect.top + y * rect.height / 480) / innerHeight};
    }, {x, y});
    return page.evaluate(({actor, point, type}) => {
      if (type === 'touch-cancel') return rpc(actor, 'touch-cancel');
      if (type === 'cancel') return rpc(actor, 'touch-cancel', {id:14});
      return rpc(actor, 'direct-touch', {...point, type, id:14});
    }, {actor, point, type});
  };
  async function tap(x, y) {
    await sendTouch('down',x,y);
    await delay(200);
    await sendTouch('up',x,y);
  }
  async function prompt(open) {
    await frame.waitForFunction(expected => (Module._eagler_room_hud_input() === 3) === expected,
      {timeout:5000}, open);
    assert.deepEqual(await frame.evaluate(() => window.stallRoom.attempts), [],
      'an unanswered or cancelled prompt tried to end the run');
    await state();
  }
  try {
    const waiting = await stall();
    await tap();
    await prompt(true);
    await both(() => { window.stallGate.blocked = false; });
    await Promise.all(players.map(({frame}, i) => frame.waitForFunction(
      last => window.__eaglerNetplayLanConfirmed > last + 30, {timeout:15000}, waiting[i].frame)));
    await prompt(false);
    const resumed = await state();
    const leaving = await stall();
    async function cancelPress(cancel, x, y) {
      await sendTouch('down',x,y);
      await delay(200);
      await sendTouch(cancel,x,y);
      await delay(400);
      await state();
      await assertVisible();
      assert.equal(await page.evaluate(({actor, launchSerial}) => events.some(e =>
        e.event === 'room-menu' && e.epoch === actor + 1 && e.launchSerial === launchSerial),
        {actor, launchSerial}), false, cancel + ' must not activate the exit button');
    }
    for (const cancel of ['touch-cancel', 'cancel']) {
      await cancelPress(cancel);
      await prompt(false);
    }
    await tap();
    await prompt(true);
    for (const cancel of ['touch-cancel', 'cancel']) {
      await cancelPress(cancel,400,264);
      // Clearing all input can also dismiss the prompt. Neither cancellation
      // path may activate the button that was under the finger.
      if (!await frame.evaluate(() => Module._eagler_room_hud_input() === 3)) {
        await prompt(false);
        await tap();
      }
      await prompt(true);
    }
    await tap(240,264);
    await prompt(false);
    await tap();
    await prompt(true);
    await tap(400,264);
    await frame.waitForFunction(() => window.stallRoom.attempts.length > 0, {timeout:5000});
    await state();
    await frame.evaluate(() => { window.stallRoom.blocked = false; });
    await page.waitForFunction(({actor, launchSerial}) => events.some(e => e.event === 'room-menu' &&
      e.epoch === actor + 1 && e.launchSerial === launchSerial), {timeout:15000}, {actor, launchSerial});
    const attempts = await frame.evaluate(() => window.stallRoom.attempts);
    assert.ok(attempts[0] && attempts.length >= 2 && new Set(attempts).size === 1,
      'abandon retry changed the decision');
    assert(await frame.evaluate(() => Module === retainedModule && document === retainedDocument &&
      (!window.__eaglerPeerTransport || window.__eaglerPeerTransport.closed)), 'touch did not return to the retained menu');
    return {waiting, resumed, leaving, touchExit:true, abandonAttempts:attempts.length};
  } finally {
    await both(() => {
      const {peer, receive} = window.stallGate;
      peer.receiveBinary = receive;
      delete window.stallGate;
      window.stallRoom.restore();
      delete window.stallRoom;
    });
  }
}
