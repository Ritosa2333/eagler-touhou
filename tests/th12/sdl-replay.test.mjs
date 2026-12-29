import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {after} from 'node:test';
import {fileURLToPath} from 'node:url';
import {checkouts} from './checkouts.mjs';

const common = resolve(import.meta.dirname, '../../common');
function compile(root, multiplayer, cwd) {
  const sdl = join(root, 'portable/sdl');
  const program = join(cwd, (multiplayer ? 'room' : 'retail') + (process.platform === 'win32' ? '.exe' : ''));
  const sources = multiplayer ? [
    '-DTH12_MULTIPLAYER=1', '-I', join(root, 'src'), '-I', join(root, 'src/multiplayer'),
    join(common, 'core/netplay/InputReplay.cpp'), join(common, 'core/netplay/NetplayProtocol.cpp'),
    ...['ReplayArchive.cpp', 'SessionSetup.cpp', 'InputLanes.cpp'].map(name => join(root, 'src/multiplayer', name)),
  ] : [];
  execFileSync(process.env.CXX || 'g++', [
    '-std=c++20', '-O2', '-UNDEBUG', '-D_GLIBCXX_ASSERTIONS', '-I', sdl, '-I', join(common, 'include'),
    join(common, 'src/io/Tha1Archive.cpp'), join(import.meta.dirname, 'sdl-replay.cpp'),
    join(sdl, 'Replay.cpp'), join(sdl, 'ReplayExtension.cpp'), ...sources, '-o', program,
  ], {cwd, windowsHide: true, timeout: 120000});
  return program;
}

for (const {entry, variant, check} of checkouts) {
  const root = fileURLToPath(entry);
  const {parseReplay, recordedReplayFps} = await import(new URL('src/replay.mjs', entry));
  const original = JSON.parse(readFileSync(new URL('./fixtures/replay-input-order-original.json', import.meta.url)));
  let cwd, retail;
  after(() => { if (cwd) rmSync(cwd, {recursive: true, force: true}); });
  function run(mode, input) {
    cwd ??= mkdtempSync(join(tmpdir(), 'th12-sdl-replay-'));
    // Both trees still carry the original codec. The room host selects a
    // separate archive reader at compile time, exercised below on its own.
    const program = mode === 'multiplayer' ? compile(root, true, cwd) : (retail ??= compile(root, false, cwd));
    return execFileSync(program, [mode], {input, cwd, encoding: 'utf8', windowsHide: true, timeout: 30000});
  }

  check('SDL replay rejects every incomplete first-stage header and a truncated second header', () => {
    assert.match(run('bounds'), /valid recording round-trip passed/);
  });

  check('SDL recorded FPS agrees with original playback cursor reads and the Web lookup', () => {
    const actual = run('fps').trim().split(/\s+/).map(Number);
    const samples = Uint8Array.of(60, 59, 58, 57), stage = {frames: 91, fpsOffset: 0, fpsCount: 4};
    assert.deepEqual(actual, Array.from({length: 92}, (_, cursor) => recordedReplayFps(samples, stage, cursor)));
    for (const read of original.records[0].steps) assert.equal(actual[Math.max(0, read.stageCursor)], read.fps, read.step);
  });

  check('SDL input edges and partial ffff records survive native and Web playback', () => {
    const names = ['startup-zero-then-recorded-edges', 'only-held-ffff', 'held-pressed-ffff', 'pressed-released-ffff'];
    const inputs = names.flatMap(name => original.records.find(record => record.name === name).triples);
    const expected = [...inputs, [65535, 65535, 65535]];
    const output = run('inputs', inputs.map(row => row.join(' ')).join('\n'));
    assert.deepEqual(output.trim().split(/\r?\n/).map(row => row.split(' ').map(Number)), expected);
    const replay = parseReplay(readFileSync(join(cwd, 'recording.rpy')));
    assert.equal(replay.stages[0].frames, expected.length);
    for (const [frame, [held, pressed, released]] of expected.entries())
      assert.deepEqual(replay.input(1, frame), {held, pressed, released}, 'frame ' + frame);
  });

  if (variant === 'multiplayer') check('SDL multiplayer archive uses the recorded seat and chapter boundaries', () => {
    assert.match(run('multiplayer'), /multiplayer archive passed/);
  });
}
