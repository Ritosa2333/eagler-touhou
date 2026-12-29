import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../../../ports/th128');
const candidate=process.env.TH128_HUMAN_BUG_SITE?path.resolve(process.env.TH128_HUMAN_BUG_SITE):path.join(root,'site');
const source=fs.readFileSync(path.join(candidate,'play.mjs'),'utf8');
const record=JSON.parse(fs.readFileSync(path.join(candidate,'runtime/bullet-type9-profile.json'),'utf8'));
function body(name){const match=new RegExp('(?:async )?function '+name+'\\(').exec(source);assert.ok(match,'missingproductionfunction '+name);const start=match.index,open=source.indexOf('{',source.indexOf(')',start));let depth=0,quote=null,escaped=false;for(let index=open;index<source.length;++index){const character=source[index];if(quote){if(escaped)escaped=false;else if(character==='\\')escaped=true;else if(character===quote)quote=null;continue;}if(character==="'"||character==='"'||character==='`'){quote=character;continue;}if(character==='{')++depth;if(character==='}'&&--depth===0)return source.slice(start,index+1);}throw Error('unterminated '+name);}
function helpers(supportedBulletTypes = [9]) {
  const names = ['preparedType9Profile','type9ProfileBytesFromRecord','loadType9ProfileForWorld','supportsBulletType9'];
  const source = names.map(body).join('\n') + '\nreturn {' + names.join(',') + '};';
  const state = {module: {_th128_world_add_bullet_profile(){}}};
  return new Function('crypto','state','flowCapabilities',source)(globalThis.crypto,state,()=>({supportedBulletTypes}));
}
test('the built-in type9 profile agrees with the published record and needs type9 capability',()=>{
  const helper=helpers();
  assert.deepEqual(helper.preparedType9Profile(),record);
  assert.equal(helper.supportsBulletType9(),true);
  assert.equal(helpers([8]).supportsBulletType9(),false);
  assert.equal(record.sha256,'6597ee65d7f9d92a503164ea438f0e1b61e133f1e647a6da6be2c55bfcb2cf81');
});
test('original type9 bytes decode unchanged including ANM44 and all16 colors',async()=>{const bytes=await helpers().type9ProfileBytesFromRecord(record);assert.equal(Buffer.from(bytes).toString('hex'),record.hex);const words=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);assert.equal(words.getInt32(0,true),44);assert.equal(words.getInt32(4,true),160);assert.equal(words.getFloat32(260,true),2.4000000953674316);assert.equal(words.getFloat32(264,true),16);assert.equal(words.getInt32(280,true),0);});
test('malformed type9 provenance and payload reject before native allocation',async()=>{const helper=helpers();for(const changed of [{...record,type:8},{...record,sourceAddress:'0x004b3b50'},{...record,bytes:284},{...record,sha256:'0'.repeat(64)},{...record,hex:record.hex.slice(2)},{...record,hex:'00'+record.hex.slice(2)}])await assert.rejects(helper.type9ProfileBytesFromRecord(changed));});
test('load submits type9 bytes to the native export interface and frees its input',async()=>{const calls=[],freed=[];let memoryBytes;const module={_th128_world_add_bullet_profile(type,pointer,size){calls.push([type,pointer,size]);return 1;},_free(pointer){freed.push(pointer);},UTF8ToString:value=>value,_th128_world_error:()=>''};assert.equal(await helpers().loadType9ProfileForWorld({supports:()=>true,readProfile:async()=>record,module,memory:bytes=>{memoryBytes=bytes;return 64;}}),true);assert.deepEqual(calls,[[9,64,288]]);assert.equal(Buffer.from(memoryBytes).toString('hex'),record.hex);assert.deepEqual(freed,[64]);});
test('native rejection is not relabeled success and unsupported core makes no calls',async()=>{const helper=helpers();let reads=0,freed=0;assert.equal(await helper.loadType9ProfileForWorld({supports:()=>false,readProfile:async()=>{++reads;return record;},module:{},memory:()=>assert.fail('unexpectedallocation')}),false);assert.equal(reads,0);const module={_th128_world_add_bullet_profile:()=>0,_free:()=>++freed,UTF8ToString:value=>value,_th128_world_error:()=> 'actualprofiledeclined'};await assert.rejects(helper.loadType9ProfileForWorld({supports:()=>true,readProfile:async()=>record,module,memory:()=>64}),/actualprofiledeclined/);assert.equal(freed,1);});
