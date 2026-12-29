import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {targets,root} from '../../tools/ports/inputs.mjs';

const variant=process.argv.find(value=>value.startsWith('--variant='))?.slice(10)??'normal';
if(!['normal','multiplayer'].includes(variant))throw Error('Choose one th05 variant');
const [{directory}]=targets({game:'th05',variant});
process.env.TH05_OUTPUT??='artifacts/test-runtime';
const {compile,link,flags,out,emcc}=await import(pathToFileURL(resolve(root,directory,'scripts/build-eagler.mjs')));
const objects=await compile();
const probe=resolve(out,'objects/BrowserNativeTests.o');
const defines=[],options=[];
if(variant==='multiplayer'){
 defines.push('-DTH05_MULTIPLAYER=1');
 options.push('--profiling-funcs');
}else{
 // Wrap only the calls made by the PC-98 trace driver. The game objects are unchanged.
 const methods={
  Random:'_ZN4th5w8original6RandomEv',
  Fixed:'_ZN4th5w6CLaser13AddLaserFixedEiffPfffii',
  Moving:'_ZN4th5w6CLaser16AddLaserShootOutEffPffif',
  Knife:'_ZN4th5w12CKnifeBullet9AddBulletEffffi',
  Large:'_ZN4th5w12CLargeBullet9AddBulletEffiffibPNS_19strENEMY_SHOOT_INFOE',
  Shinki:'_ZN4th5w13CShinkiBullet9AddBulletEffiff',
  Curve:'_ZN4th5w14CCurvingBullet9AddBulletEffffh',
 };
 for(const [call,symbol] of Object.entries(methods)){
  defines.push('-Dreal'+call+'=__real_'+symbol,'-Dtrace'+call+'=__wrap_'+symbol);
  options.push('-Wl,--wrap='+symbol);
 }
}
await emcc([...flags,...defines,'-fno-access-control','-c',resolve(import.meta.dirname,'BrowserNativeTests.cpp'),'-o',probe]);
await link([...objects,probe,...options],true);
