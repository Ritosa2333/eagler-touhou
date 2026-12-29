import {compileWasm, rawFiles, root, runWasm, ubsan, warnings, bulletSources} from '../wasm.mjs';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';

test('real bullet host joins native-prefix motion, gate-free proven misses and actual ANM ticks',()=>{
  const catalog=JSON.parse(fs.readFileSync(path.join(root,'local/catalog.json'),'utf8'));
  const animation=path.join(path.dirname(path.join(root,'local',catalog.variants.ja.manifest)),'raw/bullet.anm');
  for(const sanitized of [false,true]){
    const flags=sanitized?ubsan:[];
    const output = compileWasm([path.join(import.meta.dirname, 'bullet-update-host.cpp'), ...bulletSources], [...warnings, ...flags, ...rawFiles]);
    runWasm(output, [path.join(root,'local/runtime/bullet-profile-8.bin'), animation]);

  }
});
