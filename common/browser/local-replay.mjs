// The native adapter owns parsing, stage bootstrap, fixed ticks and EOF.
// This host owns only asynchronous command ordering and presentation pacing.
export function createLocalReplay({inspect,open,resolveReplay=async ({path})=>({description:await inspect(path),open:(stage,currentPath)=>open(currentPath,stage)}),step,state,rewind,relocate,canRelocate=()=>!!relocate,perspective,rateControl=true,pauseAfterSeek=false,present=()=>{},deferPresentation=()=>false,stopLoop,prepare=async()=>{},audioState=()=>true,onState=()=>{},onError=()=>{},raf=fn=>requestAnimationFrame(fn),cancel=id=>cancelAnimationFrame(id),defer,cancelDeferred,now=()=>performance.now(),hidden=()=>document.hidden}) {
  let selected=null,path='',paused=false,rate=1,target=null,startFrame=0,last=null,credit=0,animation=0,continuation=0,closed=false,lastReport=-Infinity;
  let channel=null,pendingTask=null,taskSerial=0,stepPending=null,drawRevision=0,waitingForPaint=false;
  function soon(fn){
    if(defer)return defer(fn);
    // Seeking is CPU work, independent of the display refresh rate. Message
    // tasks yield to input/painting between bounded slices without the nested
    // setTimeout clamp, or waiting a whole RAF interval after every slice.
    if(!channel){channel=new MessageChannel();channel.port1.onmessage=event=>{const task=pendingTask;if(task?.id!==event.data)return;pendingTask=null;task.fn(now());};channel.port1.unref?.();channel.port2.unref?.();}
    const id=++taskSerial;pendingTask={id,fn};channel.port2.postMessage(id);return id;
  }
  function cancelScheduled(){if(animation)cancel(animation);if(continuation){if(cancelDeferred)cancelDeferred(continuation);else pendingTask=null;}animation=continuation=0;}
  function report(){if(!selected)return;const native=state(),{description}=selected;onState({kind:'replay',path,difficulty:description.difficulty,...native,startFrame,paused,rate,seeking:target!==null,target,description,...(!rateControl?{rateControl:false}:{}),...(canRelocate()?{fileRelocation:1}:{})});}
  function syncAudio(){return audioState({paused:closed||!selected||paused,hidden:hidden(),seeking:target!==null,ended:!!selected&&!!state().ended,rate})!==false;}
  function schedule(){if(animation||continuation||closed)return;if(target!==null&&!waitingForPaint&&!hidden())continuation=soon(draw);else animation=raf(draw);}
  async function interruptDraw(){
    ++drawRevision;cancelScheduled();
    if(stepPending)await stepPending.catch(()=>{});
  }
  async function draw(time){animation=continuation=0;if(closed||!selected)return;
    const revision=drawRevision;
    try {
      if(!syncAudio()||hidden()){last=null;schedule();return;}
      const delta=last===null?0:Math.min(.25,Math.max(0,(time-last)/1000));last=time;
      const unlimited=target!==null||rate===0;
      credit=Math.min(240,credit+delta*60*rate);
      const deferred=unlimited&&deferPresentation();
      const allowed=paused&&target===null?0:unlimited?4096:Math.floor(credit+1e-9),start=now();let count=0,shown=true,current=state();
      while(count<allowed&&!current.ended&&(count===0||now()-start<8)) {
        if(target!==null&&current.frame>=target&&!current.preparing)break;
        shown=!deferred&&(count===0||count+1===allowed||target!==null&&!current.preparing&&current.frame+1>=target);
        let advanced=step(shown);
        if(advanced&&typeof advanced.then==='function'){
          const waiting=now(),pending=stepPending=Promise.resolve(advanced);
          try{advanced=await pending;}finally{if(stepPending===pending)stepPending=null;}
          if(revision!==drawRevision)return;
          if(now()-waiting>1000/60){last=null;credit=0;}
        }
        if(advanced===false)throw Error('录像原生执行失败');
        count++;current=state();
      }
      // Adapters may defer only the window swap, while keeping every native
      // Calc/Draw and capture operation. Publish the latest complete frame.
      const reached=target!==null&&!current.preparing&&(current.frame>=target||current.ended);
      const painted=(count&&!shown||reached&&!count)?present({seeking:target!==null,reached}):undefined;
      if(!unlimited)credit=Math.max(0,credit-count);
      waitingForPaint=reached&&painted===false;
      if(reached&&!waitingForPaint){target=null;last=null;credit=0;report();}
      syncAudio();
      if(time-lastReport>=100){lastReport=time;report();}schedule();
    }catch(error){if(revision!==drawRevision)return;paused=true;target=null;syncAudio();report();onError(error);}
  }
  const reset=()=>{last=null;credit=0;target=null;waitingForPaint=false;};
  async function restart(next,stage,nextPath=path,seekStage){
    // Keep the title's startup loop alive until native menu initialization is
    // complete. The startup picture's first-frame notification is too early.
    await prepare();if(closed)throw Error('录像播放器已关闭');
    cancelScheduled();stopLoop();
    try{await next.open(stage,nextPath,seekStage);}catch(error){selected=null;reset();syncAudio();onState(null);throw error;}
    if(closed)throw Error('录像播放器已关闭');
    reset();startFrame=state().bootstrapTarget??0;target=startFrame||state().preparing?startFrame:null;
  }
  return {
    async command(message){
      if(closed)throw Error('录像播放器已关闭');
      const {action,value}=message;
      if(action==='inspect')return {description:(await resolveReplay(message)).description};
      if(action==='relocate'){
        // A file mutation may finish after the user selects another recording.
        if(!selected||path!==message.path)return {};
        if(!canRelocate()||!relocate)throw Error('Replay relocation is not supported');
        await relocate(path,message.target);path=message.target;report();return {};
      }
      if(action==='open'){
        const next=await resolveReplay(message),stage=message.stage??next.description.stages[0]?.id;
        if(!next.description.stages.some(item=>item.id===stage))throw Error('录像没有此关卡');
        await interruptDraw();
        await restart(next,stage,message.path);path=message.path;selected=next;paused=false;schedule();
      }else {
        if(!selected)throw Error('请先选择录像关卡');
        await interruptDraw();
        try{
          if(closed)throw Error('录像播放器已关闭');
          if(action==='pause')paused=true;
          else if(action==='play'){if(state().ended)await restart(selected,state().startStage);paused=false;}
          else if(action==='rate'&&rateControl){if(![0,.5,1,2,4,8].includes(value))throw Error('播放速度无效');rate=value;}
          else if(action==='perspective'&&perspective)await perspective(value);
          else if(action==='seek'){
            const current=state();if(!Number.isSafeInteger(value)||value<startFrame||value>current.total)throw Error('录像位置无效');
            const stage=selected.stageForSeek?.(value,current);
            if(stage!==undefined)await restart(selected,current.startStage,path,stage);
            else if((value<current.frame||current.ended)&&!rewind?.(value))await restart(selected,current.startStage);
            reset();target=value;if(pauseAfterSeek)paused=true;
          }else throw Error('不支持的录像操作');
          last=null;credit=0;
        }finally{if(selected)schedule();}
      }
      syncAudio();report();return {};
    },
    close(){closed=true;++drawRevision;cancelScheduled();channel?.port1.close();channel?.port2.close();selected=null;syncAudio();},
    get active(){return !!selected&&!closed;},
  };
}
