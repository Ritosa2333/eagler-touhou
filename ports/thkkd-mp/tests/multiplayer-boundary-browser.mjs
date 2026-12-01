import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {browserRuntime} from './support/browser-runtime.mjs';
const output=resolve('ports/thkkd-mp/build/multiplayer-boundaries');mkdirSync(output,{recursive:true});
const host=await browserRuntime({probe:true}),page=await host.newPage(),report={category:'T15/T16',fixture:'原生过关边界与幽灵状态构造',build:JSON.parse(readFileSync('ports/thkkd-mp/build/web/multiplayer-probe-build.json','utf8')),rows:[]};
try{
  for(const count of [2,3])for(const stage of [0,1,2,3,4]){
    const row=await page.evaluate(async({count,stage})=>{
      const {simulation:s,core:c,platform:p}=__thkkdRuntime,ensure=(ok,label)=>{if(!ok)throw Error(label);},check=n=>{if(n<0)throw Error(c.UTF8ToString(c._thkkd_error()));};
      const files=[],realFile=p.onConfirmedFile;p.onConfirmedFile=(path,bytes)=>files.push({path,bytes:[...bytes]});
      try{
        s.start({count,host:1,difficulty:1,seed:987,selections:[0,4,8]});files.length=0;
        check(c._thkkd_test_mp_stage_clear(stage,1));const input=Array(count).fill(0),prefix=await s.digest();
        s.step(input,{confirm:false});const expected=await s.digest();ensure(!files.length,'未确认过关提前写档');
        s.restore(0);ensure(prefix===await s.digest(),'过关存档前恢复不一致');s.step(input,{confirm:false});ensure(expected===await s.digest(),'过关存档重演不一致');s.confirm(0);const written=files.length;s.confirm(0);
        ensure(written>0&&written===files.length,'过关存档必须单次提交');ensure(new Set(files.map(f=>f.path)).size===files.length,'同帧过关存档重复');
        const score=c._thkkd_mp_info(0,3);ensure(score>0,'过关奖励进入团队得分');
        check(c._thkkd_test_mp_stage_clear(stage,195));check(c._thkkd_test_mp_ghost(0));const transitionBefore=await s.digest(),first=s.frame;
        for(let i=0;i<12;i++)s.step(input,{confirm:false});const transitionAfter=await s.digest();
        ensure(c._thkkd_word(0xb3e2ec)===stage+1,'真实关卡脚本应进入下一面');ensure(c._thkkd_mp_info(0,1)===0,'过关应复活幽灵');ensure(c._thkkd_mp_word(0,8)===200,'过关复活应恢复半 Power');
        const rewards={lives:c._thkkd_mp_word(0,0x14),bombs:c._thkkd_mp_word(0,0x18),power:c._thkkd_mp_word(0,8)};ensure(rewards.lives>=2&&rewards.bombs>=1,'复活应领取幽灵暂存奖励');
        s.restore(first);ensure(transitionBefore===await s.digest(),'跨资源切换恢复不一致');for(let i=0;i<12;i++)s.step(input,{confirm:false});ensure(transitionAfter===await s.digest(),'跨资源切换重演不一致');s.confirm(s.frame-1);
        return {count,stage,nextStage:c._thkkd_word(0xb3e2ec),score,files:files.map(f=>({path:f.path,bytes:f.bytes.length})),rewards,saveConfirmedOnce:true,stageRollbackExact:true,ghostRevived:true};
      }finally{p.onConfirmedFile=realFile;}
    },{count,stage});report.rows.push(row);console.log(JSON.stringify(row));
  }
  report.readOnly=await page.evaluate(()=>{
    const {simulation:s,core:c,platform:p}=__thkkdRuntime,original=p.onConfirmedFile,files=[];p.onConfirmedFile=(...args)=>files.push(args);
    try{s.start({count:2,host:1,difficulty:1,seed:123,selections:[0,4]},{readOnly:true});if(c._thkkd_test_mp_stage_clear(0,1)<0)throw Error('过关夹具初始化失败');s.step([0,0]);if(files.length)throw Error('只读回放写入了原生过关文件');return {nativeClearFilesSuppressed:true,score:c._thkkd_mp_info(0,3)};}finally{p.onConfirmedFile=original;}
  });
  assert.deepEqual(host.errors,[]);report.result='passed';
}catch(error){report.result='failed';report.error=String(error.stack||error);console.error(error);process.exitCode=1;}
finally{report.errors=host.errors;writeFileSync(resolve(output,'result.json'),JSON.stringify(report,null,2)+'\n');await host.close();}
