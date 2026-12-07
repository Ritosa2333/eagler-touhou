import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {browserRuntime} from './support/browser-runtime.mjs';
const output=resolve('ports/thkkd-mp/build/touch-boundary');mkdirSync(output,{recursive:true});
const host=await browserRuntime({probe:true}),page=await host.newPage(),report={category:'T08/T15/T16',scope:'诊断构建设置原生死亡边界，验证九机体速度、同触点复活、暂停和重开',build:JSON.parse(readFileSync('ports/thkkd-mp/build/web/multiplayer-probe-build.json','utf8'))};
try{
  report.observed=await page.evaluate(async()=>{
    const r=__thkkdRuntime,c=r.core,s=r.simulation,ensure=(value,label)=>{if(!value)throw Error(label);},real=(seat,offset)=>{const b=new DataView(new ArrayBuffer(8));b.setUint32(0,c._thkkd_mp_word(seat,offset),true);b.setUint32(4,c._thkkd_mp_word(seat,offset+4),true);return b.getFloat64(0,true);},rows=[];
    const start=selection=>{s.start({count:3,host:0,difficulty:1,seed:54321,selections:[0,selection,8]});s.step([0,0,0]);};
    const lane=(buttons,mode,x=0,y=0,unlimited=false)=>[0,{buttons,mode,x,y,unlimited},0];
    for(let selection=0;selection<9;++selection)for(const slow of [false,true]){
      start(selection);const x=real(1,0x90),y=real(1,0x98),speed=real(1,slow?0xc0:0xb0);s.step(lane(slow?64:0,1,.6,-.8));const dx=real(1,0x90)-x,dy=real(1,0x98)-y;
      ensure(Math.abs(Math.hypot(dx,dy)-speed)<.0001,'自由摇杆遵循九机体高速／低速');rows.push({selection,slow,speed,dx,dy});
    }
    start(4);s.step(lane(0,4,20,-10));for(let i=0;i<12;i++)s.step(lane(0,3));ensure(Math.abs(real(1,0x90)-212)<.0001&&Math.abs(real(1,0x98)-374)<.0001,'限速拖动消费完整增量后停止');
    for(const unlimited of [false,true]){
      start(4);s.step(lane(0,4,-500,0,unlimited));for(let i=0;i<50;i++)s.step(lane(0,3,0,0,unlimited));ensure(Math.abs(real(1,0x90)-8)<.0001,'左墙边界贴边停止');
      s.step(lane(0,3,-200,-12,unlimited));const wallY=real(1,0x98);s.step(lane(0,3,10,0,unlimited));for(let i=0;i<6;i++)s.step(lane(0,3,0,0,unlimited));
      ensure(Math.abs(real(1,0x90)-18)<.0001,'贴左墙溢出后反向移动无死区');ensure(wallY<384,'贴墙纵向移动不被水平溢出拖慢');
      start(4);s.step(lane(0,4,500,0,unlimited));for(let i=0;i<50;i++)s.step(lane(0,3,0,0,unlimited));ensure(Math.abs(real(1,0x90)-376)<.0001,'右墙边界贴边停止');
      s.step(lane(0,3,-10,0,unlimited));for(let i=0;i<6;i++)s.step(lane(0,3,0,0,unlimited));ensure(Math.abs(real(1,0x90)-366)<.0001,'贴右墙溢出后反向移动无死区');
      start(4);s.step(lane(0,4,0,-600,unlimited));for(let i=0;i<90;i++)s.step(lane(0,3,0,0,unlimited));ensure(Math.abs(real(1,0x98)-16)<.0001,'上墙边界贴边停止');
      s.step(lane(0,3,0,10,unlimited));for(let i=0;i<6;i++)s.step(lane(0,3,0,0,unlimited));ensure(Math.abs(real(1,0x98)-26)<.0001,'贴上墙溢出后反向移动无死区');
      start(4);s.step(lane(0,4,0,600,unlimited));for(let i=0;i<20;i++)s.step(lane(0,3,0,0,unlimited));ensure(Math.abs(real(1,0x98)-432)<.0001,'下墙边界贴边停止');
      s.step(lane(0,3,0,-10,unlimited));for(let i=0;i<6;i++)s.step(lane(0,3,0,0,unlimited));ensure(Math.abs(real(1,0x98)-422)<.0001,'贴下墙溢出后反向移动无死区');
    }
    start(4);s.check(c._thkkd_test_mp_player(1,2,2,200,1,1000,192,300));s.step(lane(0,4,300));ensure(c._thkkd_mp_info(1,7)===1,'进入原生死亡复活路径');
    let entry=0;while(real(1,0x98)>432&&entry<300){s.step(lane(0,3));entry++;}ensure(entry>0&&entry<300,'原生复活入场');const x=real(1,0x90);for(let i=0;i<8;i++)s.step(lane(0,3));ensure(real(1,0x90)===x,'入场后清除死亡前待移动距离');
    s.step(lane(0,3,12));for(let i=0;i<5;i++)s.step(lane(0,3));ensure(Math.abs(real(1,0x90)-(x+12))<.0001,'同一触点继续移动');
    start(4);s.step(lane(0,4,1000));s.step(lane(256,3));ensure(c._thkkd_word(0xa78e2c)===1,'任意席位暂停');const pausedX=real(1,0x90);for(let i=0;i<3;i++)s.step(lane(0,3,100));ensure(real(1,0x90)===pausedX,'暂停期间位置保持');s.step(lane(256,3));s.step(lane(0,3));ensure(c._thkkd_word(0xa78e2c)===0&&real(1,0x90)===pausedX,'暂停期间新坐标未累积到恢复');
    s.step(lane(256,3));s.step(lane(0,3));s.step(lane(512,3));let restartFrames=1;while(c._thkkd_word(0xa78e2c)!==0&&restartFrames<60){s.step(lane(512,3));restartFrames++;}ensure(c._thkkd_word(0xa78e2c)===0&&restartFrames<60,'按键同步重开');const restartedX=real(1,0x90);s.step(lane(0,3));ensure(real(1,0x90)===restartedX,'重开清除待移动状态');
    return {loadouts:rows,incrementConsumed:true,respawnEntryFrames:entry,heldTouchAfterRespawn:true,pauseClear:true,restartFrames,restartClear:true};
  });assert.equal(report.observed.loadouts.length,18);assert.deepEqual(host.errors,[]);report.result='passed';console.log(JSON.stringify(report.observed));
}catch(error){report.result='failed';report.error=String(error.stack||error);console.error(error);process.exitCode=1;}
finally{report.errors=host.errors;writeFileSync(resolve(output,'result.json'),JSON.stringify(report,null,2)+'\n');await host.close();}
