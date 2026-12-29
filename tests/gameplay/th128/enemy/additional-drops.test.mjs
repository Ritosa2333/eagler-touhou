import {assets, compileWasm, rawFiles, runWasm, ubsan, warnings, bits, readReport} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';

test('additional drops preserve original scatter, RNG order, angle tails and actual item births',()=>{
    const report = readReport('enemy-drop-emission-fixtures.json', 'enemy_drop_emission_probe.py');
    assert.equal(report.executable.sha256,report.executable.sha256After);

    const input=[],expected=[];
    for(const sample of report.entryCases){input.push(['E',sample.seedBefore,bits(sample.width),bits(sample.height)].join(' '));
        expected.push([sample.itemKind,sample.seedAfter,sample.callsAfter,...sample.positionBits,sample.angleBits,sample.speedBits].join(' '));}
    for(const sample of report.angleCases){input.push(['A',sample.seedBefore,bits(sample.angleBefore)].join(' '));
        expected.push([sample.angleAfterBits,sample.seedAfter,sample.callsAfter].join(' '));}
    for(const sample of report.geometryCases){input.push(['G',sample.seedBefore,bits(sample.angleBefore),bits(sample.width),bits(sample.height)].join(' '));
        expected.push([sample.seedAfter,sample.callsAfter,...sample.positionBits].join(' '));}
    for(const sample of report.emptyCases){input.push(`Z ${sample.seedBefore}`);expected.push(`${sample.seedAfter} ${sample.callsAfter}`);}
    const output = compileWasm([path.join(import.meta.dirname, 'additional-drops.cpp'), 'src/game/EnemyDropEmission.cpp', 'src/game/EnemyDropRules.cpp', 'src/game/ItemHost.cpp', 'src/game/ItemRules.cpp', 'src/game/PlayerShotMotion.cpp', 'src/game/EnemyRules.cpp', 'src/animation/AnmLogic.cpp'], [...warnings, '-fexceptions', ...ubsan, ...rawFiles]);

    const raw = assets();
    const run = runWasm(output, [path.join(raw,'raw/bullet.anm')], input.join('\n')+'\n');
    assert.deepEqual(run.trim().split(/\r?\n/),expected);
});
