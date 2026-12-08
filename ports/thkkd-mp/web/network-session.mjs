import {packInput,unpackInputs,equalInput} from './multiplayer-input.mjs';
import {identity as rulesIdentity} from './multiplayer-rules.mjs';
import {MultiplayerRecording,sha256Bytes,hexBytes} from './multiplayer-replay.mjs';
import {SpectatorSession} from './spectator-session.mjs';
const invalid=0xffffffff;
export async function contractIdentity(options,mode,delay,automatic,buildId){
  const contract={count:options.count,host:options.host,difficulty:options.difficulty,seed:options.seed,selections:options.selections.slice(0,options.count),challenge:options.challenge===true,mode,delay:mode==='delay'&&automatic?'measured':delay,rulesIdentity,buildId};
  const hash=await sha256Bytes(new TextEncoder().encode(JSON.stringify(contract))),view=new DataView(hash.buffer,hash.byteOffset,hash.byteLength);
  return {contract,contractHash:hexBytes(hash),abi:view.getUint32(0,true)||1};
}
export class NetworkSession {
  constructor(simulation){this.simulation=simulation;this.core=simulation.core;this.started=false;this.correctingTo=0;this.rollbackCount=0;this.maxRollback=0;this.resimulated=0;}
  check(value){if(value<0){const message=this.core.UTF8ToString(this.core._thkkd_net_error());throw Error(message==='Peer gameplay contracts differ'?'联机程序版本或开局参数不一致，请返回房间，更新程序后双方重新准备。':message);}return value;}
  words(pointer,count){return [...this.core.HEAPU32.subarray(pointer>>>2,(pointer>>>2)+count)];}
  status(){const v=this.words(this.core._thkkd_net_status(),14);return {ready:!!v[0],delay:v[1],last:v[2],confirmed:v[3],rollback:v[4],captured:v[5],sent:v[6],received:v[7],repairs:v[8],mode:v[9],calibrating:!!v[10],finishing:!!v[11],retired:!!v[12],disconnected:!!v[13],route:this.core.UTF8ToString(this.core._thkkd_net_route()),rollbacks:this.rollbackCount,maxRollback:this.maxRollback,resimulated:this.resimulated};}
  async connect({url,sessionId,local=0,mode='rollback',delay=0,automatic=true,allowWebsocketFallback=false,spectatorId=null,buildId=null,...options}){
    this.close();this.recording=null;const c=this.core,count=options.count??2,host=options.host??0,difficulty=options.difficulty??1,seed=options.seed;
    if(!['rollback','delay'].includes(mode)||![2,3].includes(count)||!Number.isInteger(local)||local<0||local>=count||
       !Number.isInteger(host)||host<0||host>=count||!Number.isInteger(difficulty)||difficulty<0||difficulty>4||
       !Number.isInteger(seed)||seed<0||seed>65535||typeof automatic!=='boolean'||typeof allowWebsocketFallback!=='boolean'||
       !Number.isInteger(delay)||delay<0||delay>9)throw Error('联机选项无效');
    const selections=(options.selections??[0,3,6]).slice(0,count);
    if(selections.length!==count||selections.some(v=>!Number.isInteger(v)||v<0||v>8))throw Error('联机机体选项无效');
    if(options.challenge!==undefined&&typeof options.challenge!=='boolean')throw Error('联机挑战选项无效');
    if(spectatorId!==null&&(typeof spectatorId!=='string'||!/^[A-Za-z0-9_-]{8,64}$/.test(spectatorId)))throw Error('旁观身份无效');
    this.options={count,host,difficulty,seed,selections,challenge:options.challenge===true};
    const parsed=new URL(url);if(!['ws:','wss:'].includes(parsed.protocol))throw Error('Relay 地址无效');
    this.local=local;this.mode=mode;this.requestedDelay=delay;this.automatic=automatic;
    if(buildId){this.buildId=String(buildId);}
    else{if(!this.build)this.build=await(await fetch('./manifest.json')).json();this.buildId=this.build.buildId;}
    const {contract,contractHash,abi}=await contractIdentity(this.options,mode,delay,automatic,this.buildId);
    this.contract=contract;this.contractHash=contractHash;this.abi=abi;
    const id=BigInt(sessionId);if(id<=0n||id>0xffffffffffffffffn)throw Error('联机会话编号无效');
    const bytes=new TextEncoder().encode(parsed.href+'\0');if(bytes.length>2048)throw Error('Relay 地址过长');c.HEAPU8.set(bytes,c._thkkd_net_url());
    c.HEAPU32.set([Number(id&0xffffffffn),Number(id>>32n),this.options.seed,this.abi,this.options.count,local,+(mode==='delay'),delay,+automatic],c._thkkd_net_config()>>>2);
    c.eaglerOptions={...c.eaglerOptions,netplayAllowWebsocketFallback:allowWebsocketFallback};
    if(spectatorId!==null){const idBytes=new TextEncoder().encode(spectatorId+'\0');if(idBytes.length<2||idBytes.length>128)throw Error('旁观身份无效');c.HEAPU8.set(idBytes,c._thkkd_sv_text());this.spectator=new SpectatorSession(this);this.check(c._thkkd_sv_connect());}
    else this.check(c._thkkd_net_connect(performance.now()*1000));this.connected=true;
  }
  close(){this.spectator?.close();this.spectator=null;if(this.core._thkkd_net_close)this.core._thkkd_net_close();this.connected=false;this.started=false;this.correctingTo=0;this.rollbackCount=0;this.maxRollback=0;this.resimulated=0;this.stages=new Map();this.publishFrame=0;this.publishing=false;this.publicationError=null;this.publisherHeader=null;this.terminal=null;this.localResults=false;this.truncated=false;this.terminalDigest=null;this.spectatorsFinished=false;}
  saveEnding(){if(this.truncated)return 'disconnected';const kind=this.terminal?.kind;return kind==='ending'||kind==='extra-clear'?'complete':'stopped';}
  saveResult(){const kind=this.terminal?.kind;return kind==='ending'||kind==='extra-clear'||kind==='gameover'?kind:null;}
  commit(){
    const c=this.core,s=this.simulation,status=this.status();if(status.rollback!==invalid)return;
    const through=Math.min(status.confirmed===invalid?-1:status.confirmed,s.frame-1);let ready=s.confirmedThrough;
    for(let frame=ready+1;frame<=through;frame++){
      if(!c._thkkd_net_confirmed(frame))break;const actual=unpackInputs(this.words(c._thkkd_net_confirmed_inputs(),this.options.count*3)),used=s.pendingInputs.get(frame);
      if(!used||actual.some((v,i)=>!equalInput(v,used[i])))throw Error('确认输入与已执行帧不同');ready=frame;
    }
    if(ready>s.confirmedThrough)s.confirm(ready);this.publish();
    if(this.terminal&&!this.localResults&&s.confirmedThrough===this.terminal.frame){
      this.terminalDigest=s.digest();this.check(c._thkkd_net_finish(this.terminal.frame));s.check(c._thkkd_mp_finish_local());this.localResults=true;this.onComplete?.(this.terminal);
    }
  }
  // 终局确认阶段有玩家退出时，用最后的已确认前缀完成本地收尾；结局与保存仍在本机继续。
  finishTruncated(){
    const c=this.core,s=this.simulation,frame=s.confirmedThrough;
    if(frame<0)throw Error('局末确认前玩家联机通道已断开');
    this.truncated=true;this.terminal={...(this.terminal||{}),frame,truncated:true};this.terminalDigest=s.digest();
    s.check(c._thkkd_mp_finish_local());this.localResults=true;this.onComplete?.(this.terminal);
  }
  publish(){
    if(this.local!==0||this.spectator||this.publicationError||!this.publisherHeader)return;
    const c=this.core;
    try{
      const failure=c.UTF8ToString(c._thkkd_sv_error());if(failure)throw Error(failure);
      if(!this.publishing){const bytes=this.publisherHeader;if(bytes.length>4096)throw Error('旁观开局记录过大');c.HEAPU8.set(bytes,c._thkkd_sv_buffer());this.check(c._thkkd_sv_begin(bytes.length));this.publishing=true;}
      while(this.publishFrame<=this.simulation.confirmedThrough){const info=this.stages.get(this.publishFrame);if(!info)throw Error('旁观缺少已执行帧的关卡记录');const result=c._thkkd_sv_record(this.publishFrame,info.stage,info.boss);if(result!==1)throw Error(c.UTF8ToString(c._thkkd_sv_error())||'旁观确认帧发布失败');this.stages.delete(this.publishFrame++);}
    }catch(error){this.publicationError=error.message;}
  }
  finishSpectators(){this.publish();return this.local!==0||this.publishing&&this.core._thkkd_sv_finish(this.simulation.confirmedThrough+1)===1;}
  simulate(){
    const c=this.core,s=this.simulation;if(!this.check(c._thkkd_net_prepare(s.frame)))return false;
    const frame=s.frame,inputs=unpackInputs(this.words(c._thkkd_net_decision(),this.options.count*3)),stage=c._thkkd_word(0xb3e2ec),boss=c._thkkd_word(0xa7ea98),phase=c._thkkd_word(0xa733c0),tick=c._thkkd_word(0xb3e2e8);s.step(inputs,{confirm:false});if(this.local===0)this.stages.set(frame,{stage,boss:boss!==2&&c._thkkd_word(0xa7ea98)===2?1:0});this.check(c._thkkd_net_mark(frame));
    if(!this.terminal){
      const scene=c._thkkd_word(0xa8ce58);
      if(scene!==100&&scene!==99){this.terminal={frame,kind:scene===101||scene===102?'ending':stage===6&&phase===25&&tick===511?'extra-clear':'return-room'};this.correctingTo=Math.min(this.correctingTo,s.frame);}
      else if(scene===100&&c._thkkd_word(0xa78e2c)===2){this.terminal={frame,kind:'gameover'};this.correctingTo=Math.min(this.correctingTo,s.frame);}
    }
    this.commit();return true;
  }
  pump(){
    if(!this.connected)return false;const c=this.core,s=this.simulation;
    try{this.check(c._thkkd_net_pump(performance.now()*1000));}
    catch(error){if(this.localResults)return false;if(this.terminal){this.finishTruncated();return false;}throw error;}
    const status=this.status();
    if(this.localResults){if(!this.spectatorsFinished)this.spectatorsFinished=this.finishSpectators();return false;}
    if(!this.started&&!status.ready){if(status.disconnected)throw Error('玩家联机通道已断开');return false;}
    if(!this.started){s.start(this.options);c._thkkd_mp_local_seat(this.local);this.recording=new MultiplayerRecording(s);this.started=true;const recording=this.recording;recording.ready.then(()=>{if(this.recording===recording&&this.connected)this.publisherHeader=new TextEncoder().encode(JSON.stringify({...recording.header,network:{mode:this.mode,delay:this.status().delay,contractHash:this.contractHash}}));}).catch(error=>{this.publicationError=error.message;});}
    if(status.rollback!==invalid){const target=status.rollback;this.correctingTo=Math.max(this.correctingTo,s.frame);this.maxRollback=Math.max(this.maxRollback,s.frame-target);this.resimulated+=s.frame-target;++this.rollbackCount;if(this.terminal&&target<=this.terminal.frame)this.terminal=null;s.restore(target);this.check(c._thkkd_net_rewind(target));}
    if(s.frame<this.correctingTo){
      c._thkkd_mp_set_no_render?.(1);
      try{
        while(s.frame<this.correctingTo){
          if(s.frame===this.correctingTo-1)c._thkkd_mp_set_no_render?.(0);
          if(!this.simulate())return false;
        }
      }finally{c._thkkd_mp_set_no_render?.(0);}
    }
    this.correctingTo=0;this.commit();
    if(this.terminal&&!this.localResults&&status.disconnected){this.finishTruncated();return false;}
    return !this.terminal;
  }
  advance(sample,{limit=Infinity}={}){
    if(!this.pump()||this.simulation.frame>=limit)return false;
    const status=this.status(),frame=this.simulation.frame;
    if(status.captured<=frame&&!status.disconnected){this.core.HEAPU32.set(packInput(sample(status.captured)),this.core._thkkd_net_capture_words()>>>2);this.check(this.core._thkkd_net_capture_input(status.captured));}
    const advanced=this.simulate();if(!advanced&&status.disconnected)throw Error('玩家联机通道已断开');return advanced;
  }
  async drain(timeoutMs=1200){
    if(!this.localResults||this.truncated)return;const until=performance.now()+timeoutMs;
    while(this.connected){this.pump();const status=this.status();if(status.disconnected||status.retired&&(this.spectatorsFinished||this.publicationError))return;if(performance.now()>=until)return;await new Promise(resolve=>setTimeout(resolve,16));}
  }
}
