// One installed launch owner per document. Runtime readiness and actual presentation
// are separate from the browser's completion of a module import.
let installed=null;
export function installPageLaunchContext(context){
 if(installed&&installed!==context)throw new Error('A page launch context is already installed');
 installed=context;return context;
}
export function getPageLaunchContext(){return installed;}
export function createPageLaunchContext({config={},readAudioLevels=()=>null,onPresented=()=>{},onStartupPresented=()=>{},onRuntimeInfo=()=>{},onHealth=()=>{},onExit=()=>false}={}){
 const controller=new AbortController(),settings=structuredClone(config),waiters=[];
 let runtime=null,ready=false,failure=null,stopped=false;
 const frameCosts=new Float32Array(360);
 let graphics=null,first=-1,last=-1,frames=0,maxGap=0,samples=0;
 const resetHealth=()=>{first=last=-1;frames=maxGap=samples=0;};
 function observePresentation({now,workMs,gl,audio}){
  if(gl&&gl!==graphics){
   graphics=gl;
   try{
    const info=gl.getExtension('WEBGL_debug_renderer_info');
    const renderer=gl.getParameter(info?.UNMASKED_RENDERER_WEBGL??gl.RENDERER);
    if(typeof renderer==='string'&&renderer)onRuntimeInfo({renderer,architecture:'wasm'});
   }catch{} // The browser may withhold the renderer name.
  }
  if(!Number.isFinite(now)||!Number.isFinite(workMs)||workMs<0)return;
  if(last<0||now<=last||now-last>=1000){resetHealth();first=last=now;return;}
  maxGap=Math.max(maxGap,now-last);last=now;frames++;
  frameCosts[samples++%frameCosts.length]=workMs;
  const elapsed=now-first;
  if(elapsed<1000)return;
  const sorted=frameCosts.slice(0,Math.min(samples,frameCosts.length)).sort();
  const frame={fps:frames*1000/elapsed,maxGapMs:maxGap,frameMs:workMs,p95Ms:sorted[Math.ceil(sorted.length*.95)-1]};
  const outputLatency=audio?.outputLatency,baseLatency=audio?.baseLatency;
  const outputLatencyMs=Number.isFinite(outputLatency)&&outputLatency>=0
   ?(outputLatency+(Number.isFinite(baseLatency)&&baseLatency>=0?baseLatency:0))*1000:undefined;
  onHealth(frame,audio?{backend:'web-audio',state:audio.state,outputLatencyMs}:undefined);
  resetHealth();first=last=now;
 }
 const notify=()=>{while(waiters.length){const {resolve,reject}=waiters.shift();if(failure)reject(failure);else if(ready)resolve(runtime);}};
 const stopRuntime=()=>{if(runtime&&!stopped){stopped=true;runtime.exit();}};
 const context={
  get runtime(){return ready&&!failure?runtime:null;},get config(){return structuredClone(settings);},get signal(){return controller.signal;},
  get audioLevels(){return readAudioLevels();},
  bindRuntime(value){
   if(!value||['keyboard','clearInput','exit'].some(name=>typeof value[name]!=='function'))throw new TypeError('Runtime page hooks are incomplete');
   if(runtime&&runtime!==value)throw new Error('A runtime is already bound to this launch');
   runtime=value;if(failure){stopRuntime();return false;}return true;
  },
  finish(){if(failure)return false;if(!runtime)throw new Error('Runtime cannot be ready before hooks exist');ready=true;notify();return true;},
  fail(error){if(failure)return;failure=error instanceof Error?error:new Error(String(error));ready=false;notify();},
  waitRuntime(){if(failure)return Promise.reject(failure);if(ready)return Promise.resolve(runtime);return new Promise((resolve,reject)=>waiters.push({resolve,reject}));},
  noteStartupPresented(actual){if(actual===true&&runtime&&!failure&&!controller.signal.aborted)onStartupPresented(true);},
  runtimeInfo(info){if(ready&&!failure&&!controller.signal.aborted)onRuntimeInfo(info);},
  notePresented(actual,telemetry){if(actual===true&&ready&&!failure&&!controller.signal.aborted){
   onPresented(true);if(telemetry)observePresentation(telemetry);
  }},
  resetPresentationHealth:resetHealth,
  requestExit(){return ready&&!failure&&!controller.signal.aborted?onExit():false;},
  abort(){if(controller.signal.aborted)return;controller.abort();failure??=new DOMException('Runtime launch owner exited','AbortError');ready=false;try{stopRuntime();}finally{notify();}}
 };
 return context;
}
