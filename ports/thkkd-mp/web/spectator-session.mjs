import {unpackInputs} from './multiplayer-input.mjs';
import {encodeMultiplayerReplay,validateReplayHeader} from './multiplayer-replay.mjs';
import {contractIdentity} from './network-session.mjs';
export class SpectatorSession {
  constructor(network){this.network=network;this.core=network.core;this.simulation=network.simulation;this.ready=false;this.busy=false;this.closed=false;this.restores=0;this.failure=null;this.core.thkkdSpectator=this;}
  check(value){return this.network.check(value);}
  status(){const v=this.network.words(this.core._thkkd_sv_status(),14);return {bootstrapped:!!v[0],initialized:!!v[1],position:v[2],received:v[3],edge:v[4],ended:!!v[5],seeking:!!v[6],paused:!!v[7],following:!!v[8],published:v[9],failed:!!v[10],reconnects:v[11],abi:v[12],interrupted:!!v[13],restores:this.restores};}
  restore(bytes,frame){
    if(frame!==0)throw Error('旁观回放需要完整开局输入根');const header=validateReplayHeader(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)));
    const expected=this.network.options;
    if(['count','host','difficulty','seed','challenge'].some(key=>header.session[key]!==expected[key])||
       !Array.isArray(header.session.selections)||header.session.selections.length!==expected.count||
       header.session.selections.some(value=>!Number.isInteger(value)||value<0||value>8))throw Error('旁观初始状态与房间不同');
    const timing=header.network;if(!timing||timing.mode!==this.network.mode||!Number.isInteger(timing.delay)||timing.delay<0||timing.delay>9)throw Error('旁观开局契约不同');
    this.header=header;this.ready=false;this.restores++;this.simulation.platform.setSeeking(true);this.simulation.start(header.session,{readOnly:true});
    this.initialCheck=(async()=>{
      const {contractHash,abi:baseAbi}=await contractIdentity(header.session,timing.mode,this.network.requestedDelay,this.network.automatic,this.network.buildId);
      if(this.closed)return;
      if(timing.contractHash!==contractHash)throw Error('旁观开局契约不同');
      let abi=baseAbi;if(timing.mode==='delay')abi=(abi^(0x41440000|256|(timing.delay<<4)))>>>0;
      if(abi!==this.status().abi)throw Error('旁观协议身份不同');
      const value=await this.simulation.digest();
      if(this.closed)return;
      if(value!==header.initial.digest)throw Error('旁观初始状态摘要不同');
      this.ready=true;
    })();return true;
  }
  tick(words,frame,seeking){const inputs=unpackInputs(words);if(frame!==this.simulation.frame)throw Error('旁观输入游标不连续');this.simulation.platform.setSeeking(seeking);this.simulation.step(inputs);this.simulation.platform.seekAudioTick();return true;}
  audio(){const status=this.status(),p=this.simulation.platform,paused=status.paused||status.ended&&status.position===status.received||document.hidden;p.playbackPaused=paused;p.setSeeking(status.seeking);if(paused&&!p.suspended)void p.suspend();else if(!paused&&!status.seeking&&p.suspended)void p.resume();}
  pump(){if(this.closed)return;this.check(this.core._thkkd_net_pump(performance.now()*1000));}
  async advance(budget=1){
    if(this.busy||this.closed)return false;if(this.failure)throw this.failure;this.busy=true;
    try{
      this.pump();this.check(this.core._thkkd_sv_step(0));if(this.initialCheck){const ready=this.initialCheck;this.initialCheck=null;await ready;}
      if(!this.ready||this.closed)return false;this.check(this.core._thkkd_sv_step(this.status().seeking?4096:budget));this.audio();return true;
    }catch(error){this.failure=error;throw error;}finally{this.busy=false;}
  }
  async encode(){
    const pointer=this.core._thkkd_sv_header();if(!pointer)throw Error('旁观还没有收到完整开局');const {network,...header}=JSON.parse(this.core.UTF8ToString(pointer));
    const size=this.core._thkkd_sv_export_size(),address=this.core._thkkd_sv_export_data(),bytes=this.core.HEAPU8.slice(address,address+size),view=new DataView(bytes.buffer),count=header.session.count,inputs=[];
    for(let at=0;at<size;){const row=[];for(let i=0;i<count*3;++i){row.push(view.getUint32(at,true));at+=4;}inputs.push(unpackInputs(row));}
    const status=this.status();return encodeMultiplayerReplay({...header,ending:status.interrupted?'disconnected':status.ended?'complete':'stopped'},inputs);
  }
  close(){this.closed=true;this.core.thkkdSpectator=null;this.simulation.platform.setSeeking(false);}
}
