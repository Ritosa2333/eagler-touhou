import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {browserRuntime} from './support/browser-runtime.mjs';

const args=Object.fromEntries(process.argv.slice(2).map(v=>{const i=v.indexOf('=');return [v.slice(2,i),v.slice(i+1)];}));
const output=resolve(args.output||'ports/thkkd-mp/build/rollback');mkdirSync(output,{recursive:true});
const host=await browserRuntime(args),page=await host.newPage();
const report={category:'T16',analog:!!args.analog,scope:'真实 Runtime 的完整快照、十二帧回滚与确认副作用',build:JSON.parse(readFileSync(resolve(args.runtime||'ports/thkkd-mp/runtime','manifest.json'),'utf8')),rows:[]};
try{
  for(const count of [2,3])for(const difficulty of [1,4])for(const prefix of [300,1800]){
    const row=await page.evaluate(async({count,difficulty,prefix,analog})=>{
      const {simulation:s,core:c,platform:p}=__thkkdRuntime,ensure=(condition,label)=>{if(!condition)throw Error(label);};
      const options={count,host:1,difficulty,seed:0xaabbeeff,selections:[0,4,8]};
      const input=frame=>Array.from({length:count},(_,i)=>{const buttons=16|(frame>=prefix?(i===0?1:2):0)|(frame===prefix&&i===0?32:0)|(i===1?64:0);return analog&&frame>=prefix-4?{buttons,mode:frame===prefix-4?4:3,x:frame===prefix-4?(i%2?-1200:1200):frame%31===0?.125:0,y:frame%17===0?-1:0}:buttons;});
      const advance=(from,to,confirm=true)=>{for(let f=from;f<to;f++)s.step(input(f),{confirm});};
      s.start(options);advance(0,prefix);const initial=await s.digest(),initialBytes=s.bytes();
      s.checkpoint();ensure(initial===await s.digest(),'创建快照改变状态');advance(prefix,prefix+12);const expected=s.bytes(),expectedLogical=JSON.stringify(p.effects.logicalState()),expectedDigest=await s.digest(),expectedEvents=JSON.stringify(p.effects.committed.filter(e=>e.frame>=prefix));
      s.start(options);advance(0,prefix);const repeated=await s.digest();ensure(initial===repeated,`同种子重复开局不同：${initial} / ${repeated}`);
      const committed=p.effects.committed.length;
      for(let f=0;f<12;f++)s.step(Array.from({length:count},(_,i)=>16|(i===0?2:1)|(i===1?32:0)),{confirm:false});
      ensure(p.effects.committed.length===committed,'预测帧提前提交副作用');
      let bounded=false;try{s.step(input(prefix+12),{confirm:false});}catch(error){bounded=error.message.includes('十二帧');}ensure(bounded,'第十三帧预测应等待确认');
      s.restore(prefix);const restored=s.bytes();ensure(restored.length===initialBytes.length&&restored.every((v,i)=>v===initialBytes[i]),'快照原字节恢复失败');ensure(initial===await s.digest(),'平台快照恢复失败');
      advance(prefix,prefix+12,false);const actual=s.bytes(),diff=[];for(let i=0;i<expected.length&&diff.length<32;i++)if(actual[i]!==expected[i])diff.push({offset:i,expected:expected[i],actual:actual[i]});
      ensure(actual.length===expected.length&&!diff.length,`回滚重演不同：${JSON.stringify(diff)}`);ensure(JSON.stringify(p.effects.logicalState())===expectedLogical,'回滚平台状态不同');
      const digest=await s.digest();ensure(digest===expectedDigest,'完整状态摘要不同');s.confirm(prefix+11);const confirmed=p.effects.committed.length;s.confirm(prefix+11);ensure(p.effects.committed.length===confirmed,'重复确认提交了副作用');
      ensure(JSON.stringify(p.effects.committed.filter(e=>e.frame>=prefix))===expectedEvents,'正确重演后的确认副作用不同');ensure(s.confirmedInputs.length===prefix+12,'确认输入计数不同');
      let rejected=false;try{s.restore(prefix);}catch{rejected=true;}ensure(rejected,'已确认帧应禁止回滚');
      const confirmedInputs=s.confirmedInputs.length;
      const confirmedEvents=p.effects.committed.filter(e=>e.frame>=prefix).length;
      if(prefix===300&&count===2)ensure(confirmedEvents>0,'双人战斗回滚夹具应包含实际音频事件');
      s.start(options);s.step(input(0));const beforeLocal=await s.digest();c._thkkd_mp_local_seat(0);const otherFocus=p.hitbox();c._thkkd_mp_local_seat(1);const ownFocus=p.hitbox();ensure(!otherFocus&&!!ownFocus,'判定点应使用本机席位低速键');ensure(beforeLocal===await s.digest(),'切换本机席位改变游戏状态');
      return {count,difficulty,frames:prefix+12,prefix,rollbackFrames:12,snapshotBytes:expected.length,digest,confirmedEvents,repeatStart:true,snapshotReadOnly:true,restoredExact:true,localPresentationReadOnly:true,predictionBounded:true,confirmedInputs};
    },{count,difficulty,prefix,analog:!!args.analog});
    report.rows.push(row);console.log(JSON.stringify(row));
  }
  assert.deepEqual(host.errors,[]);report.result='passed';
}catch(error){report.result='failed';report.error=String(error.stack||error);process.exitCode=1;console.error(error);}
finally{report.errors=host.errors;writeFileSync(resolve(output,'result.json'),JSON.stringify(report,null,2)+'\n');await host.close();}
