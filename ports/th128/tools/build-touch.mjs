import {execFileSync} from 'node:child_process';
import {mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const root=resolve(import.meta.dirname,'..');
const common=resolve(process.env.EAGLER_COMMON_ROOT??join(root,'../../common'));
export const touchInputs={
  'portable/input/TouchController.cpp':join(root,'portable/input/TouchController.cpp'),
  'common/include/eagler/input/DialogueGesture.hpp':join(common,'include/eagler/input/DialogueGesture.hpp'),
};

// Device input must not be rewound with a speculative multiplayer World heap.
export function buildTouch(output=join(root,'site/runtime')){
  mkdirSync(output,{recursive:true});
  const file=join(output,'touch-core.mjs');
  const compiler=process.env.TH128_EMCC??(process.env.EMSDK&&join(process.env.EMSDK,'upstream/emscripten/emcc.py'));
  const command=compiler?(process.env.EMSDK_PYTHON??(process.platform==='win32'?'python':'python3')):(process.env.TH128_EMXX??'em++');
  const temp=mkdtempSync(join(tmpdir(),'th128-touch-'));
  try{
    const wasm=join(temp,'touch.wasm');
    execFileSync(command,[...(compiler?[compiler]:[]),'portable/input/TouchController.cpp','-Isrc','-I'+join(common,'include'),
      '-std=c++20','-Oz','-fno-exceptions','-fno-rtti','--no-entry','-sFILESYSTEM=0','-sINITIAL_MEMORY=2097152','-o',wasm],
      {cwd:root,stdio:'inherit',windowsHide:true});
    const bytes=readFileSync(wasm);
    const imports=WebAssembly.Module.imports(new WebAssembly.Module(bytes));
    if(imports.some(i=>i.module!=='wasi_snapshot_preview1'||!['fd_close','fd_seek','fd_write'].includes(i.name)))
      throw Error('Unexpected TH128 touch imports');
    // Compile once per page. Each input owner instantiates its own device state.
    writeFileSync(file,`export default new WebAssembly.Module(Uint8Array.from(atob('${bytes.toString('base64')}'),c=>c.charCodeAt(0)));\n`);
  }finally{rmSync(temp,{recursive:true,force:true});}
  return file;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)buildTouch();
