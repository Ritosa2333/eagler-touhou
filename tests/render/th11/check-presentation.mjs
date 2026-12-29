import {port as root, multiplayer} from '../../th11/web/target.mjs';
// Build and run the CPU presentation contract with the pinned Emscripten SDK.
import {execFileSync} from 'node:child_process';
import {existsSync,mkdirSync} from 'node:fs';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
const sdk=process.env.EMSDK??resolve(root,'tools/emsdk');
const emcc=[resolve(sdk,'install/emscripten/emcc.py'),resolve(sdk,'upstream/emscripten/emcc.py')].find(existsSync);
assert(emcc,'Set EMSDK explicitly or provide tools/emsdk');
const out=resolve(process.env.TH11_PRESENTATION_OUTPUT||resolve(root,'web/artifacts/presentation'));mkdirSync(out,{recursive:true});
const env={...process.env,EMSDK:sdk,EM_CONFIG:process.env.EM_CONFIG??resolve(sdk,'.emscripten')};
execFileSync('python',[emcc,'-I'+resolve(root,'../../common/include'),
  resolve(import.meta.dirname,multiplayer?'presentation-mp-check.cpp':'presentation-check.cpp'),
  resolve(root,'web/cpp/game/AnmPresentation.cpp'),
  '-std=c++17','-O1','-ffp-contract=off','-fno-strict-aliasing',
  '-I'+resolve(root,'web/cpp/game'),
  '-sDEFAULT_TO_CXX=1','-sENVIRONMENT=node','-o',resolve(out,'presentation-check.cjs'),
],{env,cwd:root,stdio:'inherit',windowsHide:true});
execFileSync(process.execPath,[resolve(out,'presentation-check.cjs')],{env,cwd:root,stdio:'inherit',windowsHide:true});
execFileSync('python',[emcc,'-I'+resolve(root,'../../common/include'),
  resolve(import.meta.dirname,'../../th11/cadence-check.cpp'),
  '-std=c++17','-O1','-ffp-contract=off',
  '-I'+resolve(root,'portable/sdl'),
  '-sDEFAULT_TO_CXX=1','-sENVIRONMENT=node','-o',resolve(out,'cadence-check.cjs'),
],{env,cwd:root,stdio:'inherit',windowsHide:true});
execFileSync(process.execPath,[resolve(out,'cadence-check.cjs')],{env,cwd:root,stdio:'inherit',windowsHide:true});
execFileSync('python',[emcc,'-I'+resolve(root,'../../common/include'),
  resolve(import.meta.dirname,'camera-check.cpp'),
  resolve(root,'web/cpp/game/SceneCamera.cpp'),
  resolve(root,'web/cpp/game/GraphicsMath.cpp'),
  resolve(root,'web/cpp/game/FogInterpolation.cpp'),
  '-std=c++17','-O1','-ffp-contract=off','-fno-strict-aliasing',
  '-I'+resolve(root,'web/cpp/game'),'-I'+resolve(root,'web/cpp'),
  '-sDEFAULT_TO_CXX=1','-sENVIRONMENT=node','-o',resolve(out,'camera-check.cjs'),
],{env,cwd:root,stdio:'inherit',windowsHide:true});
execFileSync(process.execPath,[resolve(out,'camera-check.cjs')],{env,cwd:root,stdio:'inherit',windowsHide:true});
execFileSync('python',[emcc,'-I'+resolve(root,'../../common/include'),
  resolve(import.meta.dirname,'presentation-audit-check.cpp'),
  resolve(import.meta.dirname,'presentation-lab/PresentationAudit.cpp'),
  '-std=c++17','-O1','-ffp-contract=off','-I'+resolve(import.meta.dirname,'presentation-lab'),
  '-I'+resolve(root,'web/cpp/game'),'-I'+resolve(root,'../../common/include'),
  '-sDEFAULT_TO_CXX=1','-sENVIRONMENT=node','-o',resolve(out,'presentation-audit-check.cjs'),
],{env,cwd:root,stdio:'inherit',windowsHide:true});
execFileSync(process.execPath,[resolve(out,'presentation-audit-check.cjs')],{env,cwd:root,stdio:'inherit',windowsHide:true});

