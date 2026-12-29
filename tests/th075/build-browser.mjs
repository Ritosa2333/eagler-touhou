import {resolve} from 'node:path';
import {buildTh075Runtime} from '../../tools/build/th075-runtime.mjs';
import {targets,root} from '../../tools/ports/inputs.mjs';

const variant=process.argv.find(value=>value.startsWith('--variant='))?.slice(10)??'normal';
if(!['normal','multiplayer'].includes(variant))throw Error('Choose one th075 variant');
const [{directory}]=targets({game:'th075',variant});
const web=resolve(root,directory,'web');
if(variant==='multiplayer')process.argv.push('--multiplayer');
await buildTh075Runtime(resolve(root,directory), variant, {
  inputs:[import.meta.filename],
  sources:[
    resolve(import.meta.dirname,'browser-probes.cpp'),
    resolve(import.meta.dirname,variant === 'multiplayer' ? '../netplay/th075/rollback-snapshot.cpp' : 'local-seats.cpp'),
  ],
  replace:variant === 'multiplayer' ? resolve(web,'cpp/sdl/Multiplayer.cpp') : undefined,
  flags:['-I'+resolve(web,'cpp'),'-fno-access-control'],
});
