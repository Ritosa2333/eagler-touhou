import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {test} from 'node:test';
import {runInNewContext} from 'node:vm';
import {runtimeShell, lan} from '../../input/runtime-shell.cjs';

for (const game of ['th06', 'th07']) {
  test(`${game} enables reliable repair for LAN players and respects explicit overrides`, async () => {
    const path = resolve(import.meta.dirname, '../../../ports', game, 'resources/shell.html');
    const shell = readFileSync(path, 'utf8');
    // Run the actual option validation and installation without fetching game data.
    const profile = shell.indexOf('function resolveNetplayPerformanceProfile(');
    const start = profile < 0 ? shell.indexOf('const installMusic =') : profile;
    const end = shell.indexOf('const walk =', start);
    assert.ok(start >= 0 && end > start, path);
    const Module = {};
    const install = runInNewContext(shell.slice(start, end) + '\ninstallMusic', {
      Module, launched: false, clearMusic() {}, failedMusicResources: new Set(),
    }, {filename: path});
    const lan = {netplayMode: 'lan', netplayUrl: 'ws://localhost/', netplayPlayer: 0,
      netplayPlayerCount: 2, netplaySeed: 123, netplayDifficulty: 1,
      netplayLoadouts: [{character: 0, shot: 0}, {character: 1, shot: 1}]};
    const repair = async options => {
      await install({music: 'none', resources: [], options});
      return Module.eaglerOptions.netplayReliableInputRepair;
    };
    assert.equal(await repair({}), false);
    assert.equal(await repair(lan), true);
    assert.equal(await repair({...lan, netplaySpectator: true}), false);
    assert.equal(await repair({...lan, replayViewer: true}), false);
    assert.equal(await repair({...lan, netplayReliableInputRepair: false}), false);
    await assert.rejects(repair({...lan, netplayReliableInputRepair: 'false'}), /invalid/i);
  });

  test(`${game} reports input waits only on transitions in the current player launch`, async () => {
    const {context, window, Module, configure, send, events} = runtimeShell(game);
    await configure(lan);
    const waits = () => events.filter(row => row.event === 'runtime-info' && 'netplayInputWaiting' in row)
      .map(row => [row.launchSerial, row.netplayInputWaiting]);
    Module.eaglerInputWaiting(true);
    await send('launch', {launchSerial: 11});
    Module.eaglerInputWaiting(false);
    Module.eaglerInputWaiting(true);
    Module.eaglerInputWaiting(true);
    Module.eaglerInputWaiting(false);
    Module.eaglerInputWaiting(true);
    window.dispatchEvent(new Event('pagehide'));
    assert.deepEqual(waits(), [[11, true], [11, false], [11, true], [11, false]]);

    Module._eagler_room_return = () => Module.eaglerInputWaiting(false);
    Module._eagler_room_preview_ready = () => true;
    Module._eagler_room_preview_report_launch_frame = () => {};
    await send('return-room');
    Module.eaglerInputWaiting(true);
    await send('launch', {launchSerial: 12});
    context.__eaglerPeerTransport = {disconnected: false, isRecovering: () => true};
    Module.eaglerInputWaiting(true);
    assert.deepEqual(waits().slice(4), [[12, true]]);
    context.__eaglerPeerTransport.disconnected = true;
    Module.eaglerInputWaiting(true);
    Module.eaglerInputWaiting(true);
    assert.deepEqual(waits().slice(4), [[12, true], [12, false]]);
    await send('return-room');
  });

  test(`${game} never offers a team exit in solo, spectator or replay mode`, async () => {
    for (const options of [{}, {...lan, netplaySpectator: true}, {...lan, replayViewer: true}]) {
      const {Module, configure, send, events} = runtimeShell(game);
      await configure(options);
      await send('launch', {launchSerial: 13});
      Module.eaglerInputWaiting(true);
      assert.ok(!events.some(row => 'netplayInputWaiting' in row));
    }
  });
}
