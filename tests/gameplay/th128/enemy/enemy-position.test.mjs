import {compileWasm, research, root, runWasm, ubsan, warnings} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';

test('actual301 mode4 position interpolator matches original initialization and complete step returns',()=>{
    const file=path.join(root,'local/research/enemy-position-fixtures.json');assert.ok(fs.existsSync(file),'native301 evidence is missing');
    const report=JSON.parse(fs.readFileSync(file));assert.equal(report.executable.sha256,report.executable.sha256After);
    assert.equal(createHash('sha256').update(fs.readFileSync(path.join(research,'enemy_position_probe.py'))).digest('hex'),report.generatorSha256);
    const bits=value=>{const b=Buffer.alloc(4);b.writeFloatLE(value);return b.readUInt32LE();};const input=[],expected=[];
    for(const sample of report.initializationCases){const before=sample.input,after=sample.after;
        input.push(['I',...before.position.map(bits),bits(before.x),bits(before.y),before.duration,before.mode].join(' '));
        expected.push([after.duration,after.mode,after.timer[0]|0,after.timer[1]|0,after.timer[2],...after.start,...after.target].join(' '));}
    for(const sample of report.stepCases){const before=sample.input,after=sample.after;
        input.push(['T',...before.start.map(bits),...before.target.map(bits),before.duration,before.elapsed].join(' '));
        expected.push([after.duration,after.timer[0]|0,after.timer[1]|0,after.timer[2],...after.position].join(' '));}

    for(const sanitize of [false,true]){
        const output = compileWasm([path.join(import.meta.dirname, 'enemy-position.cpp'), 'src/game/EnemyRules.cpp'], [...warnings, ...(sanitize?ubsan:[])]);
        const run = runWasm(output, [], input.join('\n')+'\n');
        assert.deepEqual(run.trim().split(/\r?\n/),expected);
    }
});
