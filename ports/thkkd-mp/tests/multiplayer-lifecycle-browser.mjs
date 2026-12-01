import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {browserRuntime} from './support/browser-runtime.mjs';

const analog=process.argv.includes('--analog'),output=resolve(process.argv.find(value=>value.startsWith('--output='))?.slice(9)||'ports/thkkd-mp/build/multiplayer-lifecycle');mkdirSync(output,{recursive:true});
const host=await browserRuntime(),page=await host.newPage(),report={category:'T15/T16',analog,build:JSON.parse(readFileSync('ports/thkkd-mp/runtime/manifest.json','utf8')),rows:[]};
try{
  for(const count of [2,3])for(const difficulty of [1,4]){
    const result=await page.evaluate(async({count,difficulty,analog})=>{
      const {simulation:s,core:c,platform:p}=__thkkdRuntime,ensure=(ok,label)=>{if(!ok)throw Error(label);};
      const zero=()=>Array(count).fill(0),held=(seat,bits)=>zero().map((v,i)=>i===seat?(analog?{buttons:bits,mode:3,x:0,y:0}:bits):v),scene=()=>c._thkkd_word(0xa78e2c);
      s.start({count,host:count-1,difficulty,seed:123,selections:[0,4,8]});
      for(let frame=0;frame<80;frame++)s.step(held(0,1));
      s.step(held(0,256));ensure(scene()===1,'任意席位暂停');const paused=c._thkkd_mp_frame();
      for(let i=0;i<4;i++)s.step(held(0,256));ensure(c._thkkd_mp_frame()===paused,'暂停应停止游戏世界');
      const both=held(0,256);both[1]=256;s.step(both);ensure(scene()===0,'队友新按暂停键应恢复，被其他席位持有不遮蔽');s.step(zero());
      s.step(held(count-1,256));ensure(scene()===1,'房主暂停');s.step(held(1,512));
      for(let i=0;i<12;i++)s.step(held(1,512));
      const start=s.frame,before=await s.digest();
      for(let i=0;i<12;i++)s.step(held(1,512),{confirm:false});
      ensure(scene()===0&&c._thkkd_mp_frame()<12,'持续持有重开键应完成一次重开');const expected=await s.digest();
      s.restore(start);ensure(before===await s.digest(),'跨重开恢复旧世界');
      for(let i=0;i<12;i++)s.step(held(1,512),{confirm:false});ensure(expected===await s.digest(),'跨重开重演一致');s.confirm(s.frame-1);
      const players=Array.from({length:count},(_,i)=>({selection:c._thkkd_mp_info(i,0),ghost:c._thkkd_mp_info(i,1),lives:c._thkkd_mp_word(i,0x14),bombs:c._thkkd_mp_word(i,0x18),power:c._thkkd_mp_word(i,8),misses:c._thkkd_mp_info(i,7)}));
      for(const player of players)ensure(player.lives===2&&player.bombs===2&&player.power===200&&!player.ghost&&!player.misses,'重开应复原每个席位');
      return {count,difficulty,players,pauseAnySeat:true,heldPeerDoesNotMask:true,restartHeldCompletes:true,restartRollbackExact:true,frames:s.frame,worldFrames:c._thkkd_mp_frame(),confirmedEvents:p.effects.committed.length};
    },{count,difficulty,analog});report.rows.push(result);console.log(JSON.stringify(result));
  }
  assert.deepEqual(host.errors,[]);report.result='passed';
}catch(error){report.result='failed';report.error=String(error.stack||error);console.error(error);process.exitCode=1;}
finally{report.errors=host.errors;writeFileSync(resolve(output,'result.json'),JSON.stringify(report,null,2)+'\n');await host.close();}
