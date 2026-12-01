import {spawnSync} from 'node:child_process';
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import '../scripts/generate-rules.mjs';
const root=fileURLToPath(new URL('../',import.meta.url)),repo=resolve(root,'../..');
const output=resolve(root,'build/multiplayer-core');mkdirSync(output,{recursive:true});
const sdk=resolve(process.env.EMSDK||resolve(repo,'toolchains/emsdk')),loader=resolve(output,'core.cjs');
const run=(command,args)=>{const r=spawnSync(command,args,{cwd:repo,env:{...process.env,EM_CONFIG:resolve(sdk,'.emscripten')},encoding:'utf8',windowsHide:true});if(r.error)throw r.error;return r;};
const build=run(process.env.TH_PYTHON||'python',[resolve(sdk,'upstream/emscripten/em++.py'),'-std=c++17','-O2','-fexceptions','-fno-fast-math','-ffp-contract=off',
  '-I'+resolve(root,'src'),'-I'+resolve(repo,'common/include'),resolve(root,'tests/support/multiplayer_core.cpp'),'-sENVIRONMENT=node','-sEXIT_RUNTIME=1','-sSTACK_SIZE=8388608','-sINITIAL_MEMORY=33554432','-o',loader]);
if(build.status!==0){process.stderr.write(build.stderr);process.exit(build.status??1);}
const result=run(process.execPath,[loader]);process.stdout.write(result.stdout);process.stderr.write(result.stderr);
const report={category:'T15',scope:'合作资源、原生拾取、分配与手势模块；完整游戏帧循环另行验收',rules:JSON.parse(readFileSync(resolve(root,'rules.json'),'utf8')),result:result.status===0?'passed':'failed',output:result.stdout.trim(),error:result.stderr.trim()};
writeFileSync(resolve(output,'result.json'),JSON.stringify(report,null,2)+'\n');process.exitCode=result.status??1;
