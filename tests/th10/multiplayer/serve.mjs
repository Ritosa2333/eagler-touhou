import {frozenProgram, program} from './program.mjs';
import {readFileSync,existsSync} from 'node:fs';
import {resolve} from 'node:path';
import {createPresentationLabServer,sha256} from '../../../common/testkit/presentation-lab/server-core.mjs';
const root=resolve(process.env.TH10_MP_OWNER||resolve(import.meta.dirname,'../../../ports/th10-mp'));
const workspace=resolve(process.env.EAGLER_WORKSPACE||root+'/../..');
const profile=process.env.TH10_MP_PROFILE||'multiplayer';
if(!['multiplayer','multiplayer-fixtures'].includes(profile))throw Error('Invalid MP test profile');
const buildRoot=resolve(process.env.TH10_MP_BUILD_ROOT||resolve(root,'web/artifacts',profile));
const fixtureRoot=resolve(process.env.TH10_MP_FIXTURE_ROOT||import.meta.dirname);
const build=JSON.parse(readFileSync(resolve(buildRoot,'build.json')));
if(build.variant!=='multiplayer')throw Error('Build --multiplayer first');
const source = frozenProgram(buildRoot);
const wasm = resolve(buildRoot, source.wasm);
if (sha256(readFileSync(wasm)) !== build.sha256 ||
    sha256(readFileSync(resolve(buildRoot, source.loader))) !== build.loaderSha256)
  throw Error('Stale multiplayer program');
const files=new Map([
 ['/','smoke.html'],['/smoke.mjs','smoke.mjs'],['/performance-driver.mjs','performance-driver.mjs'],['/replay-robot.mjs','replay-robot.mjs'],
 ['/replay-audio-seek.mjs','replay-audio-seek.mjs'],
 ['/graph-storage.mjs','graph-storage.mjs'],['/model-quad-oracle.mjs','model-quad-oracle.mjs'],
 ['/camera-math-oracle.mjs','camera-math-oracle.mjs'],
 ['/initial-capture-batch.mjs','initial-capture-batch.mjs'],
 ['/network-gap-tail.mjs','network-gap-tail.mjs'],
 ['/raf-deadline-guard.mjs','raf-deadline-guard.mjs'],
 ['/raf-dispatch-delay.mjs','raf-dispatch-delay.mjs'],
 ['/fixed-work-probe.mjs','fixed-work-probe.mjs'],
 ['/callback-work-timing.mjs','callback-work-timing.mjs'],
 ['/transport-trace.mjs','transport-trace.mjs'],
 ['/touch-frontier-oracle.mjs','touch-frontier-oracle.mjs'],
 ['/live-motion-capture.mjs','live-motion-capture.mjs'],
 ['/live-motion-analysis.mjs','live-motion-analysis.mjs'],
 ['/live-motion-texture-guards.mjs','live-motion-texture-guards.mjs'],
].map(([url,name])=>[url,resolve(fixtureRoot,name)]));
files.set('/' + program.loader, resolve(buildRoot, source.loader));
files.set('/' + program.wasm, wasm);
files.set('/input/th10.dat',process.env.TH10_MP_DATA||resolve(workspace,'games/web-content/th10/th10.data'));
const musicAssets=process.env.TH10_MP_MUSIC_ASSETS==='1';
if(musicAssets)for(let track=0;track<18;++track){
 const name='th10_'+String(track).padStart(2,'0')+'.ogg';
 files.set('/bgm-ogg/'+name,resolve(workspace,'games/web-content/th10/bgm-ogg',name));
}
files.set('/fonts/msgothic.ttc',process.env.TH10_MP_FONT||resolve(workspace,'games/th06/msgothic.ttc'));
for(const name of ['blend.bin','codepages.bin'])files.set('/fonts/'+name,resolve(process.env.TH10_MP_FONT_ASSETS||resolve(root,'build-eagler/fonts'),name));
for(const path of files.values())if(!existsSync(path))throw Error('Missing smoke resource: '+path);
const port=Number(process.env.PORT||8138);
// /build.json is the common server's reserved identity endpoint; pass the
// source identity there rather than shadowing it with a file-map entry.
const {server,start}=createPresentationLabServer({port,files,identity:{game:'th10',variant:'multiplayer',
 profile,sha256:build.sha256,sourceDigest:build.sourceDigest,wasm:build.sha256,musicAssets,
 scope:'local native gameplay smoke, no transport acceptance'}});
server.on('listening',()=>{
 const actual=server.address().port;
 console.log('TH10 multiplayer smoke http://127.0.0.1:'+actual);
 if(process.send)process.send({type:'ready',port:actual,profile,sha256:build.sha256});
});
start();
