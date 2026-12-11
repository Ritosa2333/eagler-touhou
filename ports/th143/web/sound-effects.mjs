import {nativeSoundTable} from './native-sounds.mjs';
export {nativeSoundTable};
const f32=Math.fround;
const integer=x=>Number.isFinite(x)&&x>=-2147483648&&x<2147483648?(Math.trunc(x)|0):-2147483648;
const validId=id=>Number.isInteger(id)&&id>=0&&id<nativeSoundTable.length;

// 00473440 selects the first fmt/data chunks and copies their original PCM.
// Decoding performs no resampling; AudioBuffer retains each WAV's sample rate.
export function decodeOriginalWave(input){
 const bytes=input instanceof Uint8Array?input:new Uint8Array(input);
 const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 const tag=p=>String.fromCharCode(...bytes.subarray(p,p+4));
 if(bytes.length<12||tag(0)!=='RIFF'||tag(8)!=='WAVE')throw Error('Invalid original RIFF/WAVE');
 const end=v.getUint32(4,true)+8;if(end>bytes.length||end<12)throw Error('Truncated original WAVE');
 let format=null,data=null;
 for(let p=12;p+8<=end;){
  const size=v.getUint32(p+4,true),next=p+8+size;if(next>end)throw Error('Truncated WAVE chunk');
  if(tag(p)==='fmt '&&!format){
   if(size<16)throw Error('Truncated WAVE format');
   format={tag:v.getUint16(p+8,true),channelCount:v.getUint16(p+10,true),sampleRate:v.getUint32(p+12,true),byteRate:v.getUint32(p+16,true),align:v.getUint16(p+20,true),bitsPerSample:v.getUint16(p+22,true)};
  }else if(tag(p)==='data'&&!data)data=bytes.subarray(p+8,next);
  p=next+(size&1);
 }
 if(!format||!data)throw Error('Missing WAVE fmt/data');
 const {channelCount,sampleRate,bitsPerSample,align,byteRate}=format;
 if(format.tag!==1||![1,2].includes(channelCount)||![8,16].includes(bitsPerSample)||align!==channelCount*bitsPerSample/8||byteRate!==sampleRate*align||!sampleRate||data.length%align)throw Error('Unsupported original PCM format');
 const frameCount=data.length/align,channels=Array.from({length:channelCount},()=>new Float32Array(frameCount));
 const samples=new DataView(data.buffer,data.byteOffset,data.byteLength);
 for(let n=0;n<frameCount;n++)for(let c=0;c<channelCount;c++){
  const p=n*align+c*bitsPerSample/8;
  channels[c][n]=bitsPerSample===8?(samples.getUint8(p)-128)/128:samples.getInt16(p,true)/32768;
 }
 return {channels,channelCount,sampleRate,bitsPerSample,frameCount};
}

// 00472c80: MULSS, DIVSS, CVTTSS2SI. x is the native centered field coordinate.
export const soundPanFromX=x=>integer(f32(f32(f32(x)*1000)/192));
// 00473380 uses float32 at every arithmetic step, then truncates toward zero.
export function soundVolumeHundredthDb(base,percent=100){
 if(!Number.isInteger(percent)||percent<0||percent>100)throw Error('Invalid sound volume');
 if(!percent)return -10000;
 const t=f32(1-f32(percent/100)),cube=f32(f32(t*t)*t);
 return integer(f32(f32(1-cube)*f32(base+5000)))-5000;
}
// DirectSound SetPan attenuates one channel in hundredths of dB while the
// other stays at full volume. An equal-power StereoPanner would change this.
// https://learn.microsoft.com/en-us/previous-versions/windows/desktop/mt708938(v=vs.85)
export function directSoundChannelGains(pan,volume=0){
 if(!Number.isInteger(pan)||pan<-10000||pan>10000)throw Error('Invalid DirectSound pan');
 return [10**((volume-Math.max(0,pan))/2000),10**((volume+Math.min(0,pan))/2000)];
}

// 00472be0/472c80/472d60/472df0. A batch has 12 FIFO ID slots; repeated
// requests share one voice, with at most 60 positions averaged per batch.
export class NativeSoundQueue {
 constructor(){this.ids=new Int32Array(12);this.counts=new Int32Array(12);this.sums=new Int32Array(12);this.clear();}
 clear(){this.ids.fill(-1);this.counts.fill(0);this.sums.fill(0);}
 slot(id){for(let i=0;i<12;i++)if(this.ids[i]===id||this.ids[i]<0)return i;return -1;}
 request(id,pan=0){
  if(!validId(id)||!Number.isInteger(pan))return false;
  const i=this.slot(id);if(i<0)return false;
  if(this.ids[i]<0){this.ids[i]=id;this.counts[i]=1;this.sums[i]=pan;return true;}
  if(this.counts[i]<0||this.counts[i]>=60)return false;
  this.counts[i]++;this.sums[i]=(this.sums[i]+pan)|0;return true;
 }
 requestAt(id,x){return this.request(id,soundPanFromX(x));}
 stop(id){if(!validId(id))return false;const i=this.slot(id);if(i<0)return false;this.ids[i]=id;this.counts[i]=-1;return true;}
 drain(enabled=true){
  if(!enabled)return [];
  const events=[];for(let i=0;i<12&&this.ids[i]>=0;i++){const count=this.counts[i];events.push({id:this.ids[i],stop:count<0,count,pan:count>0?(Math.trunc(this.sums[i]/count)|0):0});}
  this.clear();return events;
 }
}

