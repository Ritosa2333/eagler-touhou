import assert from 'node:assert/strict';
import test from 'node:test';
import {WebGlRenderer} from '../../../ports/th128/site/runtime/renderer.mjs';
import {WebGlRenderer as NativeRenderer} from '../../../ports/th128/site/runtime/renderer-owned-ending-v2.mjs';

test('texture allocation failure closes bitmap and deletes provisional GPU texture',async()=>{
  let closed=0,deleted=0;
  const oldFetch=globalThis.fetch,oldBitmap=globalThis.createImageBitmap;
  globalThis.fetch=async()=>({ok:true,blob:async()=>({})});
  globalThis.createImageBitmap=async()=>({width:2,height:2,close:()=>closed++});
  const renderer=Object.create(WebGlRenderer.prototype);
  renderer.textures=new Map();
  renderer.gl={TEXTURE_2D:1,RGBA:2,UNSIGNED_BYTE:3,MAX_TEXTURE_SIZE:4,
    getParameter:()=>4096,createTexture:()=>({}),bindTexture:()=>{},
    texImage2D:()=>{throw new Error('injected allocation failure');},deleteTexture:()=>deleted++};
  try{
    await assert.rejects(()=>renderer.loadBank(24,{entries:[{index:0,width:2,height:2,name:'fixture',
      texture:{width:2,height:2,format:1,file:'textures/fixture.png'}}]},'http://127.0.0.1/assets/'),/allocation/);
    assert.equal(closed,1);
    assert.equal(deleted,1);
    assert.equal(renderer.textures.size,0);
  }finally{globalThis.fetch=oldFetch;globalThis.createImageBitmap=oldBitmap;}
});

test('native menu glyphs share one vertex upload and retain their atlas clamps and order',()=>{
  const uploads=[],draws=[];
  let clamp,activeTexture;
  const gl=new Proxy({
    NO_ERROR:0,getError:()=>0,createBuffer:()=>({}),
    bufferData(target,values){uploads.push([target,values.length]);},
    bindTexture(_target,texture){activeTexture=texture;},
    uniform4fv(_uniform,values){clamp=values.slice();},
    drawElements(_mode,count,_type,offset){draws.push({count,offset,clamp,texture:activeTexture});}
  },{get(target,key){return target[key]??(key.toUpperCase()===key?key:()=>{});}});
  const renderer=Object.create(NativeRenderer.prototype);
  Object.assign(renderer,{gl,canvas:{width:1280,height:960},indexedSprites:true,vertices:[],
    nativeMenuRasterSurface:{framebuffer:'menu'},
    textures:new Map([['11:0',{width:256,height:256,texture:'font'}]])});
  const rows=Array.from({length:24},(_,i)=>({
    bank:11,entry:0,sprite:i,mode:0,blend:i%2,flags:0,flags2:4,color:0xffffffff,
    x:80+i*8,y:100,width:8,height:8,sx:1,sy:1,u:0,v:0,
    u0:i*8/256,u1:(i+1)*8/256,v0:0,v1:8/256,uvScaleX:1,uvScaleY:1
  }));
  renderer.render(rows,{nativeMenu:true});
  assert.deepEqual(uploads.filter(([target])=>target===gl.ARRAY_BUFFER),[[gl.ARRAY_BUFFER,rows.length*32]]);
  assert.deepEqual(draws,rows.map((row,i)=>({count:6,offset:i*12,
    clamp:[row.u0+.5/256,.5/256,row.u1-.5/256,7.5/256],texture:'font'})));
});
