import {encodeReplay} from './native-replay.mjs';
import {writeRoomReplay} from './managed-storage.mjs';

// Each file owns the native V14 opening checkpoint and exact ticks of one match.
let rows=[];
let writing=Promise.resolve();
globalThis.onmessage=({data})=>{
  if(data.type==='begin'){rows=[];return;}
  if(data.type==='append'){rows.push(...data.rows);return;}
  if(data.type!=='save')return;
  const {id,frames,native,focus,difficulty,seed,match,restartVote}=data;
  const captured=rows.slice(0,frames);rows=[];
  writing=writing.then(async()=>{
    const bytes=await encodeReplay(captured,focus,native,{inputFormat:'confirmed-match/1',difficulty,seed,sharedIntermission:true,shortKnockback:true,...(match?{match}:{}),...(restartVote?{restartVote:true}:{})});
    const path=`replay/native-${Date.now()}-${crypto.randomUUID()}.th03r`;
    await writeRoomReplay(path,bytes);
    globalThis.postMessage({id,path,bytes,match},[bytes.buffer]);
  }).catch(error=>globalThis.postMessage({id,error:String(error?.message||error)}));
};
