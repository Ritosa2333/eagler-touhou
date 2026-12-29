import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {targets,root} from '../../tools/ports/inputs.mjs';

const variant=process.argv.find(value=>value.startsWith('--variant='))?.slice(10)??'normal';
if(!['normal','multiplayer'].includes(variant))throw Error('Choose one th075 variant');
const [{directory}]=targets({game:'th075',variant});
const web=resolve(root,directory,'web');
if(variant==='multiplayer')process.argv.push('--multiplayer');
const {compile,link,flags,run,out}=await import(pathToFileURL(resolve(web,'scripts/build-sdl.mjs')));
const objects=await compile();
const probes=resolve(import.meta.dirname,'browser-probes.cpp');
const extra=async(source,name)=>{
 const object=resolve(out,'objects',name+'.o');
 await run([...flags,'-I'+resolve(web,'cpp'),'-fno-access-control','-c',source,'-o',object]);
 return object;
};
objects.set(probes,await extra(probes,'browser-probes'));
if(variant==='multiplayer'){
 const source=resolve(web,'cpp/sdl/Multiplayer.cpp');
 if(!objects.has(source))throw Error('TH075 multiplayer is missing from the build');
 objects.set(source,await extra(resolve(import.meta.dirname,'../netplay/th075/rollback-snapshot.cpp'),'rollback-snapshot'));
}
const loader=resolve(out,'th075-harness.mjs');
await link(objects.values(),loader);
console.log(loader);
