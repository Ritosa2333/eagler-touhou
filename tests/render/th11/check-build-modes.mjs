import {port as root, multiplayer} from '../../th11/web/target.mjs';
// Compile the real SDL host in every feature combination used by the Lab.
import {execFileSync} from 'node:child_process';
import {existsSync, mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
const sdk=process.env.EMSDK;
if(!sdk)throw Error('Set EMSDK');
const compiler=['install','upstream'].map(part=>resolve(sdk,part,'emscripten/emcc.py')).find(existsSync);
if(!compiler)throw Error('Emscripten compiler not found');
const env={...process.env,TH_ENABLE_THPRAC:'0',TH11_DIAGNOSTICS:'0',TH11_PRESENTATION_LAB:'0',EM_CONFIG:process.env.EM_CONFIG||resolve(sdk,'.emscripten')};
const out=mkdtempSync(resolve(tmpdir(),'th11-modes-'));
try {
  for(const options of multiplayer ? [['--multiplayer']] : [[],['--thprac'],['--presentation-lab']]){
    const entry=options.includes('--presentation-lab')?resolve(import.meta.dirname,'presentation-lab/build.mjs'):resolve(root,'portable/build.mjs');
    const input=JSON.parse(execFileSync(process.execPath,[entry,'--print-inputs',...options],{env,encoding:'utf8',windowsHide:true}));
    const files=[resolve(root,'web/cpp/sdl/Application.cpp')];
    if(options.includes('--presentation-lab')){
      const {diagnostic}=await import('./presentation-lab/build.mjs');
      input.compilerFlags.push(...diagnostic.prepare(out,readFileSync));
      files.splice(0,1,resolve(import.meta.dirname,'presentation-lab/application.cpp'),...diagnostic.sources);
      for(const file of ['AnmPresentation','AnmRenderer','AnmVm','GameSession','StageDraw'])
        files.push(resolve(root,'web/cpp/game',file+'.cpp'));
    }
    execFileSync(process.env.TH_PYTHON||'python',[compiler,...input.compilerFlags,'-fsyntax-only',...files],{env,cwd:root,stdio:'inherit',windowsHide:true});
    console.log('PASS actual SDL host:',options.join(' ')||'thprac off');
  }
} finally {
  rmSync(out,{recursive:true,force:true,maxRetries:5});
}
