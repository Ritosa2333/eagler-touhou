// Keep compressed OGG and a bounded queue of PCM on Web Audio's sample clock.
export class OggStream {
  constructor(context,destination,onError){
    Object.assign(this,{context,destination,onError,serial:0,closed:false,nextTime:0,underruns:0,minQueuedMs:Infinity});
    this.pending=new Map();this.nodes=new Set();
    this.worker=new Worker(new URL('./vendor/ogg-stream-worker.mjs',import.meta.url),{type:'module'});
    this.worker.onmessage=({data})=>{const p=this.pending.get(data.id);if(!p)return;this.pending.delete(data.id);data.error?p.reject(Error(data.error)):p.resolve(data.result);};
    this.worker.onerror=e=>{this.failure=Error(e.message||'OGG worker failed');for(const p of this.pending.values())p.reject(this.failure);this.pending.clear();};
  }
  request(type,fields={},transfer=[]){if(this.failure)return Promise.reject(this.failure);return new Promise((resolve,reject)=>{const id=++this.serial;this.pending.set(id,{resolve,reject});this.worker.postMessage({id,type,...fields},transfer);});}
  async start(url,track){
    const response=await fetch(url);if(!response.ok)throw Error('OGG HTTP '+response.status);const bytes=await response.arrayBuffer();if(this.closed)return;
    await this.request('open',{bytes,loopStart:track.loopStart,loopEnd:track.loopEnd,sampleRate:track.sampleRate},[bytes]);
    const first=await this.request('next');if(this.closed)return;
    this.startTime=this.nextTime=this.context.currentTime+.1;this.enqueue(first);
    this.timer=setInterval(()=>void this.pump(),100);void this.pump();
  }
  enqueue({channels,sampleRate}){
    if(this.closed)return;
    const now=this.context.currentTime;if(this.nextTime<now){this.underruns++;this.nextTime=now+.05;}
    const buffer=this.context.createBuffer(channels.length,channels[0].length,sampleRate);channels.forEach((c,i)=>buffer.copyToChannel(c,i));
    const node=this.context.createBufferSource();node.buffer=buffer;node.connect(this.destination);this.nodes.add(node);
    node.onended=()=>{node.disconnect();this.nodes.delete(node);};node.start(this.nextTime);this.nextTime+=buffer.duration;
  }
  async pump(){
    if(this.busy||this.closed)return;this.busy=true;
    try{while(!this.closed&&this.nextTime-this.context.currentTime<5)this.enqueue(await this.request('next'));}
    catch(e){if(!this.closed){this.failure=e;this.stop();console.error(e);this.onError(e);}}finally{this.busy=false;}
  }
  health(){const queuedMs=Math.max(0,this.nextTime-this.context.currentTime)*1000;this.minQueuedMs=Math.min(this.minQueuedMs,queuedMs);return {queuedMs,minQueuedMs:this.minQueuedMs,underruns:this.underruns,error:this.failure?.message};}
  stop(when=this.context.currentTime){if(this.closed)return;this.closed=true;clearInterval(this.timer);this.worker.terminate();for(const p of this.pending.values())p.reject(Error('OGG stream closed'));this.pending.clear();for(const node of this.nodes){try{node.stop(when);}catch{}}}
  disconnect(){for(const node of this.nodes)node.disconnect();this.nodes.clear();}
}
