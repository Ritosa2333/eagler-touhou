const mixes=new WeakMap();
export function originalVolumeRaw(kind,percent,baseRaw=0){
 if(!['bgm','se'].includes(kind)||!Number.isInteger(percent)||percent<0||percent>100||!Number.isInteger(baseRaw)||baseRaw< -10000||baseRaw>0)
  throw new Error('Original game volume domain rejected');
 if(percent===0)return -10000;
 const remaining=Math.fround(1-Math.fround(percent/100));
 const power=kind==='bgm'?Math.fround(remaining*remaining):Math.fround(remaining*remaining*remaining);
 return Math.trunc(Math.fround(1-power)*(baseRaw+5000))-5000;
}
export async function createGameAudioOutput(context){
 if(!context.audioWorklet||typeof globalThis.AudioWorkletNode!=='function')return context.destination;
 try{
  await context.audioWorklet.addModule(new URL('./peak-limiter-worklet.mjs',import.meta.url));
  const limiter=new AudioWorkletNode(context,'th128-peak-limiter',{
   numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[2],channelCount:2,channelCountMode:'explicit',
  });
  limiter.connect(context.destination);
  return limiter;
 }catch{
  return context.destination;
 }
}
export function bindGameAudioMix(context,effects,{musicVolume,effectsVolume},output=context.destination,{originalBgm=false}={}){
 if(effects.context&&effects.context!==context)throw Error('Game audio output has a foreign owner');
 if(mixes.has(effects))throw Error('Game audio output is already configured');
 const bgm=context.createGain();bgm.connect(output);
 const mix={context,bgm,effects,output,originalBgm};mixes.set(effects,mix);applyGameAudioMix(effects,{musicVolume,effectsVolume});return mix;
}
export function applyGameAudioMix(effects,{musicVolume,effectsVolume}){
 const found=mixes.get(effects);if(!found)return false;
 if(![musicVolume,effectsVolume].every(n=>Number.isFinite(n)&&n>=0&&n<=100))throw Error('Invalid game audio gain');
 found.musicVolume=musicVolume;
 found.bgm.gain.value=musicVolume&&found.originalBgm?Math.pow(10,originalVolumeRaw('bgm',musicVolume)/2000):musicVolume/100;
 effects.gain.value=effectsVolume/100;return true;
}
export function musicMixDestination(context,effects){const mix=mixes.get(effects);return mix?.context===context?mix.bgm:effects;}
export function battleAudioOutput(context,effects){const mix=mixes.get(effects);return mix?.context===context&&mix.originalBgm?mix.output:null;}
export function battleMusicVolume(context,effects){const mix=mixes.get(effects);return mix?.context===context&&mix.originalBgm?mix.musicVolume:null;}
