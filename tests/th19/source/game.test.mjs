// Build the game objects once. Supply TH19_TEST_ARCHIVE to include the retail
// ANM and ECL samples, read in memory by the game's normal archive reader.
import {after, before, test} from 'node:test';
import {execFileSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {tmpdir} from 'node:os';

const root = resolve(import.meta.dirname, '../../..');
const game = join(root, 'ports/th19/web/cpp/game');
const archive = process.env.TH19_TEST_ARCHIVE;
const compiler = process.env.CXX || 'g++';
const flags = ['-std=c++17', '-UNDEBUG', '-ffp-contract=off', '-I' + game,
  '-I' + join(root, 'common/include'), '-I' + join(root, 'ports/th19/portable/input')];
const options = {stdio:'inherit', windowsHide:true};
const sources = ['AnmResource', 'AnmVm', 'EclProgram', 'EclVm', 'GameObject', 'GameWorld',
  'Archive', 'Lzss', 'ResourceCrypt'];
const objects = [];
const work = mkdtempSync(join(tmpdir(), 'th19-game-'));
before(() => {
  for (const name of sources) {
    const object = join(work, name + '.o');
    execFileSync(compiler, [...flags, '-c', join(game, name + '.cpp'), '-o', object], options);
    objects.push(object);
  }
});
after(() => rmSync(work, {recursive:true, force:true}));

function check(name, args = [], input = '') {
  const executable = join(work, process.platform === 'win32' ? name + '.exe' : name);
  execFileSync(compiler, [...flags, join(import.meta.dirname, name + '.cpp'), ...objects, '-o', executable], options);
  execFileSync(executable, args, {...options, stdio:['pipe', 'inherit', 'inherit'], input, cwd:work});
}

test('anm-native-random', () => {
  const fixture = JSON.parse(readFileSync(new URL('fixtures/native-primitives.json', import.meta.url)));
  const rows = fixture.randomFloats.map(v => [v.state, v.scale, +v.signed, v.output.state, v.output.bits].join(' '));
  check('anm-native-random', [], rows.join('\n') + '\n');
});
for (const name of ['anm-lifetime', 'enemy-orbit', 'enoko-cancel', 'network-touch', 'world-limits']) {
  test(name, () => check(name));
}
test('tsukasa-strengthening', () => check('tsukasa-strengthening', archive ? [resolve(archive)] : []));
if (archive) {
  for (const name of ['character-grid-anm', 'charge-cancel-ecl', 'spirit-splash-damage', 'orin-rank', 'orin-revival']) {
    test(name, () => check(name, [resolve(archive)]));
  }
}
