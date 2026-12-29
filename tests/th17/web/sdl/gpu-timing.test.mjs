import test from 'node:test';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {web} from '../target.mjs';

const {gpuTiming}=await import(pathToFileURL(resolve(web,'sdl-runtime/gpu-timing.mjs')));
function device(){let disjoint=false,available=false;const deleted=[],queries=[];const ext={GPU_DISJOINT_EXT:1,TIME_ELAPSED_EXT:2};return {deleted,queries,ready(v){available=v;},disjoint(v){disjoint=v;},getExtension:()=>ext,isContextLost:()=>false,getQuery:()=>null,getParameter:()=>{const v=disjoint;disjoint=false;return v;},createQuery(){const q={};queries.push(q);return q;},beginQuery(){},endQuery(){},deleteQuery(q){deleted.push(q);},QUERY_RESULT_AVAILABLE:3,QUERY_RESULT:4,getQueryParameter(q,p){assert.ok(p===3||available,'Never read an unavailable GPU result');return p===3?available:12500000;}};}
const frames=(monitor,n)=>{for(let i=0;i<n;i++){monitor.begin();monitor.end();}};
test('unavailable GPU timers report missing instead of zero',()=>{const monitor=gpuTiming({getExtension:()=>null});frames(monitor,240);assert.equal(monitor.value(),null);monitor.close();});
test('GPU samples are sparse, asynchronous, and bounded when the driver stalls',()=>{const gl=device(),monitor=gpuTiming(gl);frames(monitor,600);assert.equal(gl.queries.length,3);assert.equal(monitor.value(),null);gl.ready(true);frames(monitor,60);assert.equal(monitor.value(),12.5);assert.equal(gl.deleted.length,3);monitor.close();assert.equal(gl.deleted.length,4);});
test('a disjoint GPU clock discards pending and cached measurements',()=>{const gl=device(),monitor=gpuTiming(gl);frames(monitor,60);gl.ready(true);frames(monitor,60);assert.equal(monitor.value(),12.5);gl.disjoint(true);frames(monitor,1);assert.equal(monitor.value(),null);monitor.close();});
test('an external profiler keeps ownership of its active query',()=>{const gl=device();gl.getQuery=()=>({});gl.endQuery=()=>assert.fail('Must not end an external query');const monitor=gpuTiming(gl);frames(monitor,121);assert.equal(gl.queries.length,0);assert.equal(monitor.value(),null);monitor.close();});
