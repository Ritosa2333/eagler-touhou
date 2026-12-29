import {assets, compileWasm, rawFiles, root, runWasm, warnings, bulletSources} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';

const compile=()=>{
    const output = compileWasm([path.join(import.meta.dirname, 'extension800000-integrated.cpp'), ...bulletSources], [...warnings, ...rawFiles]);

    return output;
};
test('actual BulletUpdateHost consumes 0x800000 once, stores five fields and preserves motion/record',()=>{
    const executable=compile();
    const directory = assets();
    const rows=[
        ['0 1 256 1 1 0.5 10 100 0.1','1065353216 1056964608 1092616192 1120403456 1036831949 2 256 1 77 0'],
        ['0 0 256 1 1 0.5 10 100 0.1','1065353216 1056964608 1092616192 1120403456 1036831949 2 256 1 77 0'],
        ['1 0 64 1 1 0.5 10 100 0.1','0 0 0 0 0 1 64 1 77 0'],
        ['2 0 256 1 1 0.5 10 100 0.1','0 0 0 0 0 1 256 1 77 0'],
        ['2 1 0 1 1 0.5 10 100 0.1','FAIL'],
        ['3 1 256 1 1 0.5 10 100 0.1','FAIL'],
        ['0 2 256 1 1 0.5 10 100 0.1','FAIL'],
        ['4 1 256 1 1 0.5 10 100 0.1','1065353216 1056964608 1092616192 1120403456 1036831949 2 256 1 77 0'],
    ];
    const run = runWasm(executable, [path.join(root,'local/runtime/bullet-profile-8.bin'), path.join(directory,'raw/bullet.anm')], rows.map(row=>row[0]).join('\n')+'\n');

    const lines=run.trim().split(/\r?\n/);
    assert.equal(lines.length,rows.length);
    for(let i=0;i<rows.length;++i){
        if(rows[i][1]==='FAIL') assert.ok(lines[i].startsWith('FAIL '),lines[i]);
        else assert.equal(lines[i],rows[i][1],lines[i]);
    }
});
