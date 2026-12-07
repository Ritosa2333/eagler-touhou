import {createHash} from 'node:crypto';
import {existsSync,mkdirSync,readFileSync,readdirSync,writeFileSync,copyFileSync} from 'node:fs';
import {resolve,relative,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import './generate-rules.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
const args=new Set(process.argv.slice(2));
for(const arg of args)if(!['--probe','--presentation-probe','--multiplayer-probe','--ai-probe','--print-inputs','--release','--package-only','--symbols'].includes(arg))throw Error(`Unknown argument: ${arg}`);
const probe=args.has('--probe'),presentationProbe=args.has('--presentation-probe'),multiplayerProbe=args.has('--multiplayer-probe'),aiProbe=args.has('--ai-probe');
if([probe,presentationProbe,multiplayerProbe,aiProbe].filter(Boolean).length>1)throw Error('Choose one diagnostic build');
const sdk=resolve(process.env.EMSDK||resolve(root,'../../toolchains/emsdk'));
const common=resolve(process.env.EAGLER_COMMON_ROOT||resolve(root,'../../common'));
const build=resolve(root,'build/web');mkdirSync(build,{recursive:true});
const compiler=resolve(sdk,'upstream/emscripten/em++.py');
const version=readFileSync(resolve(sdk,'upstream/emscripten/emscripten-version.txt'),'utf8').trim().replaceAll('"','');
if(version!=='6.0.9')throw Error(`Expected Emscripten 6.0.9, got ${version}`);
const walk=p=>readdirSync(p,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(resolve(p,e.name)):[resolve(p,e.name)]);
const sources=probe?[resolve(root,'tests/support/opening_probe.cpp')]:[
    resolve(root,presentationProbe?'tests/support/presentation_probe.cpp':multiplayerProbe?'tests/support/multiplayer_probe.cpp':aiProbe?'tests/support/ai_probe.cpp':'src/platform/web/Main.cpp'),resolve(root,'src/platform/web/WebHost.cpp'),
    resolve(root,'src/multiplayer/Network.cpp'),
    ...(aiProbe?[resolve(root,'tests/vendor/avoidance-ai/src/Planner.cpp')]:[]),
    ...['NetplayProtocol','NetplayCore','NetplaySession','SessionChannel','BrowserPeerTransport'].map(name=>resolve(common,'src/netplay',name+'.cpp')),
    resolve(root,'src/platform/web/NativeDisplayData.cpp'),
    resolve(root,'src/platform/web/NativeRenderLowered.cpp'),
    resolve(root,'src/platform/web/NativeRenderDialogue.cpp'),
];
const loader=resolve(build,probe?'core-probe.cjs':presentationProbe?'presentation-probe.mjs':multiplayerProbe?'multiplayer-probe.mjs':aiProbe?'ai-probe.mjs':'thkkd.mjs');
const hasDiagnostic=probe||presentationProbe||multiplayerProbe||aiProbe;
const flags=['-std=c++17',probe?'-O2':'-O3','-g0',hasDiagnostic?'-fexceptions':'-fno-exceptions',...(hasDiagnostic?[]:['-fno-rtti']),'-fno-fast-math','-ffp-contract=off','-Wno-c++11-narrowing',
    '-include',resolve(root,'src/platform/web/WebMemory.hpp'),
    '-I'+resolve(root,'src'),'-I'+resolve(root,'tests/support'),'-I'+resolve(root,'tests/compat'),'-I'+resolve(common,'include'),
    '-sALLOW_MEMORY_GROWTH=1','-sSTACK_SIZE=8388608','-sINITIAL_MEMORY=134217728',
    '-sMAXIMUM_MEMORY=1073741824','-sFILESYSTEM=1','-sEXIT_RUNTIME=0'];
if(aiProbe)flags.push('-I'+resolve(root,'tests/vendor/avoidance-ai/include'));
if(probe)flags.push('-sENVIRONMENT=node','-sEXIT_RUNTIME=1','-sNODERAWFS=1');
else flags.push('--no-entry','-sMODULARIZE=1','-sEXPORT_ES6=1','-sENVIRONMENT=web','-lidbfs.js',
    '-sEXPORTED_RUNTIME_METHODS=FS,IDBFS,HEAPU8,HEAP32,HEAPU32,HEAPF32,HEAPF64,UTF8ToString');
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const inputs=Object.fromEntries([...new Set([...sources,...walk(resolve(root,'src')), ...walk(resolve(root,'tests/support')), ...walk(resolve(common,'include')),...(aiProbe?walk(resolve(root,'tests/vendor/avoidance-ai/include')):[])])].filter(p=>/\.(cpp|hpp|inc)$/.test(p)).sort().map(p=>[relative(root,p).replaceAll('\\','/'),sha(readFileSync(p))]));
if(args.has('--print-inputs')){console.log(JSON.stringify({schema:'eagler-touhou/runtime-inputs/1',directory:'thkkd-mp',variant:'multiplayer',translationUnits:sources.map(p=>relative(root,p).replaceAll('\\','/')),inputs,compilerFlags:flags},null,2));}
else {
    const record=resolve(build,probe?'probe-build.json':presentationProbe?'presentation-probe-build.json':multiplayerProbe?'multiplayer-probe-build.json':aiProbe?'ai-probe-build.json':'build.json');
    const sourceDigest=sha(JSON.stringify(inputs));
    if(args.has('--package-only')){
        const compiled=JSON.parse(readFileSync(record,'utf8'));
        if(compiled.sourceDigest!==sourceDigest||compiled.compiler!==version||compiled.compilerFlagsDigest!==sha(JSON.stringify(flags)))throw Error('编译输入已变化，请先重新编译多人 Runtime');
        for(const [name,entry] of Object.entries(compiled.files))if(sha(readFileSync(resolve(build,name)))!==entry.sha256)throw Error(`编译产物身份变化：${name}`);
    }
    if(!args.has('--package-only')){
        const temporary=resolve(build,'tmp');mkdirSync(temporary,{recursive:true});
        const env={...process.env,EM_CONFIG:resolve(sdk,'.emscripten'),EMCC_CORES:process.env.TH_BUILD_JOBS||'4',TEMP:temporary,TMP:temporary};
        const run=arguments_=>{const result=spawnSync(process.env.TH_PYTHON||'python',[compiler,...arguments_],{cwd:root,env,stdio:'inherit',windowsHide:true});if(result.error)throw result.error;if(result.status!==0)process.exit(result.status??1);};
        const compileFlags=flags.filter(value=>!value.startsWith('-s')&&!['--no-entry','-lidbfs.js'].includes(value));
        const objects=[];
        for(const source of sources){
            const rendering=source.includes(resolve(root,'src/render'));
            const unitFlags=source.endsWith('NativeRenderDialogue.cpp')?compileFlags.map(f=>f==='-O3'?'-O1':f):compileFlags;
            const headers=Object.entries(inputs).filter(([name])=>/\.(hpp|inc)$/.test(name)&&(!rendering||name.startsWith('src/core/')||name.startsWith('src/render/')||['src/platform/web/WebMemory.hpp','src/platform/web/IndexedGameMemory.hpp'].includes(name)));
            const sourceText=readFileSync(source,'utf8');
            const includedSources=[...sourceText.matchAll(/^\s*#include\s+"([^"]+\.cpp)"/gm)].map(match=>{
                const included=resolve(dirname(source),match[1]);return [relative(root,included).replaceAll('\\','/'),sha(readFileSync(included))];
            });
            const identity=sha(JSON.stringify({version,flags:unitFlags,headers,source:sha(readFileSync(source)),includedSources}));
            const object=resolve(build,'objects',relative(root,source).replaceAll('..','__parent')+'.o'),stamp=object+'.sha256';mkdirSync(dirname(object),{recursive:true});
            if(!existsSync(object)||!existsSync(stamp)||readFileSync(stamp,'utf8')!==identity){run([...unitFlags,'-c',source,'-o',object]);writeFileSync(stamp,identity);}
            objects.push(object);
        }
        run([...flags,...objects,...(args.has('--symbols')?['--emit-symbol-map']:[]),'-o',loader]);
    }
    const files=Object.fromEntries([loader,loader.replace(/\.(cjs|mjs)$/,'.wasm')].map(p=>[relative(build,p),{bytes:readFileSync(p).length,sha256:sha(readFileSync(p))}]));
    const revision=spawnSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8',windowsHide:true});
    const sourceRecord=resolve(root,'../../SOURCE.json');
    const sourceCommit=revision.status===0?revision.stdout.trim():existsSync(sourceRecord)?JSON.parse(readFileSync(sourceRecord,'utf8')).sourceCommit:null;
    if(!args.has('--package-only'))writeFileSync(record,JSON.stringify({schema:'thkkd/web-build/1',compiler:version,compilerFlagsDigest:sha(JSON.stringify(flags)),sourceCommit,sourceDigest,inputs,files},null,2)+'\n');
    if(!probe&&!presentationProbe&&!multiplayerProbe&&!aiProbe){
        const output=resolve(root,'runtime');mkdirSync(output,{recursive:true});
        const shell=resolve(root,'web');
        for(const p of walk(shell)){
            const target=resolve(output,relative(shell,p));mkdirSync(dirname(target),{recursive:true});
            if(p.endsWith('.mjs'))writeFileSync(target,readFileSync(p,'utf8').replaceAll('../../../common/browser/','./'));
            else copyFileSync(p,target);
        }
        for(const name of ['directory-keyboard.mjs','keyboard-owners.mjs','keyboard-input-bridge.mjs','direct-input-bridge.mjs','save-sync.mjs','local-replay.mjs','spectator-playback.mjs'])copyFileSync(resolve(common,'browser',name),resolve(output,name));
        for(const name of ['thkkd.mjs','thkkd.wasm'])copyFileSync(resolve(build,name),resolve(output,name));
        mkdirSync(resolve(output,'fonts'),{recursive:true});copyFileSync(resolve(root,'third_party/unifont.woff2'),resolve(output,'fonts/unifont.woff2'));
        copyFileSync(resolve(root,'../../launcher/public/assets/fonts/OFL-Unifont.txt'),resolve(output,'OFL-Unifont.txt'));
        const names=[...walk(shell).map(p=>relative(shell,p)), 'directory-keyboard.mjs','keyboard-owners.mjs','keyboard-input-bridge.mjs','direct-input-bridge.mjs','save-sync.mjs','local-replay.mjs','spectator-playback.mjs','thkkd.mjs','thkkd.wasm','fonts/unifont.woff2','OFL-Unifont.txt'];
        for(const name of ['UPNG-LICENSE.txt','FFmpeg-WASM-LICENSE.txt','GARbro-LICENSE.txt','X87-LICENSE.txt']){
            copyFileSync(resolve(root,'third_party',name),resolve(output,name));names.push(name);
        }
        for(const [source,name] of [['FFmpeg-LGPLv2.1.txt','FFmpeg-LGPLv2.1.txt'],['libvpx-LICENSE.txt','libvpx-LICENSE.txt'],['SOURCE.json','thkkd-video-source.json']]){
            copyFileSync(resolve(root,'../../launcher/third_party/thkkd-video',source),resolve(output,name));names.push(name);
        }
        const runtimeFiles=Object.fromEntries(names.sort().map(n=>{const bytes=readFileSync(resolve(output,n));return [n,{bytes:bytes.length,sha256:sha(bytes)}];}));
        const buildId=sha(JSON.stringify(runtimeFiles));
        writeFileSync(resolve(output,'manifest.json'),JSON.stringify({game:'thkkd',protocol:'eagler-touhou/1',variant:'multiplayer',buildId,features:{thprac:false,languages:false,focusHitbox:false}},null,2)+'\n');
        const manifest=readFileSync(resolve(output,'manifest.json'));runtimeFiles['manifest.json']={bytes:manifest.length,sha256:sha(manifest)};
        writeFileSync(resolve(output,'runtime-files.json'),JSON.stringify({schema:'eagler-touhou/runtime-directory/1',game:'thkkd',variant:'multiplayer',files:runtimeFiles},null,2)+'\n');
    }
    console.log(JSON.stringify({build:relative(root,build),compiler:version,files}));
}
