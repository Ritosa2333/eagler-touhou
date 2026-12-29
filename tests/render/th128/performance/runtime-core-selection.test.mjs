import test from 'node:test';
import assert from 'node:assert/strict';
import {selectRuntimeCore,supportsWasmExceptionBackend} from '../../../../ports/th128/site/runtime/runtime-core.mjs';
import {practiceReplayCompatibility,practiceReplayMatchesRuntime} from '../../../../ports/th128/site/runtime/thprac128-replay.mjs';

const artifact=hash=>({bytes:20,sha256:hash.repeat(64)});
const receipt=(generation,hash)=>({generation:generation.repeat(64),entry:`runtime/builds/${generation.repeat(64)}/core.mjs`,
  artifacts:{'core.mjs':artifact('f'),'core.wasm':artifact(hash)}});
const fallback={game:'th128',...receipt('a','1')},fast=receipt('b','2'),both={...fallback,wasmEh:fast};

test('legacy single-core manifests keep their entry without testing browser capabilities',()=>{
  const core=selectRuntimeCore(fallback,()=>assert.fail('needless feature probe'));
  assert.equal(core.entry,fallback.entry);
  assert.equal(core.equivalentCoreSHA256,null);
});

test('paired native and fallback modes preserve the actual core and exact sibling hash',()=>{
  for(const supported of [true,false]){
    const selected=selectRuntimeCore(both,()=>supported);
    const used=supported?fast:fallback,other=supported?fallback:fast;
    assert.equal(selected.generation,used.generation);
    assert.equal(selected.entry,used.entry);
    assert.equal(selected.artifacts['core.wasm'].sha256,used.artifacts['core.wasm'].sha256);
    assert.equal(selected.equivalentCoreSHA256,other.artifacts['core.wasm'].sha256);
  }
});

test('paired manifests reject identity reuse, external paths and incomplete artifact receipts',()=>{
  for(const wasmEh of [null,{...fast,entry:'../core.mjs'},receipt('a','2'),receipt('b','1'),{...fast,artifacts:{}}]){
    assert.throws(()=>selectRuntimeCore({...fallback,wasmEh},()=>false),/TH128.*(core|运行时)/i);
  }
});

test('feature test executes the actual exception opcode and handles lack of support',()=>{
  assert.equal(supportsWasmExceptionBackend(WebAssembly),true,'Node supports the same throw/catch opcodes');
  assert.equal(supportsWasmExceptionBackend({Module:class{constructor(){throw new WebAssembly.CompileError('unsupported opcode');}}}),false);
  assert.equal(supportsWasmExceptionBackend(null),false);
});
test('practice replay records actual hashes and only an exact packaged sibling avoids the legacy laser mode',()=>{
  const resources='c'.repeat(64),a={coreSHA256:'1'.repeat(64),resourceSHA256:resources};
  const b={...a,coreSHA256:'2'.repeat(64)};
  const c={...a,coreSHA256:'3'.repeat(64)};
  const historic={...a,coreSHA256:'a6eeec124b0102d0d25c2b2088f17fef039fdc332626fc92822569911cf72e50'};
  assert.equal(practiceReplayCompatibility(a,a,{legacyLaserIce:true}),'current');
  for(const [recorded,active] of [[a,b],[b,a]]){
    const options={equivalentCoreSHA256:recorded.coreSHA256,legacyLaserIce:true};
    assert.equal(practiceReplayCompatibility(recorded,active,options),'current');
    assert.equal(practiceReplayMatchesRuntime(recorded,active,options),true);
    assert.equal(practiceReplayCompatibility(recorded,active,{legacyLaserIce:true}),null);
    assert.equal(practiceReplayCompatibility({...recorded,resourceSHA256:'d'.repeat(64)},active,options),null);
    assert.equal(practiceReplayCompatibility({...c,equivalentCoreSHA256:active.coreSHA256},active,options),null);
    assert.equal(practiceReplayCompatibility(historic,active,options),'legacy-laser-ice');
  }
});
