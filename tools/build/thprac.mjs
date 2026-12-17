import {spawn} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {headerInputs} from './runtime-inputs.mjs';
import {practiceSources as buildSources} from '../../common/third_party/thprac/thprac/src/thprac/portable/thprac.mjs';

export function practiceSources(request) {
  const inputs = buildSources(request, {hooks: resolve(import.meta.dirname, '../cpp-hooks'), headerInputs});
  inputs.headers.push(import.meta.filename);
  return inputs;
}

// Python build front ends pass the same compiler arguments and exact source list.
if (import.meta.main) {
  const request = JSON.parse(readFileSync(0, 'utf8'));
  const {sources, headers, flags, plugin, bind} = practiceSources(request);
  const inputs = [...request.flags, ...flags];
  const run = args => new Promise((accept, reject) => {
    const child = spawn(request.python, [request.emcc, ...args], {stdio: ['ignore', 'inherit', 'inherit']});
    child.once('error', reject);
    child.once('exit', code => code === 0 ? accept() : reject(Error('Emscripten port setup failed')));
  });
  const replacements = await bind({...request, flags:inputs, env:process.env, run});
  process.stdout.write(JSON.stringify({sources, headers, flags, plugin, replacements:Object.fromEntries(replacements)}));
}
