export function decodePCM16(bytes,channels){
 if(channels<1||channels>2||bytes.length%(channels*2))throw Error('Invalid PCM16 block');
 const frames=bytes.length/(channels*2),view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),output=Array.from({length:channels},()=>new Float32Array(frames));
 for(let f=0,p=0;f<frames;f++)for(let c=0;c<channels;c++,p+=2)output[c][f]=view.getInt16(p,true)/32768;
 return output;
}
