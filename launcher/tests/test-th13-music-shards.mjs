import assert from 'node:assert/strict';
import test from 'node:test';
import {TH13_MUSIC_FILES, th13MusicRanges} from '../lib/th13-content-layout.mjs';
import * as single from '../../ports/th13/web/sdl-runtime/runtime-assets.mjs';
import * as multiplayer from '../../ports/th13-mp/web/sdl-runtime/runtime-assets.mjs';

const pathFor = name => '/assets/' + name;
for (const [name, runtime] of [['single player', single], ['multiplayer', multiplayer]]) {
  test(name + ' assembles TH13 music shards in canonical order', () => {
    const source = new TextEncoder().encode('OggS the multipart test payload is  nonuniform');
    const parts = th13MusicRanges(source.length).map(({name, start, end}) =>
      [pathFor(name), source.subarray(start, end)]);
    const output = [];
    const stream = {};
    const fs = {
      open(path, mode) {
        assert.equal(path, '/assets/thbgm.ogg');
        assert.equal(mode, 'w');
        return stream;
      },
      write(target, bytes, offset, size) {
        assert.equal(target, stream);
        output.push(...bytes.subarray(offset, offset + size));
      },
      close(target) { assert.equal(target, stream); },
    };
    assert.equal(parts.length, 8);
    assert.ok(parts.every(([path]) => runtime.isManagedMusicShard(path)));
    assert.ok(runtime.isManagedMusicShard(pathFor(TH13_MUSIC_FILES.at(-1))));
    assert.ok(!runtime.isManagedMusicShard('/assets/thbgm-00.part'));
    runtime.writeManagedMusic(fs, parts.toReversed());
    assert.deepEqual(Uint8Array.from(output), source);
    assert.throws(() => runtime.writeManagedMusic(fs, parts.slice(1)), /分片/);
    const malformed = parts.map(([path, bytes], index) => [path, index === 0 ? bytes.slice(1) : bytes]);
    assert.throws(() => runtime.writeManagedMusic(fs, malformed), /分片|格式/);
    output.length = 0;
    const mounted = new Map(parts);
    Object.assign(fs, {
      analyzePath: path => ({exists: mounted.has(path)}),
      readFile: path => mounted.get(path),
      unlink: path => { assert.ok(mounted.delete(path)); },
    });
    runtime.assembleInstalledMusic(fs);
    assert.deepEqual(Uint8Array.from(output), source);
    assert.equal(mounted.size, 0);
  });
}

test('TH13 music shard sizes are limited to 8 MiB', () => {
  const limit = 8 * 1024 * 1024;
  const full = th13MusicRanges(8 * limit);
  assert.equal(full.length, 8);
  assert.ok(full.every(({start, end}) => end - start === limit));
  assert.throws(() => th13MusicRanges(8 * limit + 1), /out of range/);
});
