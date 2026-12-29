import {stageInputs} from '../../../runtime/stage-inputs.mjs';
import assert from 'node:assert/strict';import {memory,string,root} from './helpers.mjs';
export function preloadStage(c,stage,character){
 return stageInputs(c,{root, archive: process.env.TH15_TEST_ARCHIVE, memory, string},read => {
 const fixture=c.stage_assets_create(),strings=c.allocate(256),owned=[],files=new Map();
 function add(name){if(!files.has(name))files.set(name,read(name));return files.get(name);}
 function walk(name){if(files.has(name))return;const data=add(name);let p=36,limit=36+data.readUInt16LE(6);function names(){let count=data.readUInt32LE(p+4);p+=8;const list=[];while(count--){const end=data.indexOf(0,p);assert.ok(end>=p&&end<limit);list.push(data.toString('ascii',p,end));p=end+1;}p=(p+3)&~3;return list;}if(p<limit&&data.toString('ascii',p,p+4)==='ANIM')for(const n of names())add(n);if(p<limit&&data.toString('ascii',p,p+4)==='ECLI')for(const n of names())walk(n);}
 try{for(const name of ['ascii.anm','text.anm','front.anm','bullet.anm','effect.anm','pl0'+character+'.anm','pl0'+character+'.sht','st0'+stage+'.std','st0'+stage+'logo.anm','st0'+stage+String.fromCharCode(97+character)+'.msg'])add(name);const std=files.get('st0'+stage+'.std');add(std.toString('ascii',16,std.indexOf(0,16)));walk('st0'+stage+'.ecl');for(const[name,data]of files){const p=c.allocate(data.length);owned.push(p);memory(c,p,data.length).set(data);memory(c,strings,name.length+1).set(Buffer.from(name+'\0'));c.stage_assets_file(fixture,strings,p,data.length);}assert.equal(c.stage_assets_load(fixture,stage,character),1,string(c,c.stage_assets_error(fixture)));return {fixture,close(){c.stage_assets_delete(fixture);for(const p of owned)c.release(p);c.release(strings);}};}catch(error){c.stage_assets_delete(fixture);for(const p of owned)c.release(p);c.release(strings);throw error;}
 });
}
