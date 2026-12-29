import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {pathToFileURL,fileURLToPath} from 'node:url';
const R=fileURLToPath(new URL('../../../../ports/th128/',import.meta.url));
const target=R+'/site/runtime/world-presentation.mjs',product=fs.existsSync(target)?await import(pathToFileURL(target)):{};
const read=module=>{assert.equal(typeof product.readWorldDrawRecords,'function','typed World presentation reader missing');return product.readWorldDrawRecords(module);};
const fields=['id','parent','bank','sprite','entry','layer','mode','anchorX','anchorY','blend','flags','flags2','color','secondary','script','clock','visualTicks','width','height','x','y','z','rotation','sx','sy','u','v','uvScaleX','uvScaleY','u0','v0','u1','v1','rx','ry'];
function encoded(records,{mixed=false}={}){
 const heap=new Uint8Array(64*1024*1024),header=new Float64Array(heap.buffer,64,8),rows=new Float64Array(heap.buffer,128,records.length*39);
 const refs=records.map((record,index)=>{
  if(mixed&&record.geometry)return record;
  for(let k=0;k<fields.length;k++)rows[index*39+k]=record[fields[k]]??0;
  rows[index*39+35]=record.effectSystem==='unified-primary'?1:0;rows[index*39+36]=record.stageSurface==='main'?2:record.stageSurface==='stage'?1:0;
  const passes=[null,'hostile-bullets','hostile-lasers','player','items','frozen-bullets','original-percent-hud','original-freeze-reward-panel','original-fps','original-menu-font0','original-pause-shade','original-pause-backdrop','original-pause-front','playerShotGroup','original-spell-bonus'];
  rows[index*39+37]=Math.max(0,passes.indexOf(record.drawPass??null));rows[index*39+38]=Object.hasOwn(record,'effectSystem')?0:1;return index;
 });
 // Test packet includes slots for all records; use only non-geometry fixture in invariance case.
 const text=Buffer.from(JSON.stringify(refs)),side=128+records.length*39*8;heap.set(text,side);header.set([0x54483131,1,records.length,39,128,side,text.length,0]);
 return{heap,header,rows,module:{HEAPU8:heap,_th128_world_draw_packet:()=>64,_th128_world_bullet_draw_error:()=>'',UTF8ToString:p=>typeof p==='string'?p:Buffer.from(heap.subarray(p,heap.indexOf(0,p))).toString()}};
}
const row={id:8,parent:0,bank:0,sprite:33,effectSystem:'unified-primary',entry:0,layer:13,mode:0,anchorX:0,anchorY:0,blend:1,flags:6,flags2:0,color:4294967295,secondary:0,script:3,clock:2,visualTicks:2,width:16,height:16,x:120.12345886230469,y:200,z:0,rotation:0,sx:1,sy:1,u:0,v:0,uvScaleX:1,uvScaleY:1,u0:.25,v0:.25,u1:.5,v1:.5,rx:0,ry:0};
function json9(value){return Number.isInteger(value)?value:Number(value.toPrecision(9));}
const expected=Object.fromEntries(Object.entries(row).map(([k,v])=>[k,typeof v==='number'?json9(v):v]));
test('typed World record preserves original general9 floats and every sprite field',()=>{assert.deepEqual(read(encoded([row]).module),[expected]);});
test('malformed header bounds version stride and nonfinite values are rejected',()=>{
 for(const [index,value]of [[0,0],[1,3],[2,65537],[3,8],[4,67108864],[5,-1],[6,67108864]]){
  const h=encoded([row]);h.header[index]=value;assert.throws(()=>read(h.module),/packet|bounds|schema|stride|budget/i);
 }
 const h=encoded([row]);h.rows[20]=NaN;assert.throws(()=>read(h.module),/finite|packet/i);
});
test('invalid sidecar references and enum values stop presentation',()=>{
 const h=encoded([row]);h.rows[37]=99;assert.throws(()=>read(h.module),/enum|packet/i);
 const q=encoded([row]);q.heap[q.header[5]+1]=57;assert.throws(()=>read(q.module),/reference|packet/i);
});
test('legacy runtime uses unchanged JSON path and propagates its native draw error',()=>{
 const m={_th128_world_bullet_draws:()=>JSON.stringify([expected]),UTF8ToString:x=>x,_th128_world_bullet_draw_error:()=>''};assert.deepEqual(read(m),[expected]);
 m._th128_world_bullet_draw_error=()=>'native error';assert.throws(()=>read(m),/native error/);
});
function encodedRing(){
 const h=encoded([{...row,mode:9}]), rowsStart=160,start=rowsStart+39*8;
 const vertices=Array.from({length:4},(_,i)=>[345.5078125+i,-12.543210983276367,0,1,.125,.75,0xff8012ff]);
 const text=Buffer.from('[[0,2,0,4,0,0]]'),side=start+vertices.length*7*8;
 new Float64Array(h.heap.buffer,rowsStart,39).set(h.rows.slice());
 new Float64Array(h.heap.buffer,start,vertices.length*7).set(vertices.flat());
 new Float64Array(h.heap.buffer,64,10).set([0x54483131,2,1,39,rowsStart,side,text.length,0,start,vertices.length]);
 h.heap.set(text,side);return h;
}
test('packed ANM ring vertices preserve the original scalar values and do not alias native memory',()=>{
 const h=encodedRing(),[record]=product.readWorldDrawRecords(h.module,{fastNumbers:true});
 assert.deepEqual(record.geometry,{kind:'anm-ring',vertices:[345.507812,346.507812,347.507812,348.507812].map(x=>
   ({x,y:-12.543211,z:0,rhw:1,u:.125,v:.75,color:0xff8012ff}))});
 h.heap.fill(0);assert.equal(record.geometry.vertices[0].color,0xff8012ff);
});
test('renderer-only ring reuse verifies exact native vertices and never borrows WASM memory',()=>{
 const h=encodedRing(),paint=()=>product.readWorldDrawRecords(h.module,{fastNumbers:true,reuseRings:true})[0].geometry;
 const first=paint();assert.equal(paint(),first);
 assert.ok(Object.isFrozen(first)&&Object.isFrozen(first.vertices)&&Object.isFrozen(first.vertices[0]));
 assert.notEqual(read(h.module)[0].geometry,first,'ordinary consumers get their own geometry');
 const vertices=new Float64Array(h.heap.buffer,160+39*8,28);
 vertices[2]=-0;
 const updated=paint();assert.notEqual(updated,first);assert.ok(Object.is(updated.vertices[0].z,-0));
 vertices[0]=NaN;assert.throws(paint,/vertex value/);assert.equal(first.vertices[0].x,345.507812);
});
test('packed draw vertices reject bad bounds, ownership and non-finite input',()=>{
 const h=encodedRing(),extended=new Float64Array(h.heap.buffer,64,10);extended[9]=65537;
 assert.throws(()=>read(h.module),/vertices|vertex/);
 const j=encodedRing();j.heap[j.header[5]+6]=49;assert.throws(()=>read(j.module),/vertices|vertex/);
 const k=encodedRing();new Float64Array(k.heap.buffer,160+39*8,1)[0]=NaN;
 assert.throws(()=>read(k.module),/vertices|vertex/);
});
test('returned records detach from mutable native memory and preserve unsigned identity',()=>{
 const h=encoded([{...row,id:0x80000007}]),records=read(h.module);h.rows.fill(0);assert.equal(records[0].id,0x80000007);assert.equal(records[0].x,expected.x);
});

