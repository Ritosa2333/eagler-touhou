// Standalone O2 / WASI32 component gate. Root serializes execution.
// The texture case also checks real exported font fixtures.
import {spawn} from 'node:child_process';
import {readFileSync,writeFileSync,mkdirSync,readdirSync,existsSync} from 'node:fs';
import {resolve,relative} from 'node:path';
import {createHash} from 'node:crypto';
import {WASI} from 'node:wasi';

const root=resolve(import.meta.dirname,'../../../../ports/th11-mp');
const components = {
  anm: {
    name: 'th11-anm-rollback-component/1', fixture: './anm-rollback.cpp',
    sources: ['AnmManager.cpp','AnmVm.cpp','AnmPresentation.cpp','AnmInterpreter.cpp','AnmGeometry.cpp','Interpolation.cpp','AnmRollback.cpp'],
    scope: {realAnmOwners:true,realCommonJournal:true,wasiBits:32,optimization:'O2',
      fullWorld:false,browser:false,performance:false,retailAssets:false},
    expected: variant => variant==='multiplayer'?/PASS ANM rollback multiplayer: (\d+) groups, (\d+) checks/:/PASS ANM ordinary: (\d+) groups, (\d+) checks/,
  },
  laser: {
    name: 'th11-laser-rollback-component/1', fixture: './laser-rollback-test.cpp',
    sources: ['LaserManager.cpp','LaserState.cpp','LaserLine.cpp','LaserInfinite.cpp','LaserCut.cpp','LaserInfiniteCut.cpp','BulletAppearance.cpp','BulletMotion.cpp','Movement.cpp','AnmVm.cpp','AnmPresentation.cpp','AnmInterpreter.cpp','AnmGeometry.cpp','AnmProjection.cpp','AnmRenderer.cpp','AnmManager.cpp','AnmRollback.cpp','Interpolation.cpp','GraphicsMath.cpp','SceneCamera.cpp'],
    scope: {realLaserOwners:true,realCommonJournal:true,wasiBits:32,optimization:'O2',
      fullWorld:false,browser:false,performance:false,retailAssets:false},
    expected: variant => variant==='multiplayer'?/PASS laser rollback multiplayer: (\d+) groups, (\d+) checks/:/PASS laser ordinary: (\d+) groups, (\d+) checks/,
  },
  schedule: {
    name: 'th11-frame-schedule-component/1', fixture: '../presentation/frame-schedule.cpp',
    sources: [],
    scope: {realFrameCadence:true,independentSimulationCadence:true,realPendingFrameSchedule:true,ordinaryReference:true,wasiBits:32,optimization:'O2',
      fullWorld:false,application:false,browser:false,performance:false,retailAssets:false},
    expected: variant => /PASS TH11 frame schedule: (\d+) groups, (\d+) checks/,
  },
  deformation: {
    name: 'th11-deformation-rollback-component/1', fixture: './deformation-rollback.cpp',
    sources: ['ScreenDeformation.cpp','ScreenDeformationPool.cpp','EnemyAnimations.cpp','EclContext.cpp','Movement.cpp','AnmVm.cpp','AnmPresentation.cpp','AnmInterpreter.cpp','AnmGeometry.cpp','AnmProjection.cpp','AnmRenderer.cpp','AnmManager.cpp','AnmRollback.cpp','Interpolation.cpp','GraphicsMath.cpp','SceneCamera.cpp'],
    scope: {realDeformationPool:true,realAnmOwner:true,realCommonJournal:true,wasiBits:32,optimization:'O2',
      fullWorld:false,browser:false,performance:false,retailAssets:false},
    expected: variant => variant==='multiplayer'?/PASS deformation rollback multiplayer: (\d+) groups, (\d+) checks/:/PASS deformation ordinary: (\d+) groups, (\d+) checks/,
  },
  batching: {
    name: 'th11-anm-stage-batching-component/1', fixture: '../presentation/anm-stage-batching.cpp',
    sources: ['Stage.cpp','StageDraw.cpp','StageScript.cpp','StageResource.cpp','StageRollback.cpp','ScreenFade.cpp','ScreenDeformation.cpp','ScreenDeformationPool.cpp','EnemyAnimations.cpp','EclContext.cpp','Movement.cpp','AnmVm.cpp','AnmPresentation.cpp','AnmInterpreter.cpp','AnmGeometry.cpp','AnmProjection.cpp','AnmRenderer.cpp','AnmManager.cpp','AnmRollback.cpp','Interpolation.cpp','FogInterpolation.cpp','GraphicsMath.cpp','SceneCamera.cpp'],
    scope: {realStageDraw:true,realAnmRenderer:true,frozenLegacyReference:true,fullTriangleStateEquality:true,fakeZunGraphics:true,wasiBits:32,optimization:'O2',
      fullWorld:false,browser:false,gpuPixels:false,performance:false,retailAssets:false},
    expected: variant => variant==='multiplayer'?/PASS ANM Stage batching multiplayer: (\d+) groups, (\d+) checks/:/PASS ANM Stage batching ordinary: (\d+) groups, (\d+) checks/,
  },
  stage: {
    name: 'th11-stage-rollback-component/1', fixture: './stage-rollback.cpp',
    sources: ['Stage.cpp','StageDraw.cpp','StageScript.cpp','StageResource.cpp','StageRollback.cpp','ScreenFade.cpp','ScreenDeformation.cpp','ScreenDeformationPool.cpp','EnemyAnimations.cpp','EclContext.cpp','Movement.cpp','AnmVm.cpp','AnmPresentation.cpp','AnmInterpreter.cpp','AnmGeometry.cpp','AnmProjection.cpp','AnmRenderer.cpp','AnmManager.cpp','AnmRollback.cpp','Interpolation.cpp','FogInterpolation.cpp','GraphicsMath.cpp','SceneCamera.cpp'],
    scope: {realStageOwner:true,realStdInterpreter:true,realSemanticDraw:true,realDeformationPool:true,realAnmOwner:true,realCommonJournal:true,wasiBits:32,optimization:'O2',
      fullWorld:false,browser:false,performance:false,retailAssets:false},
    expected: variant => variant==='multiplayer'?/PASS Stage rollback multiplayer: (\d+) groups, (\d+) checks/:/PASS Stage ordinary: (\d+) groups, (\d+) checks/,
  },
  texture: {
    name: 'th11-texture-rollback-component/1', fixture: './texture-rollback.cpp',
    sources: ['TextRaster.cpp','GlyphAtlas.cpp','ImageResample.cpp','TextureImage.cpp','../sdl/TextureRollback.cpp'],
    scope: {realTexturePixels:true,realTextRaster:true,realCommonJournal:true,wasiBits:32,optimization:'O2',
      fullWorld:false,browser:false,performance:false,retailGameData:false,originalFontFixtures:true,
      graphicsDeviceCompiled:false,fontDeviceCompiled:false,sdlGpuUploads:false,localizedTtf:false},
    expected: variant => variant==='multiplayer'?/PASS texture rollback multiplayer: (\d+) groups, (\d+) checks/:/PASS texture ordinary: (\d+) groups, (\d+) checks/,
  }
};
const name = process.argv[2];
if (!Object.hasOwn(components, name)) throw Error('Select a th11 component: ' + Object.keys(components).join(', '));
const component = components[name];
const option=(name,fallback)=>{const i=process.argv.indexOf(name);if(i<0)return fallback;if(!process.argv[i+1]||process.argv[i+1].startsWith('--'))throw Error('Missing '+name+' value');return process.argv[i+1];};
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const fontDirectory = name === 'texture' && resolve(option('--font-dir', resolve(root,'web/assets/sdl-native/fonts')));
if(process.argv.includes('--run-wasm')){
  const file=resolve(option('--run-wasm')),lane=option('--lane','unknown');
  const wasi=new WASI({version:'preview1',args:[name,lane],returnOnExit:true,preopens:fontDirectory ? {"/fonts":fontDirectory}:{}});
  const module=await WebAssembly.compile(readFileSync(file));
  const instance=await WebAssembly.instantiate(module,{wasi_snapshot_preview1:wasi.wasiImport});
  process.exitCode=wasi.start(instance);
}else{
  const lane=name==='schedule'?'schedule':option('--lane','all');
  if(name!=='schedule'&&!['all','ordinary','multiplayer'].includes(lane))throw Error('--lane must be all, ordinary or multiplayer');
  const sdk=resolve(process.env.WASI_SDK_ROOT||'D:/workspace/eagler/toolchains/wasi-sdk-34.0-x86_64-windows');
  const compiler=resolve(sdk,'bin',process.platform==='win32'?'clang++.exe':'clang++');
  const stamp=new Date().toISOString().replaceAll(':','-').replaceAll('.','-');
  const out=resolve(option('--output',resolve(root,'artifacts/rollback-smoothness/'+name+'-component-'+stamp)));
  // Never overwrite an earlier receipt, including a failed run.
  if(existsSync(resolve(out,'receipt.json')))throw Error('Existing receipt; choose a fresh --output directory');
  mkdirSync(out,{recursive:true});
  const receipt={
    schema:component.name,startedAt:new Date().toISOString(),completedAt:null,
    passed:false,root,output:out,requestedLane:lane,
    scope:component.scope,
    runtime:{node:process.execPath,nodeVersion:process.version,platform:process.platform,arch:process.arch},
    sourceFiles:{},sourceDigest:null,sourceStable:false,toolchain:{sdk,compiler},identity:{},commands:[],lanes:[],
  };
  const save=()=>writeFileSync(resolve(out,'receipt.json'),JSON.stringify(receipt,null,2)+'\n');
  save();
  const observed=new Map();
  function observe(path){
    const digest=hash(readFileSync(path));
    if(observed.has(path)&&observed.get(path)!==digest)throw Error('Source changed while observing: '+path);
    observed.set(path,digest);
  }
  function checkSources(){
    for(const [path,expected] of observed)if(hash(readFileSync(path))!==expected)
      throw Error('Source changed during component validation: '+path);
  }
  async function run(label,program,args,{required=true}={}){
    const command={label,program,args,cwd:root,startedAt:new Date().toISOString(),completedAt:null,
      exitCode:null,signal:null,stdoutFile:label+'.stdout.log',stderrFile:label+'.stderr.log'};
    receipt.commands.push(command);save();
    let stdout='',stderr='';
    try{
      await new Promise((accept,reject)=>{
        const child=spawn(program,args,{cwd:root,windowsHide:true,stdio:['ignore','pipe','pipe']});
        child.stdout.on('data',b=>{stdout+=b.toString();if(stdout.length>8*1024*1024){child.kill();reject(Error(label+' exceeded bounded stdout'));}});
        child.stderr.on('data',b=>{stderr+=b.toString();if(stderr.length>8*1024*1024){child.kill();reject(Error(label+' exceeded bounded stderr'));}});
        child.once('error',reject);
        child.once('exit',(code,signal)=>{command.exitCode=code;command.signal=signal;accept();});
      });
    }catch(error){command.error=String(error);}
    finally{
      command.completedAt=new Date().toISOString();
      writeFileSync(resolve(out,command.stdoutFile),stdout);
      writeFileSync(resolve(out,command.stderrFile),stderr);save();
    }
    if(required&&(command.error||command.exitCode!==0))throw Error(label+' failed: '+(command.error||'exit '+command.exitCode)+'; see '+out);
    return {stdout,stderr,...command};
  }
  try{
    const game=resolve(root,'web/cpp/game'),common=resolve(root,'../../common');
    const sources=component.sources.map(file=>resolve(game,file)).concat(resolve(import.meta.dirname,component.fixture));
    const walk=dir=>readdirSync(dir,{withFileTypes:true}).flatMap(entry=>entry.isDirectory()?walk(resolve(dir,entry.name)):[resolve(dir,entry.name)]);
    const headers=[...walk(game),...walk(resolve(root,'portable/sdl')),...walk(resolve(root,'web/cpp/multiplayer'))].filter(path=>/\.(h|hpp|inc)$/.test(path));
    for(const path of [...sources,...headers,resolve(import.meta.filename)])observe(path);
    for(const path of walk(resolve(common,'include')).filter(path=>/\.(h|hpp|inc)$/.test(path)))observe(path);
    if(fontDirectory){
      const files = {};
      for(const filename of ['font0.bin','font1.bin','font2.bin','font3.bin','cp932.bin','blend4444.bin']){
        const file = resolve(fontDirectory, filename);
        observe(file);
        files[filename] = {sha256:observed.get(file), bytes:readFileSync(file).length};
      }
      receipt.assets = {directory:fontDirectory, files, digest:hash(JSON.stringify(files)), stable:false};
    }
    if(lane!=='ordinary'){
      observe(resolve(common,'core/netplay/RollbackJournal.cpp'));
    }
    receipt.sourceFiles=Object.fromEntries([...observed].sort(([a],[b])=>a.localeCompare(b))
      .map(([path,digest])=>[relative(root,path).replaceAll('\\','/'),digest]));
    receipt.sourceDigest=hash(JSON.stringify(receipt.sourceFiles));
    receipt.toolchain.compilerSha256=hash(readFileSync(compiler));
    const compilerConfig=resolve(sdk,'bin/clang++.cfg');
    if(existsSync(compilerConfig))receipt.toolchain.compilerConfigSha256=hash(readFileSync(compilerConfig));
    receipt.toolchain.version=(await run('compiler-version',compiler,['--version'])).stdout.trim();
    for(const [name,path] of [['game',root],['common',common]]){
      receipt.identity[name]={path,
        head:(await run(name+'-head','git',['-C',path,'rev-parse','HEAD'],{required:false})).stdout.trim(),
        status:(await run(name+'-status','git',['-C',path,'status','--porcelain=v1','--untracked-files=normal'],{required:false})).stdout,
      };
    }
    const flags=['-I'+resolve(common,'include'),'--target=wasm32-wasip1','-std=c++17','-O2','-g0','-UNDEBUG','-ffp-contract=off',
      '-fno-strict-aliasing','-fno-exceptions','-fno-rtti'];
    for(const variant of lane==='all'?['ordinary','multiplayer']:[lane]){
      checkSources();
      const wasm=resolve(out,name+'-'+variant+'.wasm');
      const extra=variant!=='ordinary'?['-DTH11_MULTIPLAYER=1']:[];
      const compileSources=variant==='multiplayer'?sources.concat(resolve(common,'core/netplay/RollbackJournal.cpp')):sources;
      const args=[...flags,...extra,...compileSources,'-Wl,-z,stack-size=2097152','-Wl,--max-memory=268435456','-o',wasm];
      await run(variant+'-compile',compiler,args);
      checkSources();
      const wasmBytes=readFileSync(wasm),result={lane:variant,wasm,sha256:hash(wasmBytes),bytes:wasmBytes.length,passed:false};
      receipt.lanes.push(result);save();
      const execution=await run(variant+'-execute',process.execPath,[resolve(import.meta.filename),name,'--run-wasm',wasm,'--lane',variant,...(fontDirectory?['--font-dir',fontDirectory]:[])]);
      const expected=component.expected(variant);
      const match=execution.stdout.match(expected);
      if(!match)throw Error('Missing '+variant+' component completion marker');
      result.groups=Number(match[1]);result.checks=Number(match[2]);result.passed=true;save();
      process.stdout.write(execution.stdout);
    }
    checkSources();receipt.sourceStable=true;
    if(receipt.assets)receipt.assets.stable=true;
    receipt.passed=receipt.lanes.length===(lane==='all'?2:1)&&receipt.lanes.every(item=>item.passed);
  }catch(error){receipt.error=error?.stack||String(error);process.exitCode=1;console.error(String(error));}
  finally{receipt.completedAt=new Date().toISOString();save();console.log(name+' component receipt: '+resolve(out,'receipt.json'));}
}
