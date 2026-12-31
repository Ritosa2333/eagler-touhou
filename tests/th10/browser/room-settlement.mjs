// Optional real-room settlement. Only keyboard input drives the game.
import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';

export const nextSeed = 5678;

const guestRecording = frame => frame.evaluate(async () => {
  const {command, core} = window.__th10Runtime;
  const {bytes} = await command({command:'read', path:'replay/th10_01.rpyx'});
  const data = Uint8Array.from(bytes);
  const pointer = core.files_allocate(data.length);
  if (!pointer) throw Error('Replay allocation failed');
  try {
    new Uint8Array(core.memory.buffer, pointer, data.length).set(data);
    if (!core.multiplayer_replay_validate(pointer, data.length)) throw Error('Invalid guest replay');
  } finally {
    core.files_free(pointer);
  }
  // InputReplay v1 records the seat and frame count in its 40-byte header.
  // TH10's description starts with the format version and the room seed.
  const view = new DataView(data.buffer);
  return {player:data[21], frames:view.getUint32(32, true), seed:view.getUint32(44, true),
    digest:Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', data)))};
});

export async function checkNextRecording(_page, frames, settlement) {
  for (const actor of [0, 2]) {
    const state = await frames[actor].evaluate(() => {
      const {core, app} = window.__th10Runtime;
      const tape = new Uint32Array(core.memory.buffer, core.multiplayer_replay_status(app), 13);
      const net = new Int32Array(core.memory.buffer, core.multiplayer_netplay_status(app), 11);
      return {recording:tape[1], playing:tape[2], frames:tape[3], confirmed:net[4]};
    });
    assert.equal(state.recording, 1);
    assert.equal(state.playing, 0);
    assert(state.frames > 0 && state.frames <= state.confirmed + 1,
      'the new recording contains only confirmed frames from the second game');
  }
  assert.deepEqual(await guestRecording(frames[1]), settlement.guestReplay,
    'the guest kept the first replay when switching to spectator');
}

export async function checkSettlement(page, frames) {
  const players = frames.slice(0, 2);
  const read = () => Promise.all(players.map(frame => frame.evaluate(() => {
    const {core} = __th10Runtime;
    const status = new Int32Array(core.memory.buffer, core.sdl_game_status(), 14);
    return {
      screen:status[0], stage:status[1], error:status[2], lives:status[3],
      results:status[10], selected:status[11], frame:__eaglerNetplayLanFrame,
      confirmed:__eaglerNetplayLanConfirmed, failed:__eaglerNetplayFailed,
      active:__eaglerNetplayLanActive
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
  const press = async (actors, code = 'KeyZ', key = 'z', keyCode = 90) => {
    for (const down of [true, false]) {
      await page.evaluate(({actors, input}) => Promise.all(actors.map(actor =>
        rpc(actor, 'keyboard', input))), {actors, input:{code, key, keyCode, location:0, down}});
      await delay(down && code === 'ArrowUp' ? 135 : 300);
    }
  };
  const [host, guest] = await until('Game Over', state =>
    state.every(p => p.screen === 7 && p.lives < 0 && p.results === 6 &&
      !p.active && p.frame > 0 && p.confirmed >= p.frame), 300000);
  assert.equal(host.stage, guest.stage);
  assert.equal(host.frame, guest.frame);
  // Results::update_results ignores the first ten ticks at Game Over.
  await delay(1000);
  await press([0, 1]);
  const exitSelected = p => p.results === 8 && p.selected === 2;
  await until('both result menus', state => state.every(exitSelected));
  // Only the guest saves. The host must stay on its own result menu even
  // while the other player enters a name and backs out of the slot list.
  const guestMenu = (label, check) => until(label, ([a, b]) => exitSelected(a) && check(b));
  const firstSlot = p => p.results === 10 && p.selected === 0;
  await press([1], 'ArrowUp', 'ArrowUp', 38);
  await guestMenu('Save Replay', p => p.results === 8 && p.selected === 1);
  await press([1]);
  await guestMenu('first slot', firstSlot);
  // Both slot selection and name entry ignore input for ten ticks.
  await delay(800);
  await press([1]);
  await guestMenu('name entry', p => p.results === 11);
  await delay(800);
  // After eight characters the game moves the cursor to End.
  for (let i = 0; i < 9 && (await read())[1].results === 11; i++) await press([1]);
  await guestMenu('saved replay', firstSlot);
  const guestReplay = await guestRecording(players[1]);
  assert.equal(guestReplay.player, 1);
  assert.equal(guestReplay.frames, guest.frame + 1);
  assert.equal(guestReplay.seed, 1234);
  await delay(800);
  await press([1], 'KeyX', 'x', 88);
  await guestMenu('leave slot list', p => p.results === 8 && p.selected === 1);
  await press([1], 'KeyX', 'x', 88);
  await guestMenu('guest exit selected', exitSelected);
  const returned = () => page.evaluate(() => events.filter(e =>
    e.event === 'room-menu' && e.launchSerial === 1 && e.epoch <= 2).map(e => e.epoch));
  const awaitReturn = epoch => page.waitForFunction(epoch => events.some(e =>
    e.event === 'room-menu' && e.launchSerial === 1 && e.epoch === epoch), {timeout:30000}, epoch);
  assert.deepEqual(await returned(), []);
  await press([1]);
  await awaitReturn(2);
  assert.deepEqual(await returned(), [2]);
  await until('guest back at title', ([a,b]) => exitSelected(a) && b.screen === 4);
  await press([0]);
  await awaitReturn(1);
  assert.deepEqual(await returned(), [2, 1]);
  await until('host back at title', state => state.every(p => p.screen === 4));
  return {stage:host.stage, frame:host.frame, confirmed:[host.confirmed, guest.confirmed],
    guestReplay, gameOver:true, guestExitedFirst:true, returnedToRoom:true};
}