test('native general9 decimal half-way values round to even instead of Javascript precision ties',()=>{
 const h=encoded([{...row,x:345.5078125,rotation:.4814453125}]),r=read(h.module)[0];assert.equal(r.x,345.507812);assert.equal(r.rotation,.481445312);
});

test('trusted draw mode keeps exact native floats without per-scalar decimal formatting',()=>{
 const h=encoded([row]);const output=product.readWorldDrawRecords(h.module,{rawNumbers:true});
 assert.equal(output[0].x,row.x);assert.notEqual(output[0].x,expected.x);
 assert.equal(Math.fround(output[0].x),Math.fround(expected.x));
});

test('fast sprite mode preserves canonical general9 tie-even and unsigned fields',()=>{
 const h=encoded([{...row,x:345.5078125,rotation:.4814453125,id:0x80000007}]);const fast=product.readWorldDrawRecords(h.module,{fastNumbers:true}),legacy=read(h.module);
 assert.deepEqual(fast,legacy);assert.equal(fast[0].x,345.507812);assert.equal(fast[0].id,0x80000007);
});

test('packed coordinates avoid decimal string allocation on ordinary non-tie values',()=>{
 const coordinates=[Math.fround(-273.14523),Math.fround(480.39173),Math.fround(.000093018371),Math.fround(15.721929)];
 const h=encoded(coordinates.map(x=>({...row,x}))),expected=read(h.module);
 let formatted=0;const toPrecision=Number.prototype.toPrecision;let actual;
 try {
  Number.prototype.toPrecision=function(...args){++formatted;return toPrecision.apply(this,args);};
  actual=product.readWorldDrawRecords(h.module,{fastNumbers:true});
 } finally {Number.prototype.toPrecision=toPrecision;}
 assert.deepEqual(actual,expected);
 assert.equal(formatted,0);
});

