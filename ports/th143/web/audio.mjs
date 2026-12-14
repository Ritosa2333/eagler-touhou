// Original PCM, decoded off the animation thread. AudioBufferSource runs on
// the audio rendering thread and loops at the original sample boundaries.
export class OriginalAudio {
 constructor(onError){this.onError=onError;this.context=null;this.source=null;this.current=-1;this.requested=-1;this.generation=0;this.serial=-1;this.ownerStopped=false;this.cache=new Map();this.music=[];this.pending=new Map();this.worker=new Worker(new URL('./audio-worker.mjs',import.meta.url),{type:'module'});
  this.worker.onmessage=({data})=>{const p=this.pending.get(data.id);if(!p)return;this.pending.delete(data.id);data.error?p.reject(Error(data.error)):p.resolve(data.channels);};
  this.worker.onerror=e=>{for(const p of this.pending.values())p.reject(Error(e.message));this.pending.clear();};
 }
 prepare(){if(!this.context){this.context=new AudioContext({latencyHint:'playback'});this.gain=this.context.createGain();this.gain.connect(this.context.destination);}return this.context;}
 async unlock(){try{this.prepare();if(this.context.state!=='running')await this.context.resume();if(!this.ownerStopped&&this.requested<0&&this.music.length)this.play(0);}catch(e){this.onError(e);}}
 async play(index){
  const track=this.music[index]?.audio;if(!this.context||!track)return;
  const id=++this.generation;this.requested=index;
  // Resolve superseded requests; their transferred buffers cannot become active.
  for(const p of this.pending.values())p.resolve(null);this.pending.clear();
  try{
   let buffer=this.cache.get(index);
   if(!buffer){const channels=await new Promise((resolve,reject)=>{this.pending.set(id,{resolve,reject});this.worker.postMessage({id,track});});if(!channels||id!==this.generation)return;
    buffer=this.context.createBuffer(track.channels,channels[0].length,track.sampleRate);
    for(let c=0;c<channels.length;c++)for(let offset=0;offset<channels[c].length;offset+=262144){if(id!==this.generation)return;buffer.copyToChannel(channels[c].subarray(offset,offset+262144),c,offset);await new Promise(r=>setTimeout(r,0));}
    this.cache.set(index,buffer);for(const k of this.cache.keys())if(k!==index&&k!==0)this.cache.delete(k);
   }
   if(id!==this.generation)return;const next=this.context.createBufferSource();next.buffer=buffer;next.loop=true;next.loopStart=track.loopStart/track.sampleRate;next.loopEnd=track.loopEnd/track.sampleRate;next.connect(this.gain);
   const when=this.context.currentTime+.025;next.start(when);if(this.source){const old=this.source;old.stop(when);old.onended=()=>old.disconnect();}this.source=next;this.current=index;
  }catch(e){if(id===this.generation){this.requested=-1;this.onError(e);}}
 }
 update(state){const changed=state[14]!==this.serial;if(changed)this.ownerStopped=state[13]<0;if(state[0]===10)this.ownerStopped=true;if(!this.context)return;this.gain.gain.setTargetAtTime(state[8]/100,this.context.currentTime,.01);if(changed){this.serial=state[14];if(this.serial>0){if(this.ownerStopped)this.stop();else this.play(state[13]);}}if(state[0]===10)this.stop();}
 stop(){if(this.requested<0&&!this.source)return;++this.generation;this.source?.stop();this.source?.disconnect();this.source=null;this.current=this.requested=-1;for(const p of this.pending.values())p.resolve(null);this.pending.clear();}
}
