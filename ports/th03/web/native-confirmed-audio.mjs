const EFFECT_DISPATCH=8, SHOT=1;
const EMPTY=new Int32Array(0);

export function ownsShot(bytes,at,seat){
  return bytes[at]===EFFECT_DISPATCH&&bytes[at+1]===seat+1&&bytes[at+2]===SHOT&&bytes[at+3]===0;
}

export function confirmedAudioCommands(bytes,seat,played){
  if(!played)return bytes;
  const result=new Uint8Array(bytes.length);
  let size=0;
  for(let at=0;at<bytes.length;at+=4){
    if(played&&ownsShot(bytes,at,seat)){played--;continue;}
    result.set(bytes.subarray(at,at+4),size);
    size+=4;
  }
  return result.subarray(0,size);
}

export function synthesizeConfirmedAudio(engine,commands){
  if(!commands)return EMPTY;
  engine.HEAPU8.set(commands,engine._th03_classic_audio_commands());
  if(engine._th03_classic_audio_commit(commands.length/4)!==0)throw Error('原生音频提交失败');
  const start=engine._th03_classic_audio()>>>2;
  return engine.HEAP32.slice(start,start+engine._th03_classic_audio_frames()*2);
}

// Confirmation publishes gameplay and recording immediately. Native synthesis
// stays FIFO but yields between slices when a burst of confirmations arrives.
export function queueConfirmedAudio(render,{onError,now=()=>performance.now(),schedule=fn=>setTimeout(fn,0)}={}){
  const pending=[];
  let active=true,scheduled=false;
  function wake(){
    if(scheduled||!active||!pending.length)return;
    scheduled=true;
    schedule(()=>{
      scheduled=false;
      if(!active)return;
      try{
        const deadline=now()+3;
        for(let n=0;n<3&&active&&pending.length&&(n===0||now()<deadline);n++)render(pending.shift());
        wake();
      }catch(error){stop();onError(error);}
    });
  }
  function stop(){active=false;pending.length=0;}
  return {push(value){pending.push(value);wake();},flush(){while(active&&pending.length)render(pending.shift());},stop};
}
