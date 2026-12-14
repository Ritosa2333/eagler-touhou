import {decodePCM16} from './pcm.mjs';
let controller;
self.onmessage=async({data:{id,track}})=>{
 controller?.abort();controller=new AbortController();const signal=controller.signal;
 try{
  const end=track.start+track.length-1;
  const response=await fetch('./thbgm.dat',{headers:{Range:`bytes=${track.start}-${end}`},signal});
  if(response.status!==206)throw Error(`thbgm.dat needs byte ranges (HTTP ${response.status})`);
  const bytes=new Uint8Array(await response.arrayBuffer());if(bytes.length!==track.length)throw Error('Truncated BGM');if(signal.aborted)return;
  const channels=decodePCM16(bytes,track.channels);self.postMessage({id,channels},channels.map(c=>c.buffer));
 }catch(error){if(error.name!=='AbortError')self.postMessage({id,error:error.message});}
};