test('fast packet decoding exactly matches general9 at rounding ties, decade boundaries and extreme magnitudes',()=>{
 const h=encoded([345.5078125,-345.5078125,.4814453125,-.4814453125,.9999999999999999,1.0000000000000002,
  99.99999999999999,100.00000000000001,1e-14,9.999999999999998e-15,1e-40,1e-320,
  1073741824.25,-900000000.1,0,-0].map(x=>({...row,x})));
 assert.deepEqual(product.readWorldDrawRecords(h.module,{fastNumbers:true}),read(h.module));
});

test('repeated packet values reuse exact decimal results despite collisions in their float32 projection',()=>{
 const values=[345.50781249,345.50781251,.4814453125];
 assert.equal(Math.fround(values[0]),Math.fround(values[1]));
 const h=encoded([...values,...values].map(x=>({...row,x})));
 const reference=read(h.module);
 assert.notEqual(reference[0].x,reference[1].x);
 assert.deepEqual(product.readWorldDrawRecords(h.module,{fastNumbers:true}),reference);
 const repeated=encoded([{...row,x:.4814453125}]);
 let formatted=0;
 const toExponential=Number.prototype.toExponential;
 try {
  Number.prototype.toExponential=function(...args){++formatted;return toExponential.apply(this,args);};
  assert.equal(product.readWorldDrawRecords(repeated.module,{fastNumbers:true})[0].x,.481445312);
 } finally { Number.prototype.toExponential=toExponential; }
 assert.equal(formatted,0);
});

const source=fs.readFileSync(R+'/site/play.mjs','utf8'),lo=source.indexOf('function maybeAutoHandoff(){'),hi=source.indexOf('\nfunction enterTitleMenu',lo);assert(lo>=0&&hi>lo);
test('natural stage handoff never displays capture-token debugging UI',async()=>{
 const elements=new Map(),find=s=>{if(!elements.has(s))elements.set(s,{hidden:true,textContent:''});return elements.get(s);};let loads=0;
 const state={autoFlow:true,worldMode:true,handoff:false,handoffFailed:false,pendingCarryToken:0,worldSnapshot:{stageTransition:{requested:true}},module:{_th128_world_capture_stage_carry:()=>7,UTF8ToString:x=>x},handoffGeneration:0,pressed:new Set(),shotMode:true};
 const selection={stage:{id:2}};const run=new Function('state','flowCapabilitiesReady','transitionSelection','handoffFailure','clock','resetHighFrameratePresentation','worldMovementInput','find','status','checkWorld','lastCheckWorldError',source.slice(lo,hi)+';return maybeAutoHandoff;')(state,()=>true,()=>selection,e=>{throw Error(e);},{reset(){}},()=>{},()=>{},find,()=>{},async()=>{loads++;state.stageSelection=selection;},'');
 run();await new Promise(resolve=>setImmediate(resolve));assert.equal(loads,1);assert.equal(find('#runtime-overlay').hidden,true,'no debug overlay during a natural carry');assert.equal(state.pendingCarryToken,0);assert.equal(state.handoff,false);
});
