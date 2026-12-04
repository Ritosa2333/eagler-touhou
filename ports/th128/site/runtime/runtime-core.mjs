// (module (tag $t) (func (export "probe") (result i32)
//   (try (result i32) (do (throw $t) (i32.const 0)) (catch $t (i32.const 1)))))
// This uses the same legacy Wasm EH instructions as the pinned compiler.
const exceptionProbe=new Uint8Array([0,97,115,109,1,0,0,0,1,8,2,96,0,0,96,0,1,127,3,2,1,1,13,3,1,0,0,
  7,9,1,5,112,114,111,98,101,0,0,10,13,1,11,0,6,127,8,0,7,0,65,1,11,11]);
const hash=/^[a-f0-9]{64}$/;
let nativeEh;
export function supportsWasmExceptionBackend(wasm=globalThis.WebAssembly){
  try{return new wasm.Instance(new wasm.Module(exceptionProbe)).exports.probe()===1;}catch{return false;}
}
function validEntry(build){
  return typeof build?.generation==='string'&&hash.test(build.generation)&&build.entry===`runtime/builds/${build.generation}/core.mjs`;
}
function validArtifacts(build){
  return ['core.mjs','core.wasm'].every(name=>{
    const row=build.artifacts?.[name];
    return Number.isSafeInteger(row?.bytes)&&row.bytes>0&&typeof row.sha256==='string'&&hash.test(row.sha256);
  });
}
export function selectRuntimeCore(receipt,probe=()=>nativeEh??=supportsWasmExceptionBackend()){
  if(receipt?.game!=='th128'||!validEntry(receipt))throw new Error('TH128 运行时构建清单无效');
  let selected=receipt,other=null;
  if(Object.hasOwn(receipt,'wasmEh')){
    const fast=receipt.wasmEh;
    if(!validEntry(fast)||!validArtifacts(fast)||!validArtifacts(receipt)||fast.generation===receipt.generation
        ||fast.artifacts['core.wasm'].sha256===receipt.artifacts['core.wasm'].sha256)
      throw new Error('TH128 Wasm EH core pair is inconsistent');
    other=fast;
    if(probe()){selected=fast;other=receipt;}
  }
  return {generation:selected.generation,entry:selected.entry,artifacts:selected.artifacts,
    equivalentCoreSHA256:other?.artifacts['core.wasm'].sha256??null};
}
