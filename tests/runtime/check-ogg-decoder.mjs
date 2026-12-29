// Activate EMSDK, then run node tests/runtime/check-ogg-decoder.mjs th08.
// Default input is short stereo noise. EAGLER_OGG_FIXTURE selects a local track directory.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {existsSync, mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const port = process.argv[2];
if (!/^th(?:08|10)(?:-mp)?$/.test(port)) throw Error('Expected th08, th08-mp, th10 or th10-mp');
const title = resolve(import.meta.dirname, '../../ports', port);
const sdk = process.env.EMSDK;
assert.ok(sdk, 'Set EMSDK to an installed Emscripten SDK');
const emcc = ['upstream','install'].map(dir => join(sdk, dir, 'emscripten/emcc.py')).find(existsSync);
assert.ok(emcc, 'Cannot find emcc.py in EMSDK');

function samples() {
  const folder = process.env.EAGLER_OGG_FIXTURE;
  if (folder) {
    const rows = JSON.parse(readFileSync(join(title, 'web/assets/sdl-native/music-layout.json')));
    const names = ['02','00','01','03','04','05','06','07','08','09','10','11','12','15','16','13','14','17'];
    if (port.startsWith('th10')) assert.equal(rows.length, names.length);
    return rows.map(({name, length, loop}, index) => {
      const file = port.startsWith('th08') ? name.replace(/\.wav$/i,'.ogg') : 'th10_' + names[index] + '.ogg';
      return {file, frames:length / 4, loop:loop / 4, read:() => readFileSync(join(folder, file))};
    });
  }
  const frames = 65536, input = Buffer.alloc(frames * 4);
  let seed = 1729;
  for (let i = 0; i < input.length; i += 2) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    input.writeInt16LE((seed >>> 20) - 2048, i);
  }
  const bytes = execFileSync(process.env.FFMPEG ?? 'ffmpeg', [
    '-v','error','-f','s16le','-ar','44100','-ac','2','-i','pipe:0','-c:a','libvorbis','-f','ogg','pipe:1',
  ], {input, windowsHide:true});
  return [0, 8191, frames - 512].map(loop => ({file:'synthetic noise', frames, loop, read:() => bytes}));
}

const cwd = mkdtempSync(join(tmpdir(), port + '-vorbis-'));
try {
  const rows = samples();
  assert.ok(rows.length, 'Empty audio layout');
  const output = join(cwd, 'decoder.mjs');
  const env = {...process.env, EM_CONFIG: process.env.EM_CONFIG ?? join(sdk,'.emscripten')};
  execFileSync(process.env.TH_PYTHON ?? 'python', [emcc, join(import.meta.dirname, 'ogg-decoder.cpp'),
    '-I' + join(title,'portable'), '-O2','-std=c++17','-sDEFAULT_TO_CXX=1','--no-entry',
    '-sMODULARIZE=1','-sEXPORT_ES6=1','-sENVIRONMENT=node','-sALLOW_MEMORY_GROWTH=1',
    '-sEXPORTED_RUNTIME_METHODS=FS','-o', output], {cwd, env, windowsHide:true, stdio:'inherit'});
  const {default:create} = await import(pathToFileURL(output));
  let api;
  const module = new WebAssembly.Module(readFileSync(join(cwd,'decoder.wasm')));
  const {FS} = await create({instantiateWasm(imports, done) {
    const instance = new WebAssembly.Instance(module, imports);
    api = instance.exports;
    done(instance, module);
    return api;
  }});
  FS.mkdir('/bgm-ogg');
  assert.equal(api.check_late_missing(), 0);
  const [first] = rows;
  FS.writeFile('/bgm-ogg/late.ogg', first.read());
  assert.equal(api.check_late(first.frames, first.loop), 0, 'late file delivery');
  const track = '/bgm-ogg/track.ogg';
  FS.writeFile(track, new Uint8Array(256));
  assert.notEqual(api.check(first.frames, first.loop), 0, 'invalid Vorbis stream');
  for (const {file, read, frames, loop} of rows) {
    FS.writeFile(track, read());
    assert.equal(api.check(frames, loop), 0, file + ' stream, full decode, seek and loop at ' + loop);
    assert.notEqual(api.check(frames + 1, loop), 0, file + ' wrong length');
  }
  console.log(JSON.stringify({port, passed:true, inputs:rows.length, synthetic:!process.env.EAGLER_OGG_FIXTURE}));
} finally {
  rmSync(cwd,{recursive:true, force:true});
}
