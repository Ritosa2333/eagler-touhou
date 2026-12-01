import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {browserRuntime} from './support/browser-runtime.mjs';
const output=resolve('ports/thkkd-mp/build/cooperation');mkdirSync(output,{recursive:true});const host=await browserRuntime({probe:true}),page=await host.newPage(),report={category:'T15/T16',scope:'诊断夹具设置边界，正式原生帧执行死亡、救援、道具飞行、Bomb保护和团灭；与自然通关分开',build:JSON.parse(readFileSync('ports/thkkd-mp/build/web/multiplayer-probe-build.json','utf8')),rows:[]};
try{
  for(const count of [2,3]){
    const row=await page.evaluate(async count=>{
      const r=__thkkdRuntime,c=r.core,s=r.simulation,ensure=(okay,label)=>{if(!okay)throw Error(label);},neutral=()=>Array(count).fill(0),press=(seat,button)=>neutral().map((v,i)=>i===seat?button:0),p=(seat,field)=>c._thkkd_mp_word(seat,field),ghost=seat=>c._thkkd_mp_info(seat,1),misses=seat=>c._thkkd_mp_info(seat,7);
      const start=challenge=>{s.start({count,host:0,difficulty:1,seed:321,selections:[0,4,8],challenge:!!challenge});s.step(neutral());};
      const player=(seat,lives=3,bombs=3,power=200,state=0,timer=0,x=192+seat*4,y=300)=>s.check(c._thkkd_test_mp_player(seat,lives,bombs,power,state,timer,x,y));
      start();for(let i=0;i<count;i++)player(i);player(1,0,0,0,1,1000);const before=await s.digest(),frame=s.frame;
      s.step(neutral(),{confirm:false});const after=await s.digest();ensure(ghost(1)&&misses(1)===1&&c._thkkd_word(0xa78e2c)===0,'原生死亡应进入个人幽灵并保留队友世界');s.restore(frame);ensure(await s.digest()===before,'死亡前恢复完整状态');s.step(neutral(),{confirm:false});ensure(await s.digest()===after&&misses(1)===1,'跨死亡重演及死亡计数一致');s.confirm(s.frame-1);
      s.check(c._thkkd_test_mp_pending(1,2,1));for(let i=0;i<5;i++){s.step(press(0,64));if(i<4)s.step(neutral());}
      ensure(!ghost(1)&&p(0,0x14)===2&&p(1,0x14)===2&&p(1,0x18)===3&&p(1,8)===200&&p(1,0x28)>0,'五次低速完成救援并领取暂存奖励');
      start();for(let i=0;i<count;i++)player(i,3,3,i===0?400:i===1?0:300,0,0,i===1?212:i===0?192:300);
      for(let i=0;i<5;i++){s.step(press(0,16));if(i<4)s.step(neutral());}
      ensure(p(0,8)===300&&p(1,8)===0&&c._thkkd_test_mp_gifts()===1,'送Power先扣库存并生成有归属的飞行道具');
      for(let i=0;i<10&&c._thkkd_test_mp_gifts();i++)s.step(neutral());ensure(p(1,8)===100&&c._thkkd_test_mp_gifts()===0,'飞行道具仅由接收者结算一次');
      start();for(let i=0;i<count;i++)player(i);s.step(press(1,32));ensure(p(1,0x18)===2&&p(1,0x2c)>0,'普通Bomb消耗个人库存');for(let i=0;i<count;i++)ensure(p(i,0x28)>0,'队友Bomb提供全队保护');
      start(true);for(let i=0;i<count;i++)player(i);s.step(press(1,32));ensure(p(1,0x18)===3&&!p(1,0x2c),'挑战模式禁Bomb');for(let n=1;n<=3;n++){player(1,0,3,200,1,1000);s.step(neutral());ensure(!ghost(1)&&p(1,0x14)===0&&misses(1)===n,'挑战死亡计数与持续重生');}
      start();for(let i=0;i<count;i++)player(i,0,0,0,1,1000,100+i*50);s.step(neutral());ensure(neutral().every((_,i)=>ghost(i))&&c._thkkd_test_mp_wipe()===1,'全员原生死亡后开始团灭等待');
      for(let i=0;i<178;i++)s.step(neutral());ensure(c._thkkd_word(0xa78e2c)===0&&c._thkkd_test_mp_wipe()===179,'团灭等待前179帧保持世界');s.step(neutral());ensure(c._thkkd_word(0xa78e2c)===2&&c._thkkd_test_mp_wipe()===180,'第180帧进入原生团灭菜单');ensure(c._thkkd_mp_wiped()===1,'团灭终局可由联机收尾查询');
      return {count,deathToGhost:true,deathRollbackExact:true,rescueWithPendingRewards:true,powerGiftFlight:true,teamBomb:true,challenge:true,wipeFrames:180};
    },count);report.rows.push(row);console.log(JSON.stringify(row));
  }
  report.deathbomb=await page.evaluate(()=>{
    const r=__thkkdRuntime,c=r.core,s=r.simulation,rows=[];
    for(const selection of [0,3,6])for(const after of [false,true]){
      s.start({count:2,host:0,difficulty:1,seed:54321,selections:[4,selection]});s.step([0,0]);const window=(selection===0?17:9)*2;
      s.check(c._thkkd_test_mp_player(1,2,2,200,1,window-1+ +after,192,300));s.step([0,32]);const misses=c._thkkd_mp_info(1,7),bombs=c._thkkd_mp_word(1,0x18);
      if(misses!==+after||bombs!==(after?2:1))throw Error('双倍决死窗口边界不符');rows.push({selection,window,after,misses,bombs});
    }return rows;
  });assert.deepEqual(host.errors,[]);report.result='passed';
}catch(error){report.result='failed';report.error=String(error.stack||error);console.error(error);process.exitCode=1;}
finally{report.errors=host.errors;writeFileSync(resolve(output,'result.json'),JSON.stringify(report,null,2)+'\n');await host.close();}
