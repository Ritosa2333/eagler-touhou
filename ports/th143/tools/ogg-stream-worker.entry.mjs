import {OggVorbisDecoder} from '@wasm-audio-decoders/ogg-vorbis';
let decoder, input, offset=0, position=0, loopStart=0, loopEnd=0, repeated=false, expectedRate=44100;
async function restart(){await decoder.reset();offset=position=0;repeated=true;}
async function next(){
  for(let attempts=0;attempts<4096;attempts++){
    if(position>=loopEnd)await restart();
    const end=Math.min(input.length,offset+16384);
    const flushing=offset>=input.length;
    const result=flushing?await decoder.flush():await decoder.decode(input.subarray(offset,end));offset=end;
    if(result.errors?.length)throw Error(result.errors[0].message);
    if(result.samplesDecoded){
      if(result.sampleRate!==expectedRate||result.channelData.length!==2)throw Error('OGG format does not match native music');
      const begin=position;position+=result.samplesDecoded;
      const from=Math.max(begin,repeated?loopStart:0),to=Math.min(position,loopEnd);
      if(to>from)return {channels:result.channelData.map(c=>c.slice(from-begin,to-begin)),sampleRate:result.sampleRate,from,to};
    }else if(flushing){
      if(position<loopEnd)throw Error(`OGG stream ended at ${position}, expected ${loopEnd}`);
      await restart();
    }
  }
  throw Error('Unable to decode OGG loop');
}
let queue=Promise.resolve();
self.onmessage=({data})=>{queue=queue.then(async()=>{
  try{
    if(data.type==='open'){
      input=new Uint8Array(data.bytes);loopStart=data.loopStart;loopEnd=data.loopEnd;expectedRate=data.sampleRate;
      if(!(loopEnd>loopStart&&loopStart>=0))throw Error('Invalid native music loop');
      decoder=new OggVorbisDecoder();await decoder.ready;
      self.postMessage({id:data.id,result:true});
    }else if(data.type==='next'){
      const result=await next();self.postMessage({id:data.id,result},result.channels.map(c=>c.buffer));
    }else throw Error('Unknown OGG decoder request');
  }catch(error){self.postMessage({id:data.id,error:error.message});}
});};
