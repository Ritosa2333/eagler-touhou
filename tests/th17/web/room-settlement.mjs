// Drive both local result menus in a release build, without a forced game over.
import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';

export async function checkSettlement(page, frames) {
  const players = frames.slice(0, 2);
  const read = () => Promise.all(players.map(frame => frame.evaluate(() => {
    const i = Module._th17_room_status() >>> 2, status = Module.HEAPU32;
    return {
      phase:Module._th17_phase(), tick:Module._th17_frame(),
      stage:status[i+3], score:status[i+11], ghosts:status[i+43],
      frame:__eaglerNetplayLanFrame, confirmed:__eaglerNetplayLanConfirmed,
      active:__eaglerNetplayLanActive, failed:globalThis.__eaglerNetplayFailed,
      error:document.getElementById('error')?.textContent,
    };
  })));
  const until = async (label, check, timeout = 30000) => {
    const end = Date.now() + timeout;
    let state;
    do {
      state = await read();
      assert(state.every(p => !p.error && !p.failed), JSON.stringify(state));
      if (check(state)) return state;
      await delay(200);
    } while (Date.now() < end);
    assert.fail(label + ' timed out ' + JSON.stringify(state));
  };
  const results = state => state.every(p => p.phase === 2 && p.ghosts === 3 &&
    p.frame > 0 && p.frame === p.confirmed);
  const end = await until('Both pilots retired', results, 900000);
  const [host, guest] = end;
  assert.equal(host.stage, guest.stage);
  assert.equal(host.score, guest.score);
  assert.equal(host.frame, guest.frame);
  // Menu ticks must advance after the last shared input. An early autosave
  // or the pre-retirement Game Over frame alone does not prove this.
  const menu = await until('Independent menus', state =>
    results(state) && state.every((p,i) => p.tick >= end[i].tick + 25));
  assert(menu.every(p => p.frame === host.frame));
  const returned = () => page.evaluate(() => events.filter(e =>
    e.event === 'room-menu' && e.launchSerial === 1 && e.epoch <= 2).map(e => e.epoch));
  const replay = async actor => players[actor].evaluate(({actor, frame}) => {
    for (const file of FS.readdir('/save/replay')) {
      if (file !== 'th17mp_0'+(actor+2)+'.rpy') continue;
      const data = FS.readFile('/save/replay/'+file);
      if (data.length < 40 || data[20] !== 2 || data[21] !== actor ||
          new DataView(data.buffer,data.byteOffset).getUint32(32,true) !== frame) continue;
      const ptr = Module._malloc(data.length);
      try {
        Module.HEAPU8.set(data,ptr);
        if (Module._th17_mp_replay_validate(ptr,data.length)) return {file, bytes:data.length};
      } finally { Module._free(ptr); }
    }
  }, {actor, frame:host.frame});
  const directionTicks = [];
  const finish = async actor => {
    const waitTicks = async count => {
      const start = (await read())[actor].tick;
      await players[actor].waitForFunction(target => !__eaglerNetplayLanActive ||
        Module._th17_frame() >= target, {timeout:30000}, start + count);
    };
    const tap = async code => {
      const keyCode = {ArrowDown:40,ArrowUp:38,Escape:27,KeyZ:90,KeyX:88,KeyR:82}[code];
      const key = code.startsWith('Key') ? code.slice(-1).toLowerCase() : code;
      // Keep the press and release in this page. Reading both frames over
      // the debugger while holding a direction can trigger the 26-tick repeat.
      const held = await page.evaluate(async ({actor,fields}) => {
        const runtime = document.querySelector('#p'+actor).contentWindow;
        await rpc(actor,'keyboard',{...fields,down:true});
        const start = runtime.Module._th17_frame(), deadline = performance.now() + 30000;
        try {
          while (runtime.__eaglerNetplayLanActive && runtime.Module._th17_frame() < start + 2) {
            if (performance.now() > deadline) throw Error('No result menu ticks for '+fields.code);
            await new Promise(requestAnimationFrame);
          }
          return runtime.Module._th17_frame() - start;
        } finally {
          await rpc(actor,'keyboard',{...fields,down:false});
        }
      }, {actor,fields:{code,key,keyCode,location:0}});
      if (code.startsWith('Arrow')) {
        assert(held >= 2 && held < 26, 'Unexpected menu key duration '+held);
        directionTicks.push(held);
      }
      await waitTicks(2);
    };
    // Each player chooses a distinct slot beyond the automatic save.
    // The idle run scores below the initial ranking table.
    await tap('ArrowDown');
    await tap('KeyZ');
    await waitTicks(32);
    for (let n = 0; n <= actor; ++n) await tap('ArrowDown');
    await tap('KeyZ');
    await waitTicks(12);
    for (let n = 0; n < 9 && !await replay(actor); ++n) await tap('KeyZ');
    assert(await replay(actor), 'The selected replay slot must contain this seat and final frame');
    await waitTicks(12);
    await tap('KeyX');
    // Closing the slot picker must not restore continue or restart.
    await tap('KeyR');
    await waitTicks(15);
    const state = (await read())[actor];
    assert(results([state]) && state.frame === host.frame);
    // Escape requests item zero. In a retired room it must skip Continue.
    if (actor === 1) await tap('Escape');
    else {
      await tap('ArrowUp');
      await tap('KeyZ');
    }
    await page.waitForFunction(epoch => events.some(e => e.event === 'room-menu' &&
      e.epoch === epoch && e.launchSerial === 1), {timeout:60000}, actor+1);
  };
  assert.deepEqual(await returned(), []);
  await finish(1);
  assert.deepEqual(await returned(), [2]);
  const back = p => p.phase === 0 && !p.active;
  await until('Guest back at title', ([a,b]) => results([a]) && a.frame === host.frame && back(b));
  // A delayed peer departure must not dismiss the remaining result menu.
  // Leave both seats untouched until the guest has been back for 2.5 seconds.
  await delay(2500);
  const [remaining, departed] = await read();
  assert(results([remaining]) && remaining.frame === host.frame && back(departed));
  assert.deepEqual(await returned(), [2], 'Host returned without local input');
  const guestReplay = await replay(1);
  assert(guestReplay, 'Missing guest replay through the final shared frame');
  await finish(0);
  assert.deepEqual(await returned(), [2,1]);
  await until('Both back at title', state => state.every(back));
  const hostReplay = await replay(0);
  assert(hostReplay, 'Missing host replay through the final shared frame');
  return {stage:host.stage, score:host.score, frame:host.frame,
    confirmed:[host.confirmed,guest.confirmed], replays:[hostReplay,guestReplay],
    gameOver:true, guestExitedFirst:true, independentMenuWaitMs:2500, directionTicks, returnedToRoom:true};
}