// readFile may be the resource worker's original-DAT read request. Installing
// all PCM before starting game callbacks prevents first-use decode stalls.
export async function loadOriginalSoundWaves(readFile){
 const waves=new Map();
 for(const {file} of nativeSoundTable)if(!waves.has(file))waves.set(file,decodeOriginalWave(await readFile(file)));
 return waves;
}

// Independent playback backend. Runtime call sites deliberately live outside
// this module so supervisor priority1 and immediate pause drains stay explicit.
export class OriginalSoundEffects {
 constructor(context,waves,{destination=context.destination,volume=100}={}){
  this.context=context;this.destination=destination;this.queue=new NativeSoundQueue();this.setVolume(volume);
  const buffers=new Map();for(const [file,wave] of waves){const buffer=context.createBuffer(wave.channelCount,wave.frameCount,wave.sampleRate);wave.channels.forEach((c,i)=>buffer.copyToChannel(c,i));buffers.set(file,buffer);}
  this.voices=nativeSoundTable.map(record=>({record,buffer:buffers.get(record.file),source:null,nodes:[],offset:0,startedAt:0,pan:0,wasPlaying:false,volume:0}));
 }
 setVolume(percent){soundVolumeHundredthDb(0,percent);this.volume=percent;}
 request(id,pan=0){return this.queue.request(id,pan);}
 requestAt(id,x){return this.queue.requestAt(id,x);}
 requestStop(id){return this.queue.stop(id);}
 flush(enabled=true){const events=this.queue.drain(enabled);for(const e of events)e.stop?this.stop(e.id,true):this.play(e.id,e.pan);return events;}
 playing(v){return !!v.source&&((v.record.playFlags&1)!==0||v.offset+this.context.currentTime-v.startedAt<v.buffer.duration);}
 stop(id,remember=false){
  const v=this.voices[id];if(!v)return;
  const active=this.playing(v);if(remember)v.wasPlaying=active;
  if(v.source){const position=v.offset+Math.max(0,this.context.currentTime-v.startedAt);v.offset=v.buffer.duration?position%v.buffer.duration:0;const source=v.source;v.source=null;source.onended=null;source.stop();source.disconnect();}
 }
 start(v){
  if(!v.buffer)throw Error(`Original sound is not loaded: ${v.record.file}`);
  const source=this.context.createBufferSource();source.buffer=v.buffer;source.loop=!!(v.record.playFlags&1);
  // DirectSound has one persistent channel graph per logical ID. Reuse it
  // across retriggers; only AudioBufferSourceNode is inherently single-use.
  if(!v.nodes.length){
   const merger=this.context.createChannelMerger(2),left=this.context.createGain(),right=this.context.createGain();
   if(v.buffer.numberOfChannels===1)v.nodes=[left,right,merger];
   else{const split=this.context.createChannelSplitter(2);split.connect(left,0);split.connect(right,1);v.nodes=[split,left,right,merger];}
   left.connect(merger,0,0);right.connect(merger,0,1);merger.connect(this.destination);
  }
  const left=v.nodes.at(-3),right=v.nodes.at(-2),gains=directSoundChannelGains(v.pan,v.volume);left.gain.value=gains[0];right.gain.value=gains[1];
  if(v.buffer.numberOfChannels===1){source.connect(left);source.connect(right);}else source.connect(v.nodes[0]);
  v.source=source;v.startedAt=this.context.currentTime;
  source.onended=()=>{if(v.source===source){v.source=null;v.offset=0;source.disconnect();}};
  source.start(v.startedAt,v.offset);
 }
 play(id,pan=0){
  const v=this.voices[id];if(!v)return;this.stop(id);v.offset=0;
  // SetPan rejects out-of-range values; the existing DS pan stays unchanged.
  if(Number.isInteger(pan)&&pan>=-10000&&pan<=10000)v.pan=pan;
  v.volume=soundVolumeHundredthDb(v.record.volumeHundredthDb,this.volume);this.start(v);
 }
 pause(){this.queue.clear();for(let id=0;id<this.voices.length;id++)this.stop(id,true);}
 resume(){for(const v of this.voices)if(v.wasPlaying&&!this.playing(v))this.start(v);}
 consumeRuntime(runtime){
  const count=runtime._boot_sound_count?.()||0;if(!count)return;
  try{if(this.context.state!=='running')return;const base=runtime._boot_sound_buffer()/4;
   for(let i=0;i<count;i++){const p=base+i*4,kind=runtime.HEAP32[p],id=runtime.HEAP32[p+1],pan=runtime.HEAP32[p+2];this.setVolume(runtime.HEAP32[p+3]);if(kind===1)this.play(id,pan);else if(kind===2)this.stop(id,true);else if(kind===3)this.pause();else if(kind===4)this.resume();}
  }finally{runtime._boot_sound_consume();}
 }
 dispose(){this.queue.clear();for(let id=0;id<this.voices.length;id++){this.stop(id);for(const n of this.voices[id].nodes)n.disconnect();this.voices[id].nodes=[];}}
}
