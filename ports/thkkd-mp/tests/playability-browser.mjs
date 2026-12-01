import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {browserRuntime} from './support/browser-runtime.mjs';
import {localRelay} from './support/local-relay.mjs';
import {decodeMultiplayerReplay} from '../web/multiplayer-replay.mjs';
const args=Object.fromEntries(process.argv.slice(2).map(v=>{const i=v.indexOf('=');return [v.slice(2,i),v.slice(i+1)];}));
const segment=args.segment==='true';
const count=Number(args.count||2),difficulty=Number(args.difficulty||3),limit=Number(args.limit||300000),output=resolve(args.output||`ports/thkkd-mp/build/playability-${count}-${difficulty}`);mkdirSync(output,{recursive:true});
assert.ok([2,3].includes(count)&&difficulty>=0&&difficulty<=4);
const prefix=args.prefix?await decodeMultiplayerReplay(readFileSync(args.prefix)):null;if(prefix){assert.equal(prefix.header.session.count,count);assert.equal(prefix.header.session.difficulty,difficulty);assert.equal(prefix.header.session.seed,54321);}
const relay=await localRelay(),host=await browserRuntime({ai:true}),pages=[],report={category:'T19/T16/T17',scope:segment?'真实 WebRTC 通道、AI 普通按键逐帧难度片段':'真实 WebRTC 通道、AI 普通按键逐帧自然推进',segment,aiBuild:JSON.parse(readFileSync('ports/thkkd-mp/build/web/ai-probe-build.json','utf8')),runtime:JSON.parse(readFileSync('ports/thkkd-mp/runtime/manifest.json','utf8')),count,difficulty};
try{
  for(let i=0;i<count;i++)pages.push(await host.newPage());if(prefix)report.prefix={frames:prefix.count,sha256:prefix.sha256};const selections=prefix?prefix.header.session.selections:args.selections?args.selections.split(',').map(Number):[0,4,8];assert.ok(selections.length>=count&&selections.every(n=>Number.isInteger(n)&&n>=0&&n<9));report.selections=selections.slice(0,count);const room=await relay.room(count,difficulty,selections);
  await Promise.all(pages.map((page,seat)=>page.evaluate(async({url,count,difficulty,seat,selections,limit,prefix,segment})=>{
    const r=__thkkdRuntime,n=r.network,c=r.core;await r.stop();c._thkkd_test_ai_reset(prefix?.count||0);
    window.__aiRun={done:false,error:null,samples:0,bombs:0,incomplete:0,invalid:0,maxHazards:0,checkpoints:{},lastCheckpoint:-1,terminal:null,limit};
    n.onComplete=terminal=>{__aiRun.terminal=terminal;};
    await n.connect({url,sessionId:'5432109876',local:seat,count,host:0,mode:'rollback',seed:54321,selections,difficulty});
    const sample=frame=>{const state=__aiRun;if(frame!==state.samples)throw Error('AI 采样出现跳帧或重复');if(prefix&&frame<prefix.count){state.samples++;return prefix.inputs[frame][seat];}const random=c._thkkd_word(0xa74c08);let held=r.simulation.check(c._thkkd_test_ai_decide(seat,frame));if(c._thkkd_word(0xa74c08)!==random)throw Error('AI 修改了游戏随机状态');
      const at=c._thkkd_test_ai_status(seat)>>>2,v=c.HEAPU32.subarray(at,at+12);state.maxHazards=Math.max(state.maxHazards,v[1]);state.incomplete+=+(!!(v[2]&2));state.invalid+=+(!!(v[2]&8));state.bombs+=+(!!(held&32));state.samples++;
      if(c._thkkd_word(0xa73060))held=(held&~(16|128))|(frame%12===0?128:0);return held;
    };
    window.__aiTimer=setInterval(()=>{try{
      n.pump();if(!n.started)return;if(!__aiRun.initialVerified){if(!__aiRun.initialChecking){__aiRun.initialChecking=true;n.recording.ready.then(()=>{if(prefix&&n.recording.header.initial.digest!==prefix.header.initial.digest)__aiRun.error='录像前缀初始状态不匹配';else __aiRun.initialVerified=true;});}return;}
      for(let i=0;i<4;++i)if(!n.advance(sample,{limit}))break;
      if(!n.started)return;const s=r.simulation,state=__aiRun;
      if(n.localResults){state.done=true;return;}
      if(s.frame>=limit){if(segment){if(s.confirmedThrough===limit-1)state.done=true;return;}throw Error('自然打局达到输入帧上限');}
      const stage=c._thkkd_word(0xb3e2ec),part=c._thkkd_word(0xa77390),phase=c._thkkd_word(0xa733c0),key=`${stage}/${part}/${phase}`;
      if(state.phaseKey!==key){state.phaseKey=key;state.phaseStarted=s.frame;}
      const approach=stage===6&&part===3&&(phase===8||phase===13)||stage===4&&part===3&&c._thkkd_word(0xa73060)===2;
      if(approach&&s.frame-Math.max(state.phaseStarted,prefix?.count||0)>3600)throw Error('AI 未在圆区引导阶段完成移动');
      if(Array.from({length:count},(_,i)=>c._thkkd_mp_info(i,1)).every(Boolean)&&c._thkkd_word(0xa78e2c)!==0)throw Error('自然打局发生团灭');
      if(s.frame%600===0&&s.confirmedThrough===s.frame-1&&state.lastCheckpoint!==s.frame){const frame=s.frame;state.lastCheckpoint=frame;void s.digest().then(value=>state.checkpoints[frame]=value);}
      if(s.frame%30<4)r.platform.renderer.present(0);
    }catch(error){__aiRun.error=String(error.stack||error);clearInterval(__aiTimer);}},1);
  },{url:room.urls[seat],count,difficulty,seat,selections:room.selections,limit,prefix,segment})));
  const started=Date.now();let lastPrint=0,states;
  while(Date.now()-started<3*60*60*1000){
    states=await Promise.all(pages.map(page=>page.evaluate(()=>{const r=__thkkdRuntime,c=r.core;return {...__aiRun,frame:r.simulation.frame,confirmed:r.simulation.confirmedThrough,stage:c._thkkd_word(0xb3e2ec),part:c._thkkd_word(0xa77390),phase:c._thkkd_word(0xa733c0),tick:c._thkkd_word(0xb3e2e8),dialogue:c._thkkd_word(0xa73060),network:r.network.status(),players:Array.from({length:r.core._thkkd_mp_count()},(_,i)=>({selection:c._thkkd_mp_info(i,0),ghost:!!c._thkkd_mp_info(i,1),lives:c._thkkd_mp_word(i,0x14)|0,bombs:c._thkkd_mp_word(i,0x18),power:c._thkkd_mp_word(i,8)}))};})));
    for(const state of states)assert.equal(state.error,null,JSON.stringify(states));
    if(Date.now()-lastPrint>15000){lastPrint=Date.now();console.log(JSON.stringify({elapsed:(Date.now()-started)/1000,states}));writeFileSync(resolve(output,'progress.json'),JSON.stringify({elapsed:(Date.now()-started)/1000,states},null,2)+'\n');}
    if(states.every(state=>state.done))break;await new Promise(resolve=>setTimeout(resolve,1000));
  }
  assert.ok(states.every(s=>s.done),'全部玩家自然到达确认局末');report.peers=await Promise.all(pages.map(page=>page.evaluate(async segment=>({state:__aiRun,frames:__thkkdRuntime.simulation.frame,digest:segment?await __thkkdRuntime.simulation.digest():await __thkkdRuntime.network.terminalDigest,bytes:[...await __thkkdRuntime.network.recording.encode(segment?'stopped':'complete')]}),segment)));
  for(const peer of report.peers){if(segment){assert.equal(peer.frames,limit);assert.equal(peer.state.terminal,null);}else assert.equal(peer.state.terminal.kind,difficulty===4?'extra-clear':'ending');assert.equal(peer.digest,report.peers[0].digest);assert.deepEqual(peer.bytes,report.peers[0].bytes);}
  for(const [seat,peer]of report.peers.entries()){writeFileSync(resolve(output,`player-${seat}.thkkdmpr`),Uint8Array.from(peer.bytes));peer.bytes=peer.bytes.length;}
  assert.deepEqual(host.errors,[]);report.result='passed';report.seconds=(Date.now()-started)/1000;console.log(JSON.stringify({result:'passed',frames:report.peers[0].frames,seconds:report.seconds}));
}catch(error){report.result='failed';report.error=String(error.stack||error);console.error(error);process.exitCode=1;
  for(const [seat,page]of pages.entries())try{const bytes=await page.evaluate(async()=>__thkkdRuntime.network.recording?[...await __thkkdRuntime.network.recording.encode('stopped')]:null);if(bytes)writeFileSync(resolve(output,`failed-prefix-${seat}.thkkdmpr`),Uint8Array.from(bytes));}catch{}
}
finally{report.errors=host.errors;report.relayLog=relay.log();writeFileSync(resolve(output,'result.json'),JSON.stringify(report,null,2)+'\n');await host.close();await relay.close();}
