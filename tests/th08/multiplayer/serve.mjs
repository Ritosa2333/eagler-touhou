import {readSdlArtifacts} from '../../../common/tools/read-sdl-build.mjs';
import {readFileSync,writeFileSync,existsSync,readdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {createPresentationLabServer} from '../../../common/testkit/presentation-lab/server-core.mjs';
import {createRuntimeManifest} from '../../../ports/th08-mp/portable/package-eagler.mjs';

const root=resolve(process.env.TH08_MP_OWNER||resolve(import.meta.dirname,'../../../ports/th08-mp'));
const workspace=resolve(process.env.EAGLER_WORKSPACE||root+'/../..');
const fixture=process.env.TH08_MP_FIXTURES==='1';
const buildRoot=resolve(process.env.TH08_MP_BUILD_ROOT||
  resolve(root,'web/artifacts',fixture?'multiplayer-fixtures':'multiplayer'));
const build=JSON.parse(readFileSync(resolve(buildRoot,'build.json')));
if(build.variant!==(fixture?'multiplayer-fixtures':'multiplayer'))throw Error('Build the requested TH08 multiplayer variant first');
const {program}=readSdlArtifacts(root,buildRoot,'th08',build);
const files=new Map([
  ['/','smoke.html'],['/smoke.mjs','smoke.mjs'],
].map(([url,name])=>[url,resolve(import.meta.dirname,name)]));
for(const name of [program.loader,program.wasm]){
 files.set('/'+name,resolve(buildRoot,name));
 files.set('/runtime/'+name,resolve(buildRoot,name));
}
const data=process.env.TH08_MP_DATA||resolve(workspace,'games/web-content/th08/th08.dat');
if(!existsSync(data))throw Error('Set TH08_MP_DATA to your retail th08.dat; diagnostic tests never bundle retail DATA');
files.set('/input/th08.dat',data);
const ogg=process.env.TH08_MP_OGG;
if(ogg)for(const name of readdirSync(ogg).filter(name=>/^th08_\d+\.ogg$/.test(name)))
 files.set('/input/bgm/'+name,resolve(ogg,name));
files.set('/host.html',resolve(import.meta.dirname,'runtime-host.html'));
// The production shell binds admission to this build identity. Keep the local
// host lane on the same manifest contract as a packaged Runtime.
const hostManifest=resolve(buildRoot,'host-runtime-manifest.json');
writeFileSync(hostManifest,JSON.stringify(createRuntimeManifest({game:'th08',build,presentationLab:false,multiplayer:true})));
files.set('/runtime/manifest.json',hostManifest);
files.set('/runtime/resources.json',resolve(import.meta.dirname,'host-resources.json'));
for(const file of ['th08.html','shell.mjs','startup-branding.mjs','directory-keyboard.mjs','eagler-host.mjs','save-storage.mjs','multiplayer-host.mjs','practice.mjs','practice-config.mjs','practice-sections.mjs','midi-worklet.mjs'])
 files.set('/runtime/'+file,resolve(root,'web/sdl-runtime',file));
files.set('/runtime/runtime-inbox.mjs',resolve(process.env.EAGLER_COMMON_ROOT??resolve(root,'../../common'),'browser/runtime-inbox.mjs'));
files.set('/runtime/motion-replay.mjs',resolve(root,'portable/browser/motion-replay.mjs'));
files.set('/runtime/adonis-calibration.mjs',resolve(process.env.EAGLER_COMMON_ROOT??resolve(root,'../../common'),'browser/adonis-calibration.mjs'));
for(const name of ['multiplayer-host.mjs','adonis-calibration.mjs'])
 files.set('/'+name,files.get('/runtime/'+name));
files.set('/fonts/msgothic.ttc',process.env.TH08_MP_FONT||resolve(workspace,'games/th06/msgothic.ttc'));
const fontAssets=process.env.TH08_MP_FONT_ASSETS||resolve(root,'build-eagler/fonts');
for(const name of ['blend.bin','cp932.bin'])files.set('/fonts/'+name,resolve(fontAssets,name));
for(const path of files.values())if(!existsSync(path))throw Error('Missing smoke resource: '+path);
const port=Number(process.env.PORT||(fixture?8140:8139));
const {server,start}=createPresentationLabServer({port,files,identity:{game:'th08',variant:build.variant,program,wasm:build.sha256,scope:fixture?'diagnostic native cooperation fixtures, no transport acceptance':'local native HUD smoke, no transport acceptance'}});
server.on('listening',()=>{
 console.log('TH08 multiplayer smoke http://127.0.0.1:'+port);
 process.send?.({type:'ready',port:server.address().port});
});
start();