if(multiplayer){
execFileSync('python',[emcc,'-I'+resolve(root,'../../common/include'),
  resolve(import.meta.dirname,'multiplayer-presentation-check.cpp'),resolve(root,'web/cpp/game/AnmPresentation.cpp'),
  '-std=c++17','-O1','-DTH11_MULTIPLAYER=1','-I'+resolve(root,'web/cpp/game'),
  '-sDEFAULT_TO_CXX=1','-sENVIRONMENT=node','-o',resolve(out,'multiplayer-presentation-check.cjs'),
],{env,cwd:root,stdio:'inherit',windowsHide:true});
execFileSync(process.execPath,[resolve(out,'multiplayer-presentation-check.cjs')],{env,cwd:root,stdio:'inherit',windowsHide:true});
// The right-hand HUD panel is one static artwork composed from three abutting
// bands. Their placement offsets must never be scaled by the display weight.
execFileSync('python',[emcc,'-I'+resolve(root,'../../common/include'),
  resolve(import.meta.dirname,'../../netplay/th11/presentation/hud-background-check.cpp'),
  resolve(root,'web/cpp/game/AnmRenderer.cpp'),
  resolve(root,'web/cpp/game/AnmPresentation.cpp'),
  resolve(root,'web/cpp/game/AnmGeometry.cpp'),
  resolve(root,'web/cpp/game/AnmProjection.cpp'),
  resolve(root,'web/cpp/game/GraphicsMath.cpp'),
  '-std=c++17','-O1','-ffp-contract=off','-fno-strict-aliasing','-DTH11_MULTIPLAYER=1',
  '-I'+resolve(root,'web/cpp/game'),'-I'+resolve(root,'web/cpp'),'-I'+resolve(root,'../../common/include'),
  '-sDEFAULT_TO_CXX=1','-sENVIRONMENT=node','-o',resolve(out,'hud-background-check.cjs'),
],{env,cwd:root,stdio:'inherit',windowsHide:true});
execFileSync(process.execPath,[resolve(out,'hud-background-check.cjs')],{env,cwd:root,stdio:'inherit',windowsHide:true});
// The panel composition must not disturb any other draw: ordinary sprites keep
// interpolating while the composed bands stay pinned.
execFileSync('python',[emcc,'-I'+resolve(root,'../../common/include'),
  resolve(import.meta.dirname,'../../netplay/th11/presentation/hud-panel-isolation-check.cpp'),
  resolve(root,'web/cpp/game/AnmRenderer.cpp'),
  resolve(root,'web/cpp/game/AnmPresentation.cpp'),
  resolve(root,'web/cpp/game/AnmGeometry.cpp'),
  resolve(root,'web/cpp/game/AnmProjection.cpp'),
  resolve(root,'web/cpp/game/GraphicsMath.cpp'),
  '-std=c++17','-O1','-ffp-contract=off','-fno-strict-aliasing','-DTH11_MULTIPLAYER=1',
  '-I'+resolve(root,'web/cpp/game'),'-I'+resolve(root,'web/cpp'),'-I'+resolve(root,'../../common/include'),
  '-sDEFAULT_TO_CXX=1','-sENVIRONMENT=node','-o',resolve(out,'hud-panel-isolation-check.cjs'),
],{env,cwd:root,stdio:'inherit',windowsHide:true});
execFileSync(process.execPath,[resolve(out,'hud-panel-isolation-check.cjs')],{env,cwd:root,stdio:'inherit',windowsHide:true});
execFileSync('python',[emcc,'-I'+resolve(root,'../../common/include'),
  resolve(import.meta.dirname,'../../netplay/th11/presentation/frame-schedule.cpp'),
  '-std=c++17','-O2','-UNDEBUG','-DTH11_MULTIPLAYER=1','-ffp-contract=off','-fno-strict-aliasing',
  '-I'+resolve(root,'../../common/include'),'-sDEFAULT_TO_CXX=1','-sENVIRONMENT=node',
  '-o',resolve(out,'frame-schedule-check.cjs'),
],{env,cwd:root,stdio:'inherit',windowsHide:true});
execFileSync(process.execPath,[resolve(out,'frame-schedule-check.cjs')],{env,cwd:root,stdio:'inherit',windowsHide:true});
}
