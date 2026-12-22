import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync,
  symlinkSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import test from 'node:test';

function checkout(t) {
  const root = mkdtempSync(join(tmpdir(), 'mp-edit-'));
  t.after(() => rmSync(root, {recursive: true, force: true}));
  const repo = join(root, 'checkout'), work = join(root, '多人 源码');
  const normal = join(repo, 'ports/th128'), multiplayer = join(repo, 'ports/th128-mp');
  for (const path of ['tools/ports/mp.mjs', 'ports/th128/src', 'ports/th128/tools/build-runtime.mjs',
    'ports/th128/tools/sound-identity-library.js', 'ports/th128-mp/native', 'ports/th128-mp/tools/coop-source.mjs']) {
    cpSync(resolve(import.meta.dirname, '../..', path), join(repo, path), {recursive: true});
  }
  const patch = join(multiplayer, 'native/world-coop.patch');
  function run(command, dir = work, failure) {
    const result = spawnSync(process.execPath, ['tools/ports/mp.mjs', command, 'th128', '--work', dir],
      {cwd: repo, encoding: 'utf8', windowsHide: true});
    assert.equal(result.status, failure ? 1 : 0, result.stderr + result.stdout);
    if (failure) assert.match(result.stderr, failure);
    return result.stdout;
  }
  return {work, repo, normal, patch, run, root};
}

const cap = 'src/game/FreezeRules.hpp';
const angle = 'src/engine/Random.hpp';

test('ordinary files stay intact while editing and re-exporting a real MP header', t => {
  const {root, normal, work, patch, run} = checkout(t);
  const original = readFileSync(join(normal, cap)), initial = readFileSync(patch);
  run('edit');
  const file = join(work, cap);
  assert.match(readFileSync(file, 'utf8'), /PerfectFreezeCapRaw = 20000/);
  assert.deepEqual(readFileSync(join(work, angle)), readFileSync(join(normal, angle)));
  run('save');
  assert.deepEqual(readFileSync(patch), initial);
  const changed = readFileSync(file, 'utf8').replace('20000;', '19000;');
  writeFileSync(file, changed);
  run('edit');
  assert.equal(readFileSync(file, 'utf8'), changed);
  run('save');
  const saved = readFileSync(patch);
  assert.match(saved.toString(), /PerfectFreezeCapRaw = 19000/);
  const fresh = join(root, 'fresh');
  run('edit', fresh);
  assert.equal(readFileSync(join(fresh, cap), 'utf8'), changed);
  run('save', fresh);
  run('save');
  assert.deepEqual(readFileSync(patch), saved);
  writeFileSync(file, original);
  run('save');
  assert.doesNotMatch(readFileSync(patch, 'utf8'), /--- a\/src\/game\/FreezeRules\.hpp/);
  assert.deepEqual(readFileSync(join(normal, cap)), original);
});

test('a change to an inherited ordinary file never turns the old copy into an override', t => {
  const {work, normal, patch, run} = checkout(t);
  run('edit');
  const changed = join(work, cap), initial = readFileSync(patch);
  appendFileSync(changed, '\n// local edit\n');
  appendFileSync(join(normal, angle), '\n// ordinary update\n');
  for (const op of ['save', 'test', 'edit']) run(op, work, /单人.*变化/);
  assert.deepEqual(readFileSync(patch), initial);
  assert.match(readFileSync(changed, 'utf8'), /local edit/);
});

test('a second author cannot overwrite a newer patch', t => {
  const {work, root, patch, run} = checkout(t), other = join(root, 'other');
  run('edit');
  run('edit', other);
  appendFileSync(join(work, cap), '\n// local edit\n');
  appendFileSync(join(other, angle), '\n// other edit\n');
  run('save', other);
  const saved = readFileSync(patch);
  run('save', work, /补丁.*变化/);
  assert.deepEqual(readFileSync(patch), saved);
  assert.match(readFileSync(join(work, cap), 'utf8'), /local edit/);
});

test('unknown files, missing files, and sources outside the build are never silently dropped', t => {
  const {work, patch, run} = checkout(t), initial = readFileSync(patch);
  run('edit');
  const extra = join(work, 'src/game/New.cpp');
  writeFileSync(extra, 'void newUnit() {}\n');
  run('save', work, /New\.cpp/);
  rmSync(extra);
  const spare = join(work, 'src/practice/PracticeUi.cpp');
  appendFileSync(spare, '\n');
  run('save', work, /PracticeUi\.cpp/);
  rmSync(join(work, cap));
  run('save', work, /FreezeRules\.hpp/);
  assert.deepEqual(readFileSync(patch), initial);
});

test('an editor cannot target the checkout or follow a directory link into it', t => {
  const {work, repo, normal, root, run} = checkout(t);
  const nested = join(repo, 'unused'), link = join(root, 'link');
  run('edit', nested, /仓库外/);
  assert.equal(existsSync(nested), false);
  symlinkSync(normal, link, process.platform === 'win32' ? 'junction' : 'dir');
  run('edit', join(link, 'unused'), /仓库外/);
  assert.equal(existsSync(join(normal, 'unused')), false);
  mkdirSync(work);
  writeFileSync(join(work, 'notes'), 'keep');
  run('edit', work, /非空/);
  assert.equal(readFileSync(join(work, 'notes'), 'utf8'), 'keep');
});

test('a conflicting ordinary change opens as current code and must be resolved before export', t => {
  const {normal, work, root, patch, run} = checkout(t);
  const file = join(normal, cap), initial = readFileSync(patch);
  const newer = readFileSync(file, 'utf8').replace('30000;', '32000;');
  writeFileSync(file, newer);
  run('edit', work, /FreezeRules\.hpp\.rej/);
  const editable = join(work, cap);
  assert.equal(readFileSync(editable, 'utf8'), newer);
  run('edit', work, /FreezeRules\.hpp\.rej/);
  for (const op of ['save', 'test']) run(op, work, /FreezeRules\.hpp\.rej/);
  assert.deepEqual(readFileSync(patch), initial);
  writeFileSync(editable, newer.replace('32000;', '20000;'));
  rmSync(editable + '.rej');
  run('save');
  const fresh = join(root, 'latest');
  run('edit', fresh);
  assert.equal(readFileSync(join(fresh, cap), 'utf8'), readFileSync(editable, 'utf8'));
  assert.equal(readFileSync(file, 'utf8'), newer);
});

test('an edit near the end of a header leaves earlier hunks readable as the same patch', t => {
  const {work, patch, run} = checkout(t);
  const path = 'src/game/IceHost.hpp';
  const first = () => readFileSync(patch, 'utf8').split('--- a/' + path)[1].split(/^@@ /m, 2)[1];
  run('edit');
  const earlier = first();
  assert.ok(earlier.includes('LaserTarget'));
  appendFileSync(join(work, path), '\n// last line\n');
  run('save');
  assert.equal(first(), earlier);
});

test('an unrelated edit keeps all existing file sections byte-for-byte', t => {
  const {work, patch, run} = checkout(t);
  run('edit');
  const before = readFileSync(patch, 'utf8');
  appendFileSync(join(work, angle), '\n// independent change\n');
  run('save');
  const after = readFileSync(patch, 'utf8');
  assert.match(after, /independent change/);
  const parts = text => text.split(/(?=^--- a\/src\/)/m);
  assert.ok(parts(after).filter(section => !section.startsWith('--- a/' + angle)).join('') === before);
});
