// Source/resource proof only. This does not attest UI or gameplay lifecycle.
import {execFileSync,spawnSync} from 'node:child_process';
import {existsSync,mkdirSync} from 'node:fs';
import {resolve} from 'node:path';
const root=resolve(import.meta.dirname,'..');
const data=process.argv[2],sdk=process.env.EMSDK;
if(!data||!sdk)throw Error('Usage: EMSDK=<sdk> node portable/check-th11-thprac.mjs <th11.data>');
const compiler=['install/emscripten/emcc.py','upstream/emscripten/emcc.py'].map(p=>resolve(sdk,p)).find(existsSync);
if(!compiler)throw Error('Emscripten SDK compiler missing');
const out=resolve(root,'web/artifacts/thprac-check');mkdirSync(out,{recursive:true});
const env={...process.env,EM_CONFIG:process.env.EM_CONFIG||resolve(sdk,'.emscripten'),TEMP:out,TMP:out};
function run(command,args){const result=spawnSync(command,args,{cwd:root,env,stdio:'inherit',windowsHide:true});if(result.error)throw result.error;if(result.status!==0)throw Error(command+' failed: '+result.status);}
const {translationUnits,compilerFlags}=JSON.parse(execFileSync(process.execPath,['portable/build.mjs','--print-inputs','--thprac'],{cwd:root,env,encoding:'utf8'}));
const objects=translationUnits.filter(path=>!path.endsWith('/thprac_th11.cpp')&&!path.endsWith('/Application.cpp')).map(path=>resolve(root,'web/artifacts/sdl3/objects',path.replace(/[\\/:.]/g,'_')+'.o'));
if(!objects.every(existsSync))throw Error('Run node portable/build.mjs --thprac before checking the TH11 resources');
const target=resolve(out,'check.cjs');
run(process.env.TH_PYTHON||'python',[compiler,...compilerFlags,'-UNDEBUG','-fno-access-control','-sDEFAULT_TO_CXX=1','-sNODERAWFS','-sALLOW_MEMORY_GROWTH=1','-sSTACK_SIZE=4194304','portable/check-th11-thprac.cpp',...objects,'-o',target]);
run(process.execPath,[target,resolve(data)]);
