import test from 'node:test';
import assert from 'node:assert/strict';
import {ConfirmedEffects} from '../web/confirmed-effects.mjs';
import {wavDurationFrames} from '../web/wav-duration.mjs';

function fixture(){
  const events=[],p={next:1,seed:1,fonts:new Map(),graphs:new Map(),sounds:new Map(),divHandles:[],renderer:{previous:new Map(),identities:new Map()},
    resetGame(){this.sounds.clear();this.graphs.clear();this.fonts.clear();},stopSound(s){events.push(['stop',s.id]);},playSound(s){events.push(['play',s.id]);},releaseGraph(g){events.push(['release',g.id]);},
    onConfirmedFile(path,bytes){events.push(['file',path,[...bytes]]);},
    call(api,args,texts){if(api!==0x4434d0)throw Error('unexpected');const handle=this.next++;this.sounds.set(handle,{id:texts[0],durationFrames:3,gain:{gain:{value:1},disconnect(){}}});return handle;}};
  const effects=new ConfirmedEffects(p);effects.reset(123);const sound=p.call(0x4434d0,[],['shot.wav']);effects.bootstrap();return {p,effects,events,sound};
}
test('预测音效与文件只在连续确认后提交，重复确认保持单次',()=>{
  const {p,effects:e,events,sound}=fixture();e.begin(0);p.call(0x4425f0,[sound,1,1]);p.recordSessionFile('score.dat',Uint8Array.of(1,2));e.end();
  assert.deepEqual(events,[]);assert.equal(p.call(0x441b20,[sound]),1);e.confirm(0);e.confirm(0);
  assert.deepEqual(events,[['play','shot.wav'],['file','score.dat',[1,2]]]);
});
test('恢复丢弃预测事件并重演资源句柄，已确认事件继续保留',()=>{
  const {p,effects:e,events,sound}=fixture();e.begin(0);p.call(0x4425f0,[sound,1,1]);e.end();e.confirm(0);const before=e.snapshot();
  e.begin(1);p.call(0x43e010,[sound]);const transient=p.call(0x4434d0,[],['bomb.wav']);p.call(0x4425f0,[transient,1,1]);p.recordSessionFile('wrong.dat',[9]);e.end();
  assert.deepEqual(events,[['play','shot.wav']]);e.restore(before,1);assert.equal(p.sounds.has(sound),true);assert.equal(p.sounds.has(transient),false);
  e.begin(1);const replayed=p.call(0x4434d0,[],['bomb.wav']);assert.equal(replayed,transient);p.call(0x4425f0,[replayed,1,1]);p.recordSessionFile('right.dat',[7]);e.end();e.confirm(1);
  assert.deepEqual(events,[['play','shot.wav'],['play','bomb.wav'],['file','right.dat',[7]]]);assert.throws(()=>e.restore(before,1),/已确认/);
});
test('逻辑播放状态使用输入帧，资源回收不依赖真实媒体时钟',()=>{
  const {p,effects:e,sound}=fixture();e.begin(0);p.call(0x4425f0,[sound,1,1]);e.end();e.confirm(0);
  e.begin(2);assert.equal(p.call(0x441b20,[sound]),1);e.end();e.begin(3);assert.equal(p.call(0x441b20,[sound]),0);e.end();
  e.dispose();assert.equal(e.enabled,false);assert.equal(e.soundObjects.size,0);assert.equal(e.cache.size,0);
});
test('音效长度从原始 PCM 速率计算，覆盖奇数区块和无效长度',()=>{
  const bytes=new Uint8Array(58),v=new DataView(bytes.buffer),put=(offset,text)=>bytes.set(new TextEncoder().encode(text),offset);
  put(0,'RIFF');v.setUint32(4,50,true);put(8,'WAVE');put(12,'JUNK');v.setUint32(16,1,true);put(22,'fmt ');v.setUint32(26,16,true);v.setUint32(38,160,true);put(46,'data');v.setUint32(50,4,true);
  assert.equal(wavDurationFrames(bytes),2);v.setUint32(50,40,true);assert.throws(()=>wavDurationFrames(bytes),/越界/);
});

test('暂停和恢复按保存的采样位置继续，零帧开播不重置位置',()=>{
  const {p,effects:e,sound}=fixture();e.begin(0);p.call(0x4425f0,[sound,1,1]);e.end();
  e.begin(1);p.call(0x440240,[sound]);e.end();e.begin(10);p.call(0x4425f0,[sound,1,0]);assert.equal(p.call(0x441b20,[sound]),1);e.end();
  e.begin(12);assert.equal(p.call(0x441b20,[sound]),0);e.end();
});
