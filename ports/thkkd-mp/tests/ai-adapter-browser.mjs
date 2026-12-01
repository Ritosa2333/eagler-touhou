import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {browserRuntime} from './support/browser-runtime.mjs';
import {installDiversityProbe} from './support/ai-diversity.mjs';
const output=resolve(process.argv.find(value=>value.startsWith('--output='))?.slice(9)||'ports/thkkd-mp/build/ai-adapter');mkdirSync(output,{recursive:true});
const aiHost=await browserRuntime({ai:true}),normalHost=await browserRuntime(),report={category:'T19',scope:'只读 AI 适配与正式 Runtime 重播一致性；自然通关另行验收',aiBuild:JSON.parse(readFileSync('ports/thkkd-mp/build/web/ai-probe-build.json','utf8')),runtime:JSON.parse(readFileSync('ports/thkkd-mp/runtime/manifest.json','utf8')),rows:[]};
try{
  const ai=await aiHost.newPage(),normal=await normalHost.newPage();
  for(const count of [2,3])for(let selection=0;selection<9;selection++){
    const options={count,host:0,difficulty:1,seed:43210,selections:[selection,(selection+3)%9,(selection+6)%9]};
    const expected=await normal.evaluate(async options=>{const r=__thkkdRuntime;r.simulation.start(options);return r.simulation.digest();},options);
    const observed=await ai.evaluate(async options=>{
      const r=__thkkdRuntime,c=r.core,s=r.simulation;s.start(options);c._thkkd_test_ai_reset();const before=await s.digest(),inputs=[];
      for(let seat=0;seat<options.count;++seat){const first=s.check(c._thkkd_test_ai_decide(seat,0)),cached=s.check(c._thkkd_test_ai_decide(seat,0));if(first!==cached)throw Error('同帧 AI 输入未复用');if(first<0||first>1023)throw Error('AI 输入超出原生按键');inputs.push(first);}
      if(before!==await s.digest())throw Error('AI 决策改写了游戏状态');return {digest:before,inputs};
    },options);assert.equal(observed.digest,expected,'AI 测试构建与正式构建初始状态一致');report.rows.push({count,selection,...observed,readOnly:true,cached:true,result:'passed'});
  }
  await ai.evaluate(installDiversityProbe);
  const run=await ai.evaluate(async()=>{
    const r=__thkkdRuntime,c=r.core,s=r.simulation,{MultiplayerRecording}=await import('./multiplayer-replay.mjs');
    s.start({count:2,host:0,difficulty:1,seed:54321,selections:[0,4]});c._thkkd_test_ai_reset();const recording=new MultiplayerRecording(s),stats={frames:0,hazards:0,incomplete:0,invalid:0,bombs:0};
    for(let frame=0;frame<3600;frame++){
      const before=frame%120===0?await s.digest():null,inputs=[];
      for(let seat=0;seat<2;seat++){let held=s.check(c._thkkd_test_ai_decide(seat,frame));const at=c._thkkd_test_ai_status(seat)>>>2,v=c.HEAPU32.subarray(at,at+12);stats.hazards=Math.max(stats.hazards,v[1]);stats.incomplete+=+(!!(v[2]&2));stats.invalid+=+(!!(v[2]&8));stats.bombs+=+(!!(held&32));if(c._thkkd_word(0xa73060))held=(held&~(16|128))|(frame%12===0?128:0);inputs.push(held);}
      if(before&&before!==await s.digest())throw Error('战斗中 AI 改写游戏状态');s.step(inputs);__aiDiversity.sample(frame,inputs);stats.frames++;if(frame%60===59)await new Promise(resolve=>setTimeout(resolve,0));
    }
    return {stats,diversity:__aiDiversity.report(),digest:await s.digest(),bytes:[...await recording.encode('stopped')],stage:c._thkkd_word(0xb3e2ec),misses:[0,1].map(i=>c.HEAPU32[(c._thkkd_test_ai_status(i)>>>2)+11])};
  });writeFileSync(resolve(output,'adapter.thkkdmpr'),Uint8Array.from(run.bytes));
  assert.ok(run.diversity.every(row=>row.frames>2000&&row.overlapRate<.25&&row.meanDistance>40&&row.differentMovement>100),'实际战斗中各席位保持独立走位');
  const actual=await normal.evaluate(async bytes=>{const r=__thkkdRuntime,{MultiplayerPlayback}=await import('./multiplayer-replay.mjs'),playback=new MultiplayerPlayback(r.simulation);await playback.open(Uint8Array.from(bytes));await playback.seek(playback.record.count);return r.simulation.digest();},run.bytes);
  assert.equal(actual,run.digest,'AI 生成的普通按键在正式 Runtime 重播一致');assert.ok(run.stats.hazards>0,'实际战斗读取敌弹');report.combat={...run,bytes:run.bytes.length,replayExact:true};assert.deepEqual([...aiHost.errors,...normalHost.errors],[]);report.result='passed';console.log(JSON.stringify({result:report.result,rows:report.rows.length,combat:report.combat}));
}catch(error){report.result='failed';report.error=String(error.stack||error);console.error(error);process.exitCode=1;}
finally{report.errors=[...aiHost.errors,...normalHost.errors];writeFileSync(resolve(output,'result.json'),JSON.stringify(report,null,2)+'\n');await aiHost.close();await normalHost.close();}
