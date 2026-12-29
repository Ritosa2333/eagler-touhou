import {compileWasm, research, runWasm, ubsan, warnings, readReport} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';

test('fire and charge prefixes preserve native call order and partial state in ordinary and UBSan WASM',()=>{
  const report=readReport('player-fire-fixtures.json', 'player_fire_probe.py');
  const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
  assert.equal(report.executable.sha256,report.executable.sha256After);
  assert.equal(report.windowsGameProcessLaunched,false);
  for(const [name,digest] of Object.entries(report.engineSha256))assert.equal(hash(fs.readFileSync(path.join(research,name))),digest);
  for(const source of Object.values(report.code))assert.equal(hash(Buffer.from(source.bytes,'hex')),source.sha256);
  const input=[],expected=[];
  for(const sample of report.headCases){
    input.push(['H',sample.state,sample.holding,sample.pressed,sample.previous,sample.current,sample.flags].join(' '));
    const bytes=Buffer.from(sample.memory.shotTimer.after,'hex');
    expected.push([parseInt(sample.stop.address).toString(16),sample.stop.address==='0x0043f25d'?0x43f160:0,0,
      bytes.readInt32LE(0),bytes.readInt32LE(4),bytes.readUInt32LE(8),bytes.readUInt32LE(12),bytes.readUInt32LE(16),0,0,1065353216].join(' '));
  }
  for(const sample of report.chargeCases){
    input.push(['C',sample.held,sample.holding,sample.busy,sample.mode,sample.power,sample.saved].join(' '));
    const bytes=Buffer.from(sample.memory.heldTimer.after,'hex');
    let argument=0;
    if(sample.stop.target==='0x00458410')argument=sample.registers.edx;
    else if(sample.stop.target==='0x00458590')argument=sample.registers.eax;
    expected.push([parseInt(sample.stop.address).toString(16),sample.stop.target?parseInt(sample.stop.target):0,argument,
      bytes.readInt32LE(0),bytes.readInt32LE(4),bytes.readUInt32LE(8),bytes.readUInt32LE(12),bytes.readUInt32LE(16),
      Buffer.from(sample.memory.power.after,'hex').readInt32LE(),Buffer.from(sample.memory.saved.after,'hex').readInt32LE(),
      Buffer.from(sample.memory.scale.after,'hex').readUInt32LE()].join(' '));
  }

  for(const sanitized of [false,true]){
    const output = compileWasm([path.join(import.meta.dirname, 'player-fire.cpp'), 'src/game/PlayerFireRules.cpp', 'src/game/PlayerRules.cpp', 'src/game/FreezeRules.cpp'], [...warnings, '-fno-exceptions', ...(sanitized?ubsan:[])]);
    const run = runWasm(output, [], input.join('\n')+'\n');

    assert.deepEqual(run.trim().split(/\r?\n/),expected);
  }
});
