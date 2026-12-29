import test from 'node:test';
import assert from 'node:assert/strict';
import {core,oracle,report,coreHash} from './helpers.mjs';

test('Real-time slowdown counters match original presentation sampling, pauses, skips and clock rollback',async()=>{
 const c=await core(),m=await oracle();let now=0,checks=0;
 try{const native=m.allocate(0x38),world=m.allocate(0xb0),time=m.allocate(8);m.u32(0x4b76a8,native);m.u32(0x4b76b0,world);m.u32(0x4b7690,0);const stub=Buffer.from([0xf2,0x0f,0x10,0x05,0,0,0,0,0xc3]);stub.writeUInt32LE(time,4);m.write(0x462710,stub);const f64=(p,v)=>{const b=m.view(p,8),d=new DataView(b.buffer,b.byteOffset,8);if(v===undefined)return d.getFloat64(0,true);d.setFloat64(0,v,true);};
  // This routine returns the clock in XMM0, not EAX. Keep the original caller
  // and arithmetic unchanged and write exactly that register at the boundary.
  let last=0;for(const [duration,count,scene,flags,skip]of[[1,60,1,0,0],[1,30,1,0,0],[1,15,1,4,0],[1,20,1,16,0],[1,58,1,0,0],[1,57,1,0,0],[1,30,1,0,1],[1,10,0,0,0],[-.5,1,1,0,0],[1.5,60,1,0,0]]){
   for(let i=0;i<count;i++){now=last+duration*(i+1)/count;f64(time,now);m.u32(0x4b76b0,scene?world:0);m.u32(world+0x8c,flags);m.view(0x4b5cd4,1)[0]=skip;m.call(0x461c80);c.performance_sample(now,scene,flags,skip);assert.equal(c.performance_fps(),m.f32(native+0x30));assert.equal(c.performance_delivered(),f64(native+0x20));assert.equal(c.performance_requested(),f64(native+0x28));checks+=3;}last=now;
  }
  assert.ok(c.performance_delivered()<c.performance_requested());report('frame-performance',{passed:true,checks,fixtureSha256:coreHash(c),delivered:c.performance_delivered(),requested:c.performance_requested(),scope:'Native 461c80 presentation sampling through original floating-point arithmetic. The controlled clock covers 60/30/15/58/57 FPS, paused/game-over/title exclusion, frame skip and clock rollback. Spell capture timing has its own oracle.'});
 }finally{m.close();}
});
