import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {runInNewContext} from 'node:vm';
import {runNativeCpp} from '../../launcher/tests/support/native-cpp.mjs';

const python = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
const suite = fileURLToPath(new URL('./cooperative-rules.py', import.meta.url));
const core = fileURLToPath(new URL('./cooperative-core.py', import.meta.url));
for (const game of ['th06', 'th07']) {
  test(`${game} enables reliable repair for LAN players and respects explicit overrides`, async () => {
    const path = resolve(import.meta.dirname, '../../ports', game, 'resources/shell.html');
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
  test(`${game} cooperative protocol, prediction, input lanes and confirmed effects`, () => {
    execFileSync(python, ['-B', core, game, '--mode', 'portable'], {windowsHide: true, stdio: 'inherit'});
  });
  const extra = game === 'th07' ? ', shared borders and practice stock deductions' : '';
  test(`${game} cooperative transfers, pickups, death and recovery${extra}`, async () => {
    const source = execFileSync(python, ['-B', suite, game, '--print-source'], {windowsHide: true});
    await runNativeCpp(source, {includes: [resolve(import.meta.dirname, '../../common/include')]});
  });
}
