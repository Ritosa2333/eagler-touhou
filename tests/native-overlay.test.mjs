import assert from 'node:assert/strict';
import {mkdtemp, readFile, cp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import test from 'node:test';

test('cooperative overlay compiles against the current ordinary core', async () => {
  const normal = resolve(import.meta.dirname, '../../th128');
  const patch = resolve(import.meta.dirname, '../native/world-coop.patch');
  const text = (await readFile(patch, 'utf8')).replaceAll('\r\n', '\n');
  const files = [...new Set([...text.matchAll(/^--- a\/(src\/[^\n]+)$/gm)].map(match => match[1]))];
  assert.ok(files.includes('src/runtime/WorldExports.cpp'));
  const stage = await mkdtemp(join(tmpdir(), 'th128-overlay-'));
  try {
    await cp(join(normal, 'src'), join(stage, 'src'), {recursive: true});
    const result = spawnSync('git', ['-c', 'core.autocrlf=false', 'apply', '--ignore-space-change', '--whitespace=nowarn', patch], {cwd: stage, encoding: 'utf8'});
    assert.equal(result.status, 0, result.error?.message ?? result.stderr);
    for (const file of ['src/runtime/WorldExports.cpp', 'src/game/PerfectHud.cpp']) {
      const compile = spawnSync(process.env.CXX || 'g++', ['-std=c++20', '-fsyntax-only', join(stage, file), '-I' + join(stage, 'src'), '-I' + resolve(import.meta.dirname, '../native')], {encoding: 'utf8'});
      assert.equal(compile.status, 0, compile.error?.message ?? compile.stderr);
    }
  } finally {
    await rm(stage, {recursive: true, force: true});
  }
});
