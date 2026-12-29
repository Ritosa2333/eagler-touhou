import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdir, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath, pathToFileURL} from 'node:url';

const root = fileURLToPath(new URL('../../../../', import.meta.url));
const sdk = process.env.EMSDK;
const output = resolve(process.env.EAGLER_AUDIO_TEST_OUTPUT || resolve(tmpdir(), 'eagler-missing-music'));
function run(command, args, env = process.env) {
  const result = spawnSync(command, args, {cwd: root, env, encoding: 'utf8', windowsHide: true});
  assert.equal(result.status, 0, result.error?.message || result.stderr || result.stdout);
}
function tone() {
  const pcm = Buffer.alloc(44 + 4410 * 4);
  pcm.write('RIFF'); pcm.writeUInt32LE(pcm.length - 8, 4); pcm.write('WAVEfmt ', 8);
  pcm.writeUInt32LE(16, 16); pcm.writeUInt16LE(1, 20); pcm.writeUInt16LE(2, 22);
  pcm.writeUInt32LE(44100, 24); pcm.writeUInt32LE(176400, 28); pcm.writeUInt16LE(4, 32); pcm.writeUInt16LE(16, 34);
  pcm.write('data', 36); pcm.writeUInt32LE(pcm.length - 44, 40);
  for (let i = 0; i < 4410; i++) for (let channel = 0; channel < 2; channel++) pcm.writeInt16LE(Math.round(6000 * Math.sin(i * Math.PI * 880 / 44100)), 44 + i * 4 + channel * 2);
  return pcm;
}

test('both th15 mixers keep SFX alive with absent music, reject damaged music and play valid music', {timeout: 240_000}, async () => {
  assert.ok(sdk, 'Set EMSDK for the th15 mixer tests');
  await mkdir(output, {recursive: true});
  const wav = tone(), fmt = Buffer.alloc(156);
  fmt.write('th15_01.wav'); fmt.writeUInt32LE(16, 16); fmt.writeUInt32LE(17640, 20);
  fmt.writeUInt32LE(17640, 28); fmt.writeUInt16LE(1, 32); fmt.writeUInt16LE(2, 34);
  fmt.writeUInt32LE(44100, 36); fmt.writeUInt32LE(176400, 40); fmt.writeUInt16LE(4, 44); fmt.writeUInt16LE(16, 46);
  fmt.copy(fmt, 52, 0, 52); fmt.write('th15_02.wav', 52);
  await writeFile(resolve(output, 'tone.wav'), wav);
  await writeFile(resolve(output, 'thbgm.fmt'), fmt);
  run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', resolve(output, 'tone.wav'), '-c:a', 'libvorbis', resolve(output, 'tone.ogg')]);
  const {readFile} = await import('node:fs/promises'), ogg = await readFile(resolve(output, 'tone.ogg'));
  for (const game of ['th15', 'th15-mp']) {
    const port = resolve(root, 'ports', game), source = resolve(port, 'web/cpp');
    const module = resolve(output, game + '.mjs');
    run(process.env.PYTHON || 'python', [resolve(sdk, 'upstream/emscripten/em++.py'),
      '-O1', '-std=c++17', '--use-port=sdl3', '-I' + resolve(root, 'common/include'), '-I' + resolve(source, 'sdl'),
      ...['game/SoundEffects.cpp', 'game/MusicLayout.cpp', 'game/MusicCommands.cpp', 'sdl/AudioDevice.cpp'].map(p => resolve(source, p)),
      resolve(import.meta.dirname, 'missing-music.cpp'), '--no-entry', '-sMODULARIZE=1', '-sEXPORT_ES6=1',
      '-sENVIRONMENT=node', '-sALLOW_MEMORY_GROWTH=1', '-sEXPORTED_RUNTIME_METHODS=FS,UTF8ToString',
      '-sEXPORTED_FUNCTIONS=_missing_music_case,_missing_music_error', '-o', module,
    ], {...process.env, EM_CONFIG: resolve(sdk, '.emscripten'), EMCC_CORES: '2'});
    const {default: create} = await import(pathToFileURL(module).href);
    const core = await create(); core.FS.mkdir('/fixture'); core.FS.mkdir('/music');
    core.FS.writeFile('/fixture/tone.wav', wav); core.FS.writeFile('/fixture/thbgm.fmt', fmt);
    for (const scenario of [0, 3, 1, 2, 0]) {
      try {core.FS.unlink('/music/th15_01.ogg');} catch {}
      if (scenario === 1) core.FS.writeFile('/music/th15_01.ogg', new Uint8Array());
      if (scenario === 2) core.FS.writeFile('/music/th15_01.ogg', ogg);
      assert.equal(core._missing_music_case(scenario), 1, `${game} scenario ${scenario}: ${core.UTF8ToString(core._missing_music_error())}`);
    }
  }
});
