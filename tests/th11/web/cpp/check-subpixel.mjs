import { execFileSync } from 'node:child_process';
import { mkdirSync, existsSync, renameSync } from 'node:fs';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
import {root,output} from '../target.mjs';
const sdk=process.env.EMSDK;assert(sdk,'Set EMSDK explicitly');
const out=resolve(output,'subpixel');mkdirSync(out,{recursive:true});
const temporary=resolve(out,'tmp');mkdirSync(temporary,{recursive:true});
const env={...process.env,EM_CONFIG:process.env.EM_CONFIG??resolve(sdk,'.emscripten'),EMCC_TEMP_DIR:process.env.EMCC_TEMP_DIR??temporary};
const sources=[resolve(import.meta.dirname,'subpixel-check.cpp'),...['AnmGeometry','AnmPresentation','AnmRenderer','AnmProjection','GraphicsMath'].map(n=>`cpp/game/${n}.cpp`)];
const compiler=['install/emscripten/emcc.py','upstream/emscripten/emcc.py'].map(path=>resolve(sdk,path)).find(existsSync);
assert(compiler,'Emscripten compiler missing from explicit SDK');
execFileSync('python',[compiler,'-I'+root,...sources.map(p=>resolve(root,p)),
  '-std=c++17','-O2','-ffp-contract=off','-fno-strict-aliasing','-sDEFAULT_TO_CXX=1','-sENVIRONMENT=node','-o',resolve(out,'check.js')],{env,cwd:root,stdio:'inherit',windowsHide:true});
renameSync(resolve(out,'check.js'), resolve(out,'check.cjs'));
execFileSync(process.execPath,[resolve(out,'check.cjs')],{env,cwd:root,stdio:'inherit',windowsHide:true});
