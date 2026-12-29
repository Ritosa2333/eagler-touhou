import {compileWasm, rawFiles, root, runWasm, ubsan, warnings} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';

test('526 owning host binds actual text82, preserves row order and retires all replaced geometry',()=>{
    const catalog=JSON.parse(fs.readFileSync(path.join(root,'local/catalog.json')));
    for(const sanitize of [false,true]){
        const output = compileWasm([path.join(import.meta.dirname, 'geometry526-host-lifecycle.cpp'), 'src/game/Geometry526Host.cpp', 'src/game/Geometry526.cpp', 'src/animation/AnmScene.cpp', 'src/animation/AnmLogic.cpp'], [...warnings, '-fexceptions', ...(sanitize?ubsan:[]), ...rawFiles]);

        for(const variant of ['ja','zh']){
            const resource=path.join(root,'local',path.dirname(catalog.variants[variant].manifest),'raw/text.anm');
            const run = runWasm(output, [resource]);
            assert.match(run,/16 ordered strips/);
        }
    }
});
