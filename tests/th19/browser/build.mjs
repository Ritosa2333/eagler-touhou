import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {buildRuntime, sources} from '../../../ports/th19/scripts/build-runtime.mjs';

export const directory = resolve(process.env.TH19_BROWSER_BUILD || join(import.meta.dirname, '../../../artifacts/th19/browser-build'));
if (import.meta.main) {
  const application = resolve(import.meta.dirname, '../../../ports/th19/web/cpp/sdl/Application.cpp');
  const units = sources.map(file => file === application ? join(import.meta.dirname, 'scenes.cpp') : file);
  const build = join(directory, 'objects');
  await buildRuntime({sources:units, build, output:join(directory, 'runtime'), paired:true});
  const wasm = new WebAssembly.Module(readFileSync(join(build, 'th19.wasm')));
  assert(WebAssembly.Module.exports(wasm).some(({name}) => name === 'th19_test_ticks'), 'Missing browser scene driver');
  if (process.argv.includes('--launcher')) {
    for (const multiplayer of [false, true]) {
      await buildRuntime({build, output:join(directory, multiplayer ? 'multiplayer' : 'normal'), multiplayer, packageOnly:true});
    }
  }
}
