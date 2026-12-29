import {compileWasm, runWasm, ubsan, warnings, bits, readReport} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';

const words=hex=>{const bytes=Buffer.from(hex,'hex');return Array.from({length:bytes.length/4},(_,index)=>bytes.readUInt32LE(index*4));};
test('526 effect growth, colors, border clamps, wave positions, retained angles and strips match original update',context=>{
    const report = readReport('geometry526-update-fixtures.json', 'geometry526_update_probe.py');
    assert.equal(report.executable.sha256,report.executable.sha256After);
    assert.equal(report.normalize.dll.sha256,report.normalize.dll.sha256After);
    assert.equal(report.apiReturnsAssigned,false);assert.equal(report.allocationExecuted,false);

    const input=report.updateCases.map(({input})=>[input.columns,input.rows,bits(input.radius),bits(input.scale),input.color,
        ...input.position.map(bits),...input.angles.map(bits),bits(input.delta)].join(' '));
    const expected=report.updateCases.map(sample=>[bits(sample.after.scale),...sample.after.angles.map(bits),
        ...words(sample.verticesAfter),...words(sample.positionsAfter),...words(sample.stripsAfter)]);

    for(const sanitize of [false,true]){
        const output = compileWasm([path.join(import.meta.dirname, 'geometry526-update-vectors.cpp'), 'src/game/Geometry526.cpp'], [...warnings, ...(sanitize?ubsan:[])]);
        const run = runWasm(output, [], input.join('\n')+'\n');

        const actual=run.trim().split(/\r?\n/).map(line=>line.trim().split(/\s+/).map(Number));
        let largestPixelDifference=0,differentPositions=0;
        const scalar=word=>{const bytes=Buffer.alloc(4);bytes.writeUInt32LE(word);return bytes.readFloatLE();};
        assert.equal(actual.length,expected.length);
        for(let index=0;index<expected.length;++index){
            const sample=report.updateCases[index],vertexCount=sample.input.columns*sample.input.rows;
            const stripsStart=3+vertexCount*10;
            assert.equal(actual[index].length,expected[index].length);
            for(let field=0;field<expected[index].length;++field){
                const wanted=expected[index][field],got=actual[index][field];
                if(wanted===got)continue;
                const meshPosition=(field>=3&&field<3+vertexCount*7&&(field-3)%7<2)
                    ||(field>=stripsStart&&(field-stripsStart)%7<2);
                assert.ok(meshPosition,`non-position word differs: case=${index}, field=${field}, ${got} != ${wanted}`);
                const difference=Math.abs(scalar(wanted)-scalar(got));
                assert.ok(Math.abs(wanted-got)<=2&&Number.isFinite(difference)&&difference<=1/16384,
                    `position exceeds portable RSQRT precision: case=${index}, field=${field}, delta=${difference}`);
                largestPixelDifference=Math.max(largestPixelDifference,difference);++differentPositions;
            }
        }
        context.diagnostic(`UBSan=${sanitize}: approximate native SSE2 RSQRT vs portable float seed; ${differentPositions} position words differ, maximum ${largestPixelDifference} pixels; every color/UV/base position/angle word is exact`);
    }
});
