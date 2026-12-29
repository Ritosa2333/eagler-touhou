import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {runInNewContext} from 'node:vm';
import {targets} from '../../../tools/ports/inputs.mjs';

for (const {directory,variant} of targets({game:'th075',variant:process.env.EAGLER_PORT_CHECK_VARIANT})) {
 const {CONTENT_SCHEMA,parseContentBundle,openContentBundle,gameplayIdentityFromEntries}=await import('../../../'+directory+'/portable/content-bundle.mjs');
 function fixture(change=()=>{}){
   const values=[Buffer.from('glyphs'),Buffer.alloc(16)];
   const files=values.map((bytes,index)=>({path:index?'/music/catalog.bin':'/fonts/original-glyphs.bin',offset:index?values[0].length:0,bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')}));
   change(files);const json=Buffer.from(JSON.stringify({schema:CONTENT_SCHEMA,files})),head=Buffer.alloc(12);head.write('E75DATA1');head.writeUInt32LE(json.length,8);
   const result=Buffer.concat([head,json,...values]);return result.buffer.slice(result.byteOffset,result.byteOffset+result.byteLength);
 }
 test(`th075/${variant} DATA from another Window realm is valid and lazily verifies resource hashes`,async()=>{
   const bytes=new Uint8Array(fixture()),foreign=runInNewContext('new ArrayBuffer('+bytes.length+')');
   new Uint8Array(foreign).set(bytes);assert.equal(foreign instanceof ArrayBuffer,false);
   const data=parseContentBundle(foreign);assert.equal(new TextDecoder().decode(await data.read('/fonts/original-glyphs.bin')),'glyphs');
   await assert.rejects(data.read('/fonts/missing.bin'),/not declared/);
 });
 test(`th075/${variant} reject unsafe, duplicate, overlapping and truncated resource indices`,()=>{
   assert.throws(()=>parseContentBundle(fixture(files=>files[0].path='/resources/base/../secret.z')),/entry/);
   assert.throws(()=>parseContentBundle(fixture(files=>files[1].path=files[0].path)),/entry/);
   assert.throws(()=>parseContentBundle(fixture(files=>files[1].offset=0)),/entry/);
   assert.throws(()=>parseContentBundle(fixture().slice(0,-1)),/entry/);
 });
 test(`th075/${variant} corrupt resource bytes fail at the read boundary`,async()=>{
   const buffer=fixture();new Uint8Array(buffer)[buffer.byteLength-1]=1;
   await assert.rejects(parseContentBundle(buffer).read('/music/catalog.bin'),/Corrupt/);
 });

 if(variant==='normal')test(`th075/${variant} font-free DATA uses shared runtime fonts and keeps the music catalog`,async()=>{
   const catalog=Buffer.alloc(16,1);
   const json=Buffer.from(JSON.stringify({schema:CONTENT_SCHEMA,files:[{
     path:'/music/catalog.bin',offset:0,bytes:catalog.length,
     sha256:createHash('sha256').update(catalog).digest('hex'),
   }]}));
   const head=Buffer.alloc(12);head.write('E75DATA1');head.writeUInt32LE(json.length,8);
   const bytes=Buffer.concat([head,json,catalog]);
   const bundle=parseContentBundle(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length));
   assert.deepEqual(bundle.paths,['/music/catalog.bin']);
   assert.deepEqual(Buffer.from(await bundle.read('/music/catalog.bin')),catalog);
 });
 if(variant==='multiplayer'){
 test(`th075/${variant} Blob DATA reads its index and only the requested resource slice`,async()=>{
   const blob=new Blob([fixture()]),reads=[];
   const source={size:blob.size,slice(start,end){reads.push([start,end]);return blob.slice(start,end);}};
   const bundle=await openContentBundle(source);
   assert.equal(reads.length,2);
   assert.deepEqual(reads[0],[0,12]);
   const headerEnd=reads[1][1];assert.ok(headerEnd<blob.size);
   assert.equal(new TextDecoder().decode(await bundle.read('/fonts/original-glyphs.bin')),'glyphs');
   assert.deepEqual(reads.at(-1),[headerEnd,headerEnd+6]);
 });

 test(`th075/${variant} gameplay identity orders paths independently of import order`,async()=>{
   const entries=[['/resources/base/b.z','b'.repeat(64)],['/resources/base/a.z','a'.repeat(64)]];
   const expected='eagler-touhou/th075-netplay/1:'+createHash('sha256').update(JSON.stringify([...entries].reverse())).digest('hex');
   assert.equal(await gameplayIdentityFromEntries(entries),expected);
 });
 }
}
