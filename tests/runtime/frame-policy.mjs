// Exercise one shared rule change without editing any checkout or connecting
// to a game service. Reuse the same title objects throughout the five checks.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';

const root = resolve(import.meta.dirname, '../..');
const compiler = process.env.CXX || 'g++';
const out = mkdtempSync(join(tmpdir(), 'eagler-frame-policy-'));
const common = 'common/core/netplay/';
const options = {cwd: root, stdio: 'inherit', windowsHide: true};
const core = readFileSync(join(root, common, 'NetplayCore.cpp'), 'utf8');
const current = 'if (confirmedOnly)';
const changed = 'if (confirmedOnly || core.Configuration().allowPrediction)';
const pc98 = ['01', '02', '03', '04'];
const games = [...pc98, '06', '07', '08', '09', '10', '11', '12', '13', '15', '17', '19', '128'];

let serial = 0;
function compile(file, flags = []) {
  const object = join(out, String(++serial) + '.o');
  execFileSync(compiler, ['-std=c++20', '-UNDEBUG', '-fno-exceptions', '-fno-rtti',
    '-DTH_NATIVE_PLATFORM=1', '-DTH_ENABLE_MULTIPLAYER_GAMEPLAY=1', '-Icommon/include',
    ...flags, '-c', file, '-o', object], options);
  return object;
}

function consumer(game) {
  const title = 'th' + game;
  const special = { '06': 'th06/src', '07': 'th07/src', '09': 'th09/web/cpp/multiplayer',
    '12': 'th12-mp/src/multiplayer', '19': 'th19/multiplayer', '128': 'th128-mp/transport' };
  const path = pc98.includes(game) ? 'common/families/pc98' : 'ports/' + (special[game] ?? title + '-mp/web/cpp/multiplayer');
  const flags = ['-I' + path, '-DFRAME_GAME=' + Number(game), '-DTH' + game + '_MULTIPLAYER=1'];
  const probe = 'tests/runtime/frame-policy.cpp';
  // T19N supplies its own input codec and links only the shared core.
  if (game === '19') return [probe, path + '/BattleInputs.cpp'].map(file => compile(file, flags));
  const files = [probe, common + 'NetplayProtocol.cpp'];
  if (game === '11') flags.push('-DTH11_DEVELOPMENT_HARNESS=0');
  if (pc98.includes(game) || game === '128') flags.push('-Icommon/tests/fixtures/include');
  else if (game === '09') files.push(path + '/RollbackSession.cpp');
  else if (game === '17') files.push(path + '/Session.cpp');
  else if (!['06', '07'].includes(game)) {
    files.push(path + '/NetplayRuntime.cpp', path + '/SessionSetup.cpp');
    if (game === '10') files.push(path + '/../game/ApplicationConfig.cpp');
    if (['11', '12', '15'].includes(game)) files.push(path + '/InputLanes.cpp');
  }
  return files.map(file => compile(file, flags));
}

function observe(objects, rule) {
  const program = join(out, process.platform === 'win32' ? 'probe.exe' : 'probe');
  execFileSync(compiler, [...objects, rule, '-o', program], options);
  const result = execFileSync(program, [], {cwd: out, encoding: 'utf8', windowsHide: true}).trim();
  assert.ok(result === 'advance' || result === 'wait', 'unexpected policy outcome: ' + result);
  return result;
}

const accepts = expected => actual => actual === expected;
const normal = accepts('advance');
const exactOnly = accepts('wait');

try {
  // A speculative frame now requires remote confirmation even with prediction
  // enabled. Abort on drift instead of accidentally testing the original twice.
  assert.equal(core.split(current).length, 2, 'locate exactly one confirmed-only gate');
  const source = join(out, 'NetplayCore.cpp');
  const original = compile(common + 'NetplayCore.cpp');
  writeFileSync(source, core.replace(current, changed));
  const strict = compile(source);
  writeFileSync(source, core);
  const restored = compile(source);
  const shared = ['FrameDriver', 'NetplaySession', 'SessionChannel', 'InputReplay', 'RollbackJournal']
    .map(name => compile(common + name + '.cpp'));
  shared.push(compile('common/platform/web/netplay/BrowserPeerTransport.cpp'));
  for (const game of games) {
    const objects = game === '19' ? consumer(game) : [...shared, ...consumer(game)];
    const before = observe(objects, original);
    const during = observe(objects, strict);
    const after = observe(objects, restored);
    assert.deepEqual([normal(before), normal(during), exactOnly(during), exactOnly(after), normal(after)],
      [true, false, true, false, true], 'th' + game + ' must follow both rule and criterion');
    console.log('th' + game, before, during, after);
  }
  assert.equal(readFileSync(join(root, common, 'NetplayCore.cpp'), 'utf8'), core);
} finally {
  rmSync(out, {recursive: true, force: true});
}
