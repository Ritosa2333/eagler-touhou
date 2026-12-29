import {root as gameRoot, testFile, artifact} from '../port.mjs';
import {compile, runtimeSources} from '../compile.mjs';
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import{spawnSync}from'node:child_process';
const root=gameRoot,out=artifact('practice-collision-tests');fs.mkdirSync(out,{recursive:true});
fs.writeFileSync(path.join(out,'run.mjs'),"import create from './core.mjs';await create();\n");
const built=compile([testFile('native/practice-collision.cpp'),...runtimeSources().filter(s=>!s.endsWith('/PracticeUi.cpp')),'-std=c++20','-O1','-I../../common/include','-DTH12_ENABLE_THPRAC=1','-DTH12_DIAGNOSTIC=0','-o',path.join(out,'core.mjs'),'-sENVIRONMENT=node','-sEXIT_RUNTIME=1','-sALLOW_MEMORY_GROWTH=1','-sSTACK_SIZE=1048576']);assert.equal(built.status,0,built.stderr||built.stdout);
test('purple invulnerability preserves miss sound and six-tick gating without death or live cheats in Replay',()=>{const r=spawnSync(process.execPath,[path.join(out,'run.mjs')],{cwd:root,encoding:'utf8'});assert.equal(r.status,0,r.stderr||r.stdout);assert.match(r.stdout,/PASS purple invulnerability/);});
