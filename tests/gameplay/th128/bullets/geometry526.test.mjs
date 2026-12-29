import {compileWasm, runWasm, ubsan, warnings, bits, readReport} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';

test('original526 preallocated grid and triangle strip copies match all vertex/UV/position words',()=>{
    const report = readReport('geometry526-fixtures.json', 'geometry526_probe.py');
    assert.equal(report.executable.sha256,report.executable.sha256After);assert.equal(report.allocationExecuted,false);

    const words=hex=>{const bytes=Buffer.from(hex,'hex');return Array.from({length:bytes.length/4},(_,index)=>bytes.readUInt32LE(index*4));};
    const input=report.gridCases.map(({input})=>[input.columns,input.rows,...[input.x,input.y,input.width,input.height].map(bits)].join(' '));
    const expected=report.gridCases.map(sample=>[...words(sample.verticesAfter),...words(sample.positionsAfter),...words(sample.stripsAfter)].join(' '));

    for(const sanitize of [false,true]){
        const output = compileWasm([path.join(import.meta.dirname, 'geometry526-vectors.cpp'), 'src/game/Geometry526.cpp'], [...warnings, ...(sanitize?ubsan:[])]);

        const result = runWasm(output, [], input.join('\n')+'\n');
        assert.deepEqual(result.trim().split(/\r?\n/).map(value=>value.trim()),expected);
    }
});
