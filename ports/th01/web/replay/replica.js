import {stable,fingerprint} from './tape.js';
import {GAME,SOURCE_PATHS,WORKER} from './profile.js';
const previousTape={
  '../replay/tape.js':'74ddc4f6ae282c301a1fef60a21b616bec211696b413011918589c682fa27a0b',
  '../replay/scenes.js':'74dd0325046b87b910ef4c193fd915f102716d013709cf4546c2e787f4e9d719',
};
// The ordinary-frame change only paces live play. A tape already fixes every
// command. Keep all other source digests and the room protocol unchanged.
const previousLoop={'../app.js':'6ab54af8ea21c2dc5bda9e6fc1608caef2dea21481ca12a7e88185c3a7364b37'};
const roomSources=[{},previousTape];
export const soloSources=[...roomSources,previousLoop,{...previousTape,...previousLoop}];
async function matchesSource(header){
  if(header.game!==GAME)return false;
  for(const source of header.adapter==='native-local/1'?soloSources:roomSources)
    if(header.identity===await fingerprint(SOURCE_PATHS,source))return true;
  return false;
}
// A fresh ordinary runtime Worker; no player instance is used for playback.
export async function createReplica(header,{onFrame=()=>{},onEvent=()=>{},onProgress=()=>{},signal}={}){
  if(signal?.aborted)throw Error('回放启动已取消');
  if(!await matchesSource(header))throw Error('录像作品或浏览器运行版本不匹配');
  if(signal?.aborted)throw Error('回放启动已取消');
  const worker=new Worker(new URL(WORKER,import.meta.url),{type:'module'}),pending=new Map();let serial=0,closed=false;
  function stop(){if(closed)return;closed=true;signal?.removeEventListener('abort',stop);worker.terminate();for(const p of pending.values()){clearTimeout(p.timer);p.reject(Error('回放实例已停止'));}pending.clear();}
  signal?.addEventListener('abort',stop,{once:true});
  function request(type,args=[],extra={}){
    if(closed)return Promise.reject(Error('回放实例已停止'));
    const id=++serial;return new Promise((resolve,reject)=>{const timer=setTimeout(()=>{pending.delete(id);reject(Error('回放线程响应超时'));stop();},120000);pending.set(id,{resolve,reject,timer});worker.postMessage({type,args,id,...extra});});
  }
  worker.onmessage=({data})=>{
    if(data.type==='frame'){try{onFrame(data.bitmap);}finally{data.bitmap.close();worker.postMessage({type:'frame-ack',sequence:data.sequence});}return;}
    if(data.type==='notify'){onProgress(data.message.message||'');return;}
    if(['music','se','sfx','se-stop','native-audio','battle-audio','replay-audio-reset'].includes(data.type)){onEvent(data);return;}
    const p=pending.get(data.id);if(!p)return;pending.delete(data.id);clearTimeout(p.timer);
    if(data.type==='error')p.reject(Error(data.message));else p.resolve({value:data.result,status:data.status});
  };
  worker.onerror=e=>{for(const p of pending.values()){clearTimeout(p.timer);p.reject(Error(e.message));}pending.clear();stop();};
  try{
    const loaded=await request('load',[],{configure:[header.hostSlot,0,header.players],settings:header.settings,header,spectator:true});
    if(stable(loaded.value)!==stable(header.opening))throw Error('录像开局资源校验不一致');
    await request('setRawPresentation',[true]);await request('start');
    let frame=0,executed=0,scene=null;
    return {
      get frame(){return frame;},get executed(){return executed;},get scene(){return scene;},stop,
      async advance(row){
        const r=await request('execute',[],{frame,inputs:row.inputs,offlineMask:row.offlineMask,replay:false,capture:false,hash:row.hash!==null});
        if(r.status.proof!==row.proof||(row.hash!==null&&stable(r.value)!==stable(row.hash)))throw Error('录像模拟校验不一致：第 '+frame+' 步');
        await request('confirm',[frame+1]);scene=r.status.scene??null;frame++;executed++;return r;
      },
      async advanceBatch(rows){
        const r=await request('executeBatch',[],{frame,rows});frame+=rows.length;executed+=rows.length;scene=r.status.scene??null;return r;
      },
      present:()=>request('present'),
      async save(){const r=await request('replaySave',[header.identity]);return r.value;},
      async restore(bytes,baseBytes){const r=await request('replayLoad',[bytes,baseBytes,header.identity]);frame=r.value.frame;return r.value;},
      request
    };
  }catch(e){stop();throw e;}
}
