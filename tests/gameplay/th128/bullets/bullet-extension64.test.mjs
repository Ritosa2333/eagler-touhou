import {assets, compileWasm, rawFiles, root, runWasm, warnings, bulletSources} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';

const compile=()=>{
    const output = compileWasm([path.join(import.meta.dirname, 'extension64-integrated.cpp'), ...bulletSources], [...warnings, ...rawFiles]);

    return output;
};
test('actual BulletUpdateHost initializes, continues, mutates and ends original ETEX64 records',()=>{
    const executable=compile();
    const directory = assets();
    const rows=[
        ['0 0 -1 3 0.5 3 1 0 2.5 7 0','64 1 1'],
        ['1 0 -1 3 0.5 3 1 0 2.5 7 1.25','64 1 1'],
        ['1 0 -1 3 0.5 3 1 2 2.5 7 0','0 3 1'],
        ['1 0 448 3 0.5 3 0 0 2.5 7 0','64 0 0'],
        ['1 0 -1 3 0.5 3 16 0 2.5 7 0','64 0 0'],
        ['1 0 100 3 0.5 3 1 0 0 7 0','64 0 0'],
        ['2 0 -1 3 0.5 3 1 0 2.5 7 0','FAIL type=65'],
        ['3 0 -1 3 0.5 3 1 0 2.5 7 0','FAIL type64'],
        ['4 192 100 3 1000 3 8 0 2.5 7 0','FAIL unsupported type64 unit update'],
    ];
    const run = runWasm(executable, [path.join(root,'local/runtime/bullet-profile-8.bin'), path.join(directory,'raw/bullet.anm')], rows.map(row=>row[0]).join('\n')+'\n');

    const lines=run.trim().split(/\r?\n/);
    assert.equal(lines.length,rows.length);
    for(let index=0;index<rows.length;++index){
        const parts=lines[index].split(' ');
        if(rows[index][1].startsWith('FAIL')) assert.ok(lines[index].startsWith('FAIL ')&&lines[index].includes(rows[index][1].slice(5)),lines[index]);
        else assert.deepEqual(parts.slice(6,9),rows[index][1].split(' '),lines[index]);
    }
    assert.equal(lines[1].split(' ')[2],String(0x3fa00000),lines[1]);
});
