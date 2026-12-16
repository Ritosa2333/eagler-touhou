import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import{spawnSync}from'node:child_process';
import{emscripten}from'../scripts/toolchain.mjs';import {practiceBuild} from '../scripts/practice-build.mjs';
import{runtimeSources}from'../scripts/runtime-sources.mjs';
const root=path.resolve(import.meta.dirname,'..'),out=path.join(root,'artifacts/practice-collision-tests');fs.mkdirSync(out,{recursive:true});const{python,compiler}=emscripten(root);
fs.writeFileSync(path.join(out,'run.mjs'),"import create from './core.mjs';await create();\n");
const practice=practiceBuild(root);
const originals=runtimeSources(root).map(name=>path.resolve(root,name));
const env={...process.env,EM_CACHE:path.join(root,'artifacts/emscripten-cache')};
const replacements=await practice.bind({out,python,emcc:compiler,flags:practice.flags,env,originals,run:args=>{
  const result=spawnSync(python,[compiler,...args],{cwd:root,input:'',env});assert.equal(result.status,0,result.stderr?.toString());
}});
const built=spawnSync(python,[compiler,'tests/native/practice-collision.cpp',...originals.map(f=>replacements.get(f)??f),...practice.sources,...practice.flags,'-std=c++20','-O1','-Isrc','-I../../common/include','-DTH12_ENABLE_THPRAC=1','-DTH12_DIAGNOSTIC=0','-o',path.join(out,'core.mjs'),'-sENVIRONMENT=node','-sEXIT_RUNTIME=1','-sALLOW_MEMORY_GROWTH=1','-sSTACK_SIZE=1048576'],{cwd:root,encoding:'utf8',windowsHide:true,env:{...process.env,EM_CACHE:path.join(root,'artifacts/emscripten-cache')}});assert.equal(built.status,0,built.stderr||built.stdout);
test('purple invulnerability preserves miss sound and six-tick gating without death or live cheats in Replay',()=>{const r=spawnSync(process.execPath,[path.join(out,'run.mjs')],{cwd:root,encoding:'utf8'});assert.equal(r.status,0,r.stderr||r.stdout);assert.match(r.stdout,/PASS purple invulnerability/);});
