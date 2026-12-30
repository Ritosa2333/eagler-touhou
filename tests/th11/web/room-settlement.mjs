// Optional ROOM_RUNTIME_SETTLEMENT exercise for the production TH11 room.
import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';

export async function checkSettlement(page, frames) {
  const players = frames.slice(0, 2);
  const read = () => Promise.all(players.map(frame => frame.evaluate(() => {
    const {core, multiplayer, saveRoot} = __th11Runtime;
    const state = multiplayer.status(), game = multiplayer.gameStatus();
    const scene = new Uint32Array(core.memory.buffer, core.th11_mp_scene_status(), 12);
    return {
      phase:game[3], stage:game[2], menuFrame:scene[3], menu:scene[10], completed:!!scene[11],
      frame:state[3], confirmed:state[4], recorded:game[5], retired:!!state[13],
      failure:__eaglerNetplayError || state[23],
      recordings:FS.readdir(saveRoot + '/replay').filter(name => name.endsWith('.rpy')),
    };
  })));
  const until = async (label, predicate, timeout = 30000) => {
    const end = Date.now() + timeout;
    let state;
    do {
      state = await read();
      assert.ok(state.every(p => !p.failure), JSON.stringify(state));
      if (predicate(state)) return state;
      await delay(250);
    } while (Date.now() < end);
    assert.fail(label + ' timed out ' + JSON.stringify(state));
  };
  const result = p => p.phase === 3 && p.retired && !p.completed && [14,18].includes(p.menu);
  const [host, guest] = await until('TH11 Game Over', state => state.every(result), 420000);
  assert.equal(host.stage, guest.stage);
  assert.equal(host.frame, guest.frame);
  for (const player of [host, guest]) {
    assert.ok(player.frame > 0 && player.confirmed !== 0xffffffff && player.confirmed >= player.frame - 1);
    assert.equal(player.recorded, player.frame);
    assert.equal(player.recordings.length, 1);
  }
  const recorded = await Promise.all(players.map(frame => frame.evaluate(() => {
    const {multiplayer, saveRoot} = __th11Runtime;
    const directory = saveRoot + '/replay/';
    const name = FS.readdir(directory).find(file => file.endsWith('.rpy'));
    const info = multiplayer.inspect(FS.readFile(directory + name));
    return {seat:info.recordedPlayer, players:info.playerCount, frames:info.frameCount, completed:info.completed};
  })));
  for (const [seat, replay] of recorded.entries())
    assert.deepEqual(replay, {seat, players:2, frames:host.frame, completed:false});
  const press = async (actor, key = 'z') => {
    const code = 'Key' + key.toUpperCase(), keyCode = key.toUpperCase().charCodeAt(0);
    for (const down of [true, false]) {
      await page.evaluate(({actor, input}) => rpc(actor, 'keyboard', input),
        {actor, input:{code, key, keyCode, location:0, down}});
      await delay(400);
    }
  };
  const returns = () => page.evaluate(() => events.filter(e =>
    e.event === 'room-menu' && e.launchSerial === 1 && e.epoch <= 2).map(e => e.epoch));
  assert.deepEqual(await returns(), []);
  for (const actor of [1,0]) {
    // If the score qualifies, a blank eight-letter name ends on OK after
    // eight characters. Existing names already have OK selected.
    for (let i = 0; i < 9 && (await read())[actor].menu === 18; ++i) await press(actor);
    await until('TH11 local result menu', state => state[actor].menu === 14);
    if (actor === 1) {
      // A guest can choose the replay row on its own result screen. Hold
      // each stick until a local menu tick consumes it, then return to neutral.
      for (const mode of [2, 3]) {
        await players[actor].evaluate(async mode => {
          const {core} = __th11Runtime;
          const frame = () => new Uint32Array(core.memory.buffer, core.th11_mp_scene_status(), 12)[3];
          const start = frame(), deadline = performance.now() + 5000;
          core.sdl_touch_options(1, 0, 1.5);
          core.sdl_touch_mode(mode);
          core.sdl_touch_controls(0, 0, 0, 0, 0, 32767);
          try {
            while (frame() === start) {
              if (performance.now() > deadline) throw Error('TH11 guest result menu stopped');
              await new Promise(resolve => requestAnimationFrame(resolve));
            }
          } finally {
            core.sdl_touch_controls(0, 0, 0, 0, 0, 0);
            core.sdl_touch_options(0, 0, 1.5);
          }
        }, mode);
        await press(actor);
        const [, menu] = await until('TH11 guest replay row', ([, b]) => b.menu === 16 || b.phase === 0);
        assert.equal(menu.menu, 16, 'guest stick mode ' + mode + ' should select replay');
        // The replay list ignores cancel during its first ten local ticks.
        await until('TH11 replay list ready', ([, b]) => b.menu === 16 && b.menuFrame >= menu.menuFrame + 10);
        await press(actor, 'x');
        await until('TH11 leave replay slots', ([, b]) => b.menu === 14);
        await press(actor, 'x');
      }
      assert.deepEqual(await returns(), []);
    }
    await press(actor);
    await page.waitForFunction(epoch => events.some(e =>
      e.event === 'room-menu' && e.launchSerial === 1 && e.epoch === epoch),
      {timeout:30000}, actor + 1);
    assert.deepEqual(await returns(), actor ? [2] : [2, 1]);
    const [retained] = await until('TH11 retained menu', ([a,b]) => b.phase === 0 && (actor ? result(a) : a.phase === 0));
    if (actor === 1) {
      // A peer leaving may deliver a delayed disconnect after the guest has
      // already returned. Keep the host idle through that interval.
      await delay(2500);
      const [idle] = await read();
      assert.deepEqual(await returns(), [2]);
      assert.ok(result(idle) && !idle.failure, JSON.stringify(idle));
      assert.equal(idle.menu, retained.menu);
      assert.equal(idle.frame, host.frame);
    }
  }
  return {stage:host.stage, frame:host.frame, confirmed:[host.confirmed, guest.confirmed],
    recorded:recorded.map(replay => replay.frames), gameOver:true, guestExitedFirst:true, returnedToRoom:true};
}
