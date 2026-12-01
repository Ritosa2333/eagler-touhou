import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {browserRuntime} from './support/browser-runtime.mjs';
import {localRelay} from './support/local-relay.mjs';
const args=Object.fromEntries(process.argv.slice(2).map(v=>{const i=v.indexOf('=');return [v.slice(2,i),v.slice(i+1)];}));
const output=resolve(args.output||'ports/thkkd-mp/build/network');mkdirSync(output,{recursive:true});
const relay=await localRelay({impaired:!args.quick}),host=await browserRuntime(),pages=[];
const report={category:'T16',analog:!!args.analog,build:JSON.parse(readFileSync('ports/thkkd-mp/runtime/manifest.json','utf8')),rows:[]};
try{
  for(let i=0;i<(args.quick?2:3);i++){pages.push(await host.newPage());console.log(JSON.stringify({readySeat:i}));}
  const cases=args.quick?[{count:2,mode:'rollback',route:'rtc',impaired:false}]:[2,3].flatMap(count=>['rollback','delay'].flatMap(mode=>['rtc','relay'].map(route=>({count,mode,route,impaired:true}))));
  for(const [caseIndex,entry] of cases.entries()){
    const {count,mode,route,impaired}=entry,room=await relay.room(count),active=pages.slice(0,count),limit=360;
    await Promise.all(active.map((page,local)=>page.evaluate(async({url,count,local,mode,route,impaired,selections,sessionId,limit,analog})=>{
      const r=__thkkdRuntime;r.network.close();
      if(!window.__realRTC)window.__realRTC=window.RTCPeerConnection;window.RTCPeerConnection=route==='rtc'?__realRTC:undefined;
      window.__networkTest={done:false,error:null,samples:[],impairment:{sent:0,dropped:0,delayed:0}};
      if(!window.__originalDataSend){window.__originalDataSend=RTCDataChannel.prototype.send;RTCDataChannel.prototype.send=function(data){
        const view=ArrayBuffer.isView(data)?new Uint8Array(data.buffer,data.byteOffset,data.byteLength):data instanceof ArrayBuffer?new Uint8Array(data):null;
        if(window.__impair&&this.label.includes('input')&&view?.[0]===69&&view[5]===1){const copy=view.slice(),stats=__networkTest.impairment,n=++stats.sent;if(n%13===0){stats.dropped++;return;}stats.delayed++;const channel=this;setTimeout(()=>{if(channel.readyState==='open')__originalDataSend.call(channel,copy);},n%5===0?95:25+n%4*10);return;}
        return __originalDataSend.call(this,data);
      };}
      window.__impair=impaired;
      await r.network.connect({url,sessionId,local,count,host:0,mode,allowWebsocketFallback:route==='relay',seed:54321,selections,difficulty:1});
      const timer=setInterval(()=>{try{
        r.network.advance(frame=>{if(__networkTest.samples.includes(frame))throw Error('同帧重复采样');__networkTest.samples.push(frame);const buttons=16|(Math.floor(frame/23+local)%2?1:2)|((frame+local*7)%97===0?32:0)|(local===1?64:0);if(!analog||frame%180>=140)return buttons;const phase=frame%180;return phase<45?{buttons,mode:1,x:local%2?-.4:.4,y:-.2}:{buttons,mode:phase===45||phase===90?4:3,x:phase===45?30:phase===90?-60:phase%7===0?1.25:0,y:phase===90?20:0,unlimited:phase>=90};},{limit});
        if(r.network.started&&r.simulation.frame===limit&&r.simulation.confirmedThrough===limit-1)__networkTest.done=true;
      }catch(error){__networkTest.error=String(error.stack||error);clearInterval(timer);}},8);window.__networkTimer=timer;
    },{url:room.urls[local],...entry,local,selections:room.selections,sessionId:String(1000000+caseIndex),limit,analog:!!args.analog})));
    const started=Date.now();let states=[],printed=started;
    while(Date.now()-started<90000){
      states=await Promise.all(active.map(page=>page.evaluate(()=>({done:__networkTest.done,error:__networkTest.error,frame:__thkkdRuntime.simulation.frame,confirmed:__thkkdRuntime.simulation.confirmedThrough,network:__thkkdRuntime.network.status(),calibration:__thkkdRuntime.network.words(__thkkdRuntime.core._thkkd_net_calibration(),32)}))));
      for(const state of states)assert.equal(state.error,null,JSON.stringify(states));if(states.every(s=>s.done))break;await new Promise(resolve=>setTimeout(resolve,100));
      if(Date.now()-printed>10000){console.log(JSON.stringify({entry,states}));printed=Date.now();}
    }
    assert.ok(states.every(s=>s.done),JSON.stringify(states));
    const results=await Promise.all(active.map(page=>page.evaluate(async()=>({digest:await __thkkdRuntime.simulation.digest(),inputs:__thkkdRuntime.simulation.confirmedInputs,network:__thkkdRuntime.network.status(),calibration:__thkkdRuntime.network.words(__thkkdRuntime.core._thkkd_net_calibration(),32),samples:__networkTest.samples.length,impairment:__networkTest.impairment}))));
    for(const result of results){assert.equal(result.digest,results[0].digest,'各端确认状态相同');assert.deepEqual(result.inputs,results[0].inputs,'各端确认录像输入相同');assert.equal(result.network.route,route);assert.ok(result.network.maxRollback<=12);assert.ok(Number.isInteger(result.network.resimulated)&&result.network.resimulated>=0);if(mode==='delay'){assert.equal(result.network.rollbacks,0);assert.equal(result.network.resimulated,0);assert.equal(result.calibration[2],129,'实测发送129次探测');assert.ok(result.calibration[3]>=96,'实测有效回复覆盖至少80%样本');assert.equal(result.calibration[8],result.network.delay,'采用实测确认的延迟');}else if(impaired)assert.ok(result.network.resimulated>0,'回滚模式产生重演帧统计');}
    report.rows.push({...entry,frames:limit,peers:results.map(({inputs,...rest})=>rest),result:'passed'});console.log(JSON.stringify(report.rows.at(-1)));
    for(const page of active)await page.evaluate(()=>{clearInterval(__networkTimer);__thkkdRuntime.network.close();});
  }
  assert.deepEqual(host.errors,[]);report.result='passed';
}catch(error){report.result='failed';report.error=String(error.stack||error);console.error(error);process.exitCode=1;}
finally{report.errors=host.errors;report.relayLog=relay.log();writeFileSync(resolve(output,'result.json'),JSON.stringify(report,null,2)+'\n');await host.close();await relay.close();}
