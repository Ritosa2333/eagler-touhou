import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync,mkdirSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {describeCoreInputs,matchesBuiltCore,packageDataLayout} from '../../../ports/th128/tools/build-runtime.mjs';
import {readLauncherCorePayload} from '../../../ports/th128/tools/package-launcher-runtime.mjs';

function receipt(wasmEh){
  const {sourceFiles,hostInputs,compilerFlags}=describeCoreInputs({wasmEh});
  const artifacts={'core.mjs':{bytes:32,sha256:'a'.repeat(64)},'core.wasm':{bytes:64,sha256:'b'.repeat(64)}};
  const generation=createHash('sha256').update(JSON.stringify({sourceFiles,hostInputs,artifacts})).digest('hex');
  return {schema:'th128-web-core/1',game:'th128',compiler:'emscripten4.0.22',generation,
    entry:`runtime/builds/${generation}/core.mjs`,packageDataLayout,sourceFiles,hostInputs,compilerFlags,artifacts};
}

test('the accelerated TH128 receipt changes only the exception backend and cannot stand in for the fallback build',()=>{
  const fallback=receipt(false),native=receipt(true);
  const want=fallback.compilerFlags.filter(flag=>flag!=='-sDISABLE_EXCEPTION_CATCHING=0')
    .map(flag=>flag==='-fexceptions'?'-fwasm-exceptions':flag);
  assert.deepEqual(native.compilerFlags,want);
  assert.deepEqual(native.sourceFiles,fallback.sourceFiles);
  assert.deepEqual(native.hostInputs,fallback.hostInputs);
  assert.equal(matchesBuiltCore(fallback),true);
  assert.equal(matchesBuiltCore(native,{wasmEh:true}),true);
  assert.equal(matchesBuiltCore(native),false);
  assert.equal(matchesBuiltCore(fallback,{wasmEh:true}),false);
  assert.equal(matchesBuiltCore({...native,sourceFiles:{}},{wasmEh:true}),false);
  assert.equal(matchesBuiltCore({...native,artifacts:{...native.artifacts,'core.wasm':{bytes:64,sha256:'c'.repeat(64)}}},{wasmEh:true}),false);
});
function stagedCores(root){
  const protocol=mode=>{
    const record=receipt(mode),bytes={'core.mjs':Buffer.from('export default '+(mode?'true':'false')),
      'core.wasm':Buffer.from([0,97,115,109,1,0,0,0,0,2,1,mode?98:97])};
    const artifacts=Object.fromEntries(Object.entries(bytes).map(([name,body])=>[name,{bytes:body.length,sha256:createHash('sha256').update(body).digest('hex')}]));
    const {sourceFiles,hostInputs}=record;
    const generation=createHash('sha256').update(JSON.stringify({sourceFiles,hostInputs,artifacts})).digest('hex');
    const dir=`runtime/builds/${generation}`;
    mkdirSync(join(root,dir),{recursive:true});
    for(const [name,body] of Object.entries(bytes))writeFileSync(join(root,dir,name),body);
    return {...record,generation,entry:`${dir}/core.mjs`,artifacts};
  };
  const slow=protocol(false),fast=protocol(true),alt=join(root,'runtime/wasm-eh-build.json');
  writeFileSync(join(root,'runtime/build.json'),JSON.stringify(slow));
  return {slow,fast,alt};
}

test('launcher package copies both exact builds only from validated same-source receipts',t=>{
  const root=mkdtempSync(join(tmpdir(),'th128-core-pair-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const {slow,fast,alt}=stagedCores(root);
  const before=readLauncherCorePayload(root);
  assert.equal(before.payload.size,3);
  assert.deepEqual(JSON.parse(before.payload.get('runtime/build.json')),slow);
  writeFileSync(alt,JSON.stringify(fast));
  const combined=readLauncherCorePayload(root);
  const {wasmEh,...fallback}=JSON.parse(combined.payload.get('runtime/build.json'));
  assert.deepEqual(fallback,slow);
  assert.deepEqual(wasmEh,{generation:fast.generation,entry:fast.entry,artifacts:fast.artifacts});
  assert.equal(combined.payload.size,5);
  assert.ok(combined.payload.has(fast.entry.replace('.mjs','.wasm')));
  writeFileSync(alt,JSON.stringify({...fast,sourceFiles:{}}));
  assert.throws(()=>readLauncherCorePayload(root),/same.*source/i);
  writeFileSync(alt,JSON.stringify(fast));
  writeFileSync(join(root,fast.entry),'different bytes');
  assert.throws(()=>readLauncherCorePayload(root),/file differs/i);
});
