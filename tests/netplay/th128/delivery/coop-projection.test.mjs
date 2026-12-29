import assert from 'node:assert/strict';
import {execFileSync, spawnSync} from 'node:child_process';
import {appendFileSync, cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import test from 'node:test';
import {isolateGitFixture} from '../../../../tools/testing/git-fixture.mjs';

// Build below a checkout so Git cannot accidentally resolve the normal tree
// or report success without applying the overlay in a nested build directory.
test('cooperative sources follow the normal core and reject a stale overlay', t => {
  t.after(isolateGitFixture());
  const root = mkdtempSync(join(tmpdir(), 'th128 projection '));
  t.after(() => rmSync(root, {recursive: true, force: true}));
  const ports = resolve(import.meta.dirname, '../../../../ports');
  const tool = 'th128-mp/tools/project-coop-core.mjs';
  const patch = 'th128-mp/native/world-coop.patch';
  for (const path of ['th128/src', 'th128/tools/build-runtime.mjs', 'th128/tools/sound-identity-library.js', tool, patch])
    cpSync(join(ports, path), join(root, path), {recursive: true});
  execFileSync('git', ['init', '-q'], {cwd: root});
  const project = () => execFileSync(process.execPath, [tool, root], {cwd: root, encoding: 'utf8'});
  const ordinary = join(root, 'th128');
  const changed = ['src/runtime/WorldExports.cpp', 'src/game/FreezeRules.cpp', 'src/engine/Random.hpp'];
  const read = (dir, name) => readFileSync(join(dir, name), 'utf8');
  const first = project();
  const marker = '\n// normal revision\n';
  for (const name of changed) appendFileSync(join(ordinary, name), marker);
  const second = project();
  for (const name of changed) {
    assert.equal(read(second, name), read(first, name) + marker);
    assert.equal(read(second, name) === read(ordinary, name), name.endsWith('/FreezeRules.cpp'));
  }
  // A failed patch must neither fall back to a previous build nor leave an
  // unpatched replacement behind.
  writeFileSync(join(ordinary, changed[0]), 'changed upstream\n');
  const failed = spawnSync(process.execPath, [tool, root], {cwd: root, encoding: 'utf8'});
  assert.notEqual(failed.status, 0);
  assert.match(failed.stderr, /WorldExports\.cpp/);
  assert.equal(readdirSync(root).filter(entry => entry.startsWith('compile-')).length, 2);
  assert.equal(read(ordinary, changed[0]), 'changed upstream\n');
  assert.equal(read(second, changed[0]), read(first, changed[0]) + marker);
});
