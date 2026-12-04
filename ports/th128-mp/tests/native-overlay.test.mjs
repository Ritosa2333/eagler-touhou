import assert from 'node:assert/strict';
import {mkdtemp, readFile, mkdir, copyFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {dirname, join, resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import test from 'node:test';

test('cooperative overlay applies to the current ordinary core', async () => {
  const normal = resolve(import.meta.dirname, '../../th128');
  const patch = resolve(import.meta.dirname, '../native/world-coop.patch');
  const text = (await readFile(patch, 'utf8')).replaceAll('\r\n', '\n');
  const files = [...new Set([...text.matchAll(/^--- a\/(src\/[^\n]+)$/gm)].map(match => match[1]))];
  assert.ok(files.includes('src/runtime/WorldExports.cpp'));
  const stage = await mkdtemp(join(tmpdir(), 'th128-overlay-'));
  try {
    for (const file of files) {
      await mkdir(dirname(join(stage, file)), {recursive: true});
      await copyFile(join(normal, file), join(stage, file));
    }
    const result = spawnSync('git', ['-c', 'core.autocrlf=false', 'apply', '--check', '--ignore-space-change', '--whitespace=nowarn', patch], {cwd: stage, encoding: 'utf8'});
    assert.equal(result.status, 0, result.error?.message ?? result.stderr);
  } finally {
    await rm(stage, {recursive: true, force: true});
  }
});
