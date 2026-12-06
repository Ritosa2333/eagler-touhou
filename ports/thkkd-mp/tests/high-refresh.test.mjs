import test from 'node:test';
import assert from 'node:assert/strict';
import {ReplayPresentationClock,PresentationClock} from '../web/presentation-clock.mjs';
import {Platform} from '../web/platform.mjs';

test('60 至 360 Hz 呈现限频保持 60 次每秒，解除限制跟随每次回调',()=>{
  for(const hz of [60,75,120,144,165,240,360])for(const limited of [true,false]){
    const clock=new PresentationClock();let count=0;for(let i=0;i<hz*10;i++)count+=Number(clock.due(i*1000/hz,limited));
    assert.equal(count,limited?600:hz*10);
  }
});
test('录像暂停恢复、切速和定位后等待新逻辑步，结束立即冻结显示',()=>{
  const clock=new ReplayPresentationClock(),playing={path:'replay/test.rpy',paused:false,seeking:false,ended:false,rate:1};
  clock.setPlayback(playing);clock.stepped(100);assert.equal(clock.alpha(110,playing,false),.6);
  clock.setPlayback({...playing,frame:8});assert.equal(clock.alpha(110,playing,false),.6);
  for(const changed of [{paused:true},{rate:2},{seeking:true},{path:'replay/next.rpy'},{ended:true}]){
    clock.setPlayback({...playing,...changed});clock.setPlayback(playing);assert.equal(clock.alpha(200,playing,false),0);
    clock.stepped(200);assert.equal(clock.alpha(210,playing,false),.6);
  }
  clock.stepped(220,true);assert.equal(clock.alpha(240,playing,false),0);
});
test('无音乐模式的回放定位和推进保留空音乐句柄',()=>{
  const platform=Object.assign(Object.create(Platform.prototype),{music:false,sounds:new Map([[1,{bgm:true,playing:true}]]),graphs:new Map()});
  platform.setSeeking(true);platform.seekAudioTick();platform.setSeeking(false);assert.equal(platform.silent,false);
});
