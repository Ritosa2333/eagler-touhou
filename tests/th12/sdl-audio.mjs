import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';

export function verifySdlMixer(t, port) {
  const cwd = mkdtempSync(join(tmpdir(), port + '-audio-'));
  t.after(() => rmSync(cwd, {recursive: true, force: true, maxRetries: 5}));
  const root = resolve(import.meta.dirname, '../../ports', port);
  const source = join(root, 'portable/sdl');
  const program = join(cwd, process.platform === 'win32' ? 'audio.exe' : 'audio');
  const options = {cwd, encoding: 'utf8', windowsHide: true};
  execFileSync(process.env.CXX || 'g++', [
    '-std=c++20', '-pthread', '-UNDEBUG', '-DNOMINMAX', '-DTH12_SDL_HOST=1',
    ...(port === 'th12-mp' ? ['-DTH12_MULTIPLAYER=1', '-DTH12_NATIVE_ROOM=1'] : []),
    '-I', join(import.meta.dirname, 'offline'), '-I', source,
    '-I', resolve(import.meta.dirname, '../../common/include'), '-I', join(root, 'third_party/stb_vorbis'),
    join(import.meta.dirname, 'sdl-audio.cpp'),
    resolve(import.meta.dirname, '../../common/src/io/Tha1Archive.cpp'),
    ...['Audio.cpp', 'BgmStream.cpp', 'Platform.cpp'].map(name => join(source, name)),
    '-o', program,
  ], {...options, timeout: 120000});
  const output = execFileSync(program, [], {...options, stdio: 'pipe', timeout: 30000});
  assert.deepEqual(output.trim().split(/\r?\n/).sort(), [
    'callback full', 'callback stream', 'offline full', 'offline stream',
  ]);
}
