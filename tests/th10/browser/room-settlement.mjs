// Optional real-room settlement. Only keyboard input drives the game.
import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';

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
  const confirm = async actors => {
    for (const down of [true, false]) {
      await page.evaluate(({actors, down}) => Promise.all(actors.map(actor =>
        rpc(actor, 'keyboard', {code:'KeyZ', key:'z', keyCode:90, location:0, down}))),
      {actors, down});
      await delay(300);
    }
  };
  const [host, guest] = await until('Game Over', state =>
    state.every(p => p.screen === 7 && p.lives < 0 && p.results === 6 &&
      !p.active && p.frame > 0 && p.confirmed >= p.frame), 300000);
  assert.equal(host.stage, guest.stage);
  assert.equal(host.frame, guest.frame);
  // Results::update_results ignores the first ten ticks at Game Over.
  await delay(1000);
  await confirm([0, 1]);
  const exitSelected = p => p.results === 8 && p.selected === 2;
  await until('both result menus', state => state.every(exitSelected));
  const returned = () => page.evaluate(() => events.filter(e =>
    e.event === 'room-menu' && e.launchSerial === 1 && e.epoch <= 2).map(e => e.epoch));
  const awaitReturn = epoch => page.waitForFunction(epoch => events.some(e =>
    e.event === 'room-menu' && e.launchSerial === 1 && e.epoch === epoch), {timeout:30000}, epoch);
  assert.deepEqual(await returned(), []);
  await confirm([1]);
  await awaitReturn(2);
  assert.deepEqual(await returned(), [2]);
  await until('guest back at title', ([a,b]) => exitSelected(a) && b.screen === 4);
  await confirm([0]);
  await awaitReturn(1);
  assert.deepEqual(await returned(), [2, 1]);
  await until('host back at title', state => state.every(p => p.screen === 4));
  return {stage:host.stage, frame:host.frame, confirmed:[host.confirmed, guest.confirmed],
    gameOver:true, guestExitedFirst:true, returnedToRoom:true};
}
