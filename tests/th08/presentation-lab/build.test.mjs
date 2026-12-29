import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import test from 'node:test';

function inputs(port,...args){
  return JSON.parse(execFileSync(process.execPath,['portable/build.mjs','--print-inputs',...args],{
    cwd:resolve(import.meta.dirname,'../../../ports',port),encoding:'utf8',stdio:['ignore','pipe','pipe'],
  }));
}

test('only the ordinary diagnostic build compiles the TH08 presentation observer',()=>{
  const lab=inputs('th08','--presentation-lab');
  const base='../../tests/th08/presentation-lab/';
  for(const name of ['PresentationAudit.cpp','PresentationSamples.cpp']){
    assert.equal(lab.translationUnits.filter(unit=>unit===base+name).length,1,name);
    assert.ok(lab.inputs[base+name]?.sha256,name);
  }
  for(const name of ['PresentationProbe.hpp','PresentationHost.inc'])
    assert.ok(lab.inputs[base+name]?.sha256,name);
  for(const build of [inputs('th08'),inputs('th08-mp','--multiplayer')]){
    assert.deepEqual(Object.keys(build.inputs).filter(file=>file.startsWith(base)),[]);
    assert.deepEqual(build.compilerFlags.filter(flag=>flag.includes('TH_PRESENTATION_AUDIT')),[]);
  }
  assert.throws(()=>inputs('th08-mp','--presentation-lab'),/Use ports\/th08/);
});
