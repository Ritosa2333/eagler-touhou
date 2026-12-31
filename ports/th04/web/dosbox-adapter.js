import './vendor/dosbox-x/emulators.js';
import {extractGame,dosboxConfig,prepareFastBoot} from './dosbox-disk.js';
import {LocalAudioOutput} from './netplay/audio-output.js';
import {createDosboxSnapshots} from './dosbox-snapshots.js';
import {makeMemoryDiff} from './dosbox-memory-diff.js';
import {installFramePresenter} from './frame-presenter.js';
import {installProjectileArt} from './projectile-art.js';
import {createExternalReplayHost,inspectExternalMemory} from './replay/external-host.js';
import {loadExternalDosboxFactory} from './replay/external-loader.js';
import {createSoloReplayLifecycle} from './replay/external-lifecycle.js';
import {createPracticeEngine} from './practice-engine.js';
import {createPracticeClock,normalizePractice,decodeNativeOptions} from './practice-config.js';
const codes={ArrowUp:265,ArrowDown:264,ArrowLeft:263,ArrowRight:262,KeyZ:90,KeyX:88,ShiftLeft:340,ShiftRight:344,Escape:256,Enter:257,Space:32,Backspace:259,F1:290,F2:291,F3:292,F4:293,F5:294,KeyU:85};
export class DOSBoxPC98 {
  static async create(config){const emulator=new DOSBoxPC98(config);try{await emulator.initialize();return emulator;}catch(error){emulator.dispose();throw error;}}
  constructor(config){this.config=config;this.state='loading';this.disks=new Map();this.keys=new Set();this.outputs=new Map();this.frame=null;this.replaying=false;this.tick=0;this.audioChunks=[];this.externalHost=null;this.practiceStandby=!!config.practiceStandby;this.practiceParked=false;this.prepared=new Promise((resolve,reject)=>{this.resolvePrepared=resolve;this.rejectPrepared=reject;});this.prepared.catch(()=>{});}
  async initialize(){
    const net=!!this.config.lockstep;
    const tracked=net&&this.config.rollbackEnabled!==false&&WebAssembly.validate(new Uint8Array([0,97,115,109,1,0,0,0,5,5,2,0,1,0,1]));
    if(!net&&(typeof WebAssembly.Suspending!=='function'||typeof WebAssembly.promising!=='function'))throw Error('DOSBox-X 性能版需要支持 JSPI 的新版 Chrome / Edge。');
    const context=(this.config.audioContext?.state!=='closed'&&this.config.audioContext)||new AudioContext({sampleRate:44100,latencyHint:'interactive'});
    context.resume().catch(()=>{});this.audio=new LocalAudioOutput(context,1);
    const vendor=new URL('./vendor/dosbox-x/',import.meta.url),emulator=this;
    const epoch=this.config.lockstepEpoch??946684800000;
    const NativeDate=globalThis.Date;
    class VirtualDate extends NativeDate {constructor(...args){super(...(args.length?args:[epoch+(emulator.module?.virtualNow||0)]));}static now(){return epoch+(emulator.module?.virtualNow||0);}getTimezoneOffset(){return 0;}getFullYear(){return this.getUTCFullYear();}getMonth(){return this.getUTCMonth();}getDate(){return this.getUTCDate();}getDay(){return this.getUTCDay();}getHours(){return this.getUTCHours();}getMinutes(){return this.getUTCMinutes();}getSeconds(){return this.getUTCSeconds();}}
    const queue=[];let receiver;
    this.module={canvas:this.config.canvas,worker:!!this.config.workerRuntime,wasmBinary:this.config.wasmBinary,SDL2:{audioContext:context},virtualDate:VirtualDate,virtualNow:0,targetNow:0,deterministic:net,nativeScheduling:true,nativeCpu:true,nativeFramePresentation:false,
      mobileRuntime:{core:'dosbox-x',cpuCore:'simple',continuation:net?'Asyncify':'JSPI',writeJournal:tracked},
      locateFile:f=>new URL(f==='wdosbox-x-jspi.wasm'?(net?(tracked?'wdosbox-x-rollback-tracked.wasm':'wdosbox-x-rollback.wasm'):'wdosbox-x-fast.wasm'):f==='wdosbox-x.wasm'?(tracked?'wdosbox-x-rollback-tracked.wasm':'wdosbox-x-rollback.wasm'):f,vendor).href,
      postMessage:(name,props)=>{if(receiver)receiver(name,props);else queue.push([name,props]);},
      onAbort:error=>this.fail(Error(String(error)))};
    this.module.installFramePresenter=()=>{
      this.module.framePresenter?.dispose();
      this.module.framePresenter=installFramePresenter(this.module,{deferred:net,isReplaying:()=>this.replaying});
    };
    this.transport={sessionId:'th04-dosbox',module:this.module,net:null,
      sendMessageToServer:(name,props)=>this.module.messageHandler({data:{name,props}}),
      initMessageHandler:handler=>{receiver=handler;for(const [name,props]of queue)handler(name,props);queue.length=0;},exit:()=>{}};
    let factory;
    if((this.config.externalReplay||this.config.practice)&&!net){
      const replay=this.config.externalReplay||{mode:'record',boundaryMode:'sleep'};
      let playerUpdates=0;
      if(this.config.practice){
        this.practiceClock=createPracticeClock(this.config.practice.mode==='target'?8:this.config.practice.options.speed);
        this.practice=createPracticeEngine({mod:this.module,patch:this.config.practicePatch,config:this.config.practice,clock:this.practiceClock});
        this.module.practiceSignal=(port,packed)=>{
          if(!this.acceptNativePracticeForm(port))this.practice.signal(port,packed);
          if(port===0x7fe3)playerUpdates++;
        };
        this.module.practicePreparing=()=>this.practice.status.preparing;
      }
      const lifeConfig=replay.lifecycle||(this.config.practice?{game:'04',patch:this.config.practicePatch}:null);
      const lifecycle=lifeConfig?createSoloReplayLifecycle(lifeConfig,()=>this.module.HEAPU8):null;let lifeState;
      this.externalHost=createExternalReplayHost({...replay,
        // A completed player update is followed by the normal JSPI waits.
        playerFrame:this.config.workerRuntime&&this.config.practice&&!this.config.artPatch
          ?()=>this.config.practice.mode==='full'&&lifeState?.currentActive&&!lifeState.paused&&!lifeState.finish?playerUpdates:null
          :null,
        clock:this.practiceClock,shouldHold:()=>this.holdPreparedPractice(),
        shouldFastForward:()=>!!this.practice?.status.preparing,
        onBoundary:()=>{this.practice?.observeBoundary();if(replay.mode==='record'){lifeState=lifecycle?.();if(lifeState?.finish==='game-over')this.practice?.gameOver();else if(lifeState?.finish==='clear')this.practice?.clear();}this.module.observeReplayBoundary?.();},
        observe:()=>{const p=this.practice?.status;if(this.nativeTransition){if(!p?.ready)return {active:false,paused:true,finish:null};this.nativeTransition=false;}if(p?.outcome)return {active:true,stage:p.stage,paused:true,finish:null};return lifeState;},
        applyInput:command=>this.applyReplayInput(command),inspect:()=>inspectExternalMemory(this.module,{scope:replay.memoryScope,patch:this.config.practicePatch}),
        onChunk:value=>replay.onChunk?.(value),onEnd:value=>replay.onEnd?.(value),
        onError:error=>{if(replay.onError)replay.onError(error);else this.config.onError?.(error);},
        onRecordingError:error=>replay.onRecordingError?.(error),
      });
      try{factory=await loadExternalDosboxFactory({vendor,module:this.module,host:this.externalHost,wasmBinary:this.config.wasmBinary});if(!this.config.externalReplay)this.externalHost.disable();}
      catch(error){
        if(replay.mode!=='record'||this.config.practice)throw error;
        this.externalHost.dispose();this.externalHost=null;delete this.module.instantiateWasm;
        try{replay.onRecordingError?.(error);}catch{}
        factory=(await import('./vendor/dosbox-x/dosbox-jspi.mjs')).default;
      }
    }else factory=(await import(net?(tracked?'./vendor/dosbox-x/dosbox-rollback-tracked.mjs':'./vendor/dosbox-x/dosbox-rollback.mjs'):'./vendor/dosbox-x/dosbox-jspi.mjs')).default;
    await factory(this.module);
    // Use the core's planar lookup only for lockstep. Mark the host write so
    // rollback retains the same renderer configuration at every boundary.
    if(net){const api=this.module.nativeExports(),at=api.thPlanarState?.();if(!at)throw Error('TH04 联机图形核心接口不匹配');this.module.thDirtyMark?.(at,4);this.module.HEAPU32[at>>>2]=1;}
    this.module.projectileArt=await installProjectileArt(this.module,this.config.artPatch);
    this.module.callMain([this.transport.sessionId]);
    // The DOS batch returns only when Quit is selected at the title.
    // Signal the host at that boundary while the mounted save files remain available.
    if(this.config.exitOnGameQuit){
      const fs=this.module.FS,open=fs.open,owner=this;
      fs.open=function(path,...args){
        const result=open.call(this,path,...args);
        if(typeof path==='string'&&/(?:^|\/)EGLQUIT\.TXT$/i.test(path)&&!owner.gameQuitSignalled){
          owner.gameQuitSignalled=true;setTimeout(()=>{if(!owner.disposed&&!owner.resetting)owner.config.onExit?.();},0);
        }
        return result;
      };
    }

    if(net&&this.config.rollbackEnabled!==false)this.module.memoryDiff=await makeMemoryDiff(this.module);
    this.onSleep=({data})=>{if(!net&&data?.name==='ws-sync-sleep'&&data.props.sessionId===this.transport.sessionId)globalThis.postMessage({name:'wc-sync-sleep',props:data.props},'*');};
    if(!net&&typeof window!=='undefined'&&window.postMessage)window.addEventListener('message',this.onSleep);
    this.onKey=event=>this.key(event.code,event.type==='keydown');
    for(const type of ['keydown','keyup'])this.config.canvas.addEventListener?.(type,this.onKey);
    this.state='ready';
    const m=this.module;
    m.netKey=(type,event)=>this.key(event.code,type==='keydown');
    // Multiplayer's independent sound bridge never queues native PCM. Avoid
    // allocating an empty array and Map entry on every simulated/replayed tick.
    m.netBeginFrame=(frame,replay)=>{this.frame=frame;this.replaying=!!replay;if(!this.config.externalEffects)this.outputs.set(frame,[]);};
    m.netEndFrame=()=>{this.snapshots?.seal();this.frame=null;this.replaying=false;};
    m.netConfirm=(prefix,retainFrame=prefix)=>{this.snapshots?.confirm(prefix,retainFrame);for(const [frame,blocks]of this.outputs)if(frame<prefix){for(const samples of blocks)this.audio.push([samples]);this.outputs.delete(frame);}};
    m.netDiscardFrame=frame=>this.outputs.delete(frame);
    m.netCapture=(frame,restored=false)=>{if(!this.snapshots)this.snapshots=createDosboxSnapshots(this);this.snapshots.capture(frame,restored);};
    m.netRestore=frame=>{this.snapshots.restore(frame);for(const key of this.outputs.keys())if(key>=frame)this.outputs.delete(key);};
    m.netSnapshotInfo=()=>this.snapshots?.info()||{snapshotBytes:0,snapshots:0};
    m.netFlushAudio=()=>this.audio.flush();m.netInfo=()=>({tick:this.tick,...this.audio.info()});
    m.netPresent=()=>m.framePresenter?.flush({redraw:true})||false;
  }
  key(code,down){if(code==='F12')return;if(this.externalHost){if(this.externalHost.status.mode==='playback')return;this.externalHost.queue({type:'key',code,down});return;}this.applyKey(code,down);}
  applyKey(code,down){const number=codes[code];if(number===undefined)return;if(down)this.keys.add(code);else this.keys.delete(code);if(this.config.lockstep)this.ci?.addKey(number,down,this.module.virtualNow);else if(this.externalHost)this.ci?.addKey(number,down,this.externalHost.keyTime());else this.ci?.sendKeyEvent(number,down);}
  applyReplayInput(command){if(command.type==='key')this.applyKey(command.code,command.down);else if(command.type==='assist')this.config.applyReplayInput?.(command.input);else if(command.type==='practice-options'&&this.practice)this.practice.configure(command.options);else throw Error('单人 Replay 输入类型无效');}
  holdPreparedPractice(){
    if(!this.practiceStandby)return false;
    const p=this.practice?.status;if(p?.error)throw Error(p.error);
    const cs=this.practice?.debug.csBase,offset=this.config.practicePatch.mailbox_cs_offset;
    if(!p?.ready||!p.waiting||!(cs>=0)||this.module.HEAPU8[cs+offset+22]!==2)return false;
    if(!this.practiceParked){this.practiceParked=true;this.practiceClock.setPaused(true);this.audio.flush();this.resolvePrepared(p);this.config.onPracticeParked?.(p);}
    return true;
  }
  activatePractice(options){
    if(!this.practiceParked||this.disposed)throw Error('预备练习起点尚未就绪');
    // Record current options on this attempt's original boundary and tape.
    this.practiceOptions(options);this.practiceStandby=false;this.practiceParked=false;this.practiceClock.setPaused(false);this.run();
  }
  practiceOptions(options){if(!this.practice||this.externalHost?.status.mode==='playback')return;if(this.config.externalReplay&&this.externalHost.status.recording)this.externalHost.queue({type:'practice-options',options});else this.practice.configure(options);}
  acceptNativePracticeForm(port){
    if(port!==0x7fe1||!this.practice)return false;const e=this.config.practicePatch.practice.entries,base=this.practice.debug.csBase,h=this.module.HEAPU8;
    if(base<0||!Number.isInteger(e.resultSelecting)||h[base+e.formOpen]||h[base+e.formRequest]!==1)return false;
    const [stage,character,difficulty,entry,phase,lives,bombs,power,branch,rank]=h.subarray(base+e.formValues,base+e.formValues+10);
    const options=decodeNativeOptions(Array.from(h.subarray(base+e.formOptions,base+e.formOptions+11)),this.practice.status.options),hp=new DataView(h.buffer).getUint16(base+e.formHp,true);
    const config=normalizePractice({...this.config.practice,mode:'target',setup:{...this.config.practice.setup,stage,character,difficulty,entry:['stage','mid','boss'][entry],phase,lives,bombs,power,branch:branch?'gengetsu':'auto',rank:rank+4,hp},options});
    this.config.practice=config;this.practice=createPracticeEngine({mod:this.module,patch:this.config.practicePatch,config,clock:this.practiceClock,restarting:true,nativeSetup:true});this.nativeTransition=true;return true;
  }
  restartPractice(){if(!this.practice)return;const config={...this.config.practice,options:this.practice.status.options};this.config.practice=config;this.practice=createPracticeEngine({mod:this.module,patch:this.config.practicePatch,config,clock:this.practiceClock,restarting:true});}
  assist(input){if(this.externalHost){if(this.externalHost.status.mode==='playback')return;this.externalHost.queue({type:'assist',input});}else this.config.applyReplayInput?.(input);}
  finishReplay(){this.externalHost?.finish();}
  rearmBrowserRecording(keepPaused=false){if(!this.externalHost)throw Error('录像不可用');this.externalHost.rearm(keepPaused);}
  fastForwardReplay(value){this.externalHost?.fastForward(value);}
  stopBrowserRecording(){this.externalHost?.disable();}
  pauseReplay(value){if(value)this.pause();else this.run();}
  addDiskImage(name,bytes){this.disks.set(name,new Uint8Array(bytes));}
  async setHdd(drive,name){
    if(drive!==0||!this.disks.has(name))throw Error('无效游戏磁盘');this.diskName=name;
    this.extracted=extractGame(this.disks.get(name));
    const network=!!this.config.lockstep,launcher=prepareFastBoot(this.extracted,{network,practice:!!this.config.practice,returnAfterPractice:this.config.practice?.mode==='target'||!!this.config.practice?.directStart});
    const init=[...this.extracted.files,launcher,{dosboxConf:dosboxConfig({network,fastBoot:true,exitOnGameQuit:!!this.config.exitOnGameQuit}),jsdosConf:{version:'8'}}];
    this.ci=await globalThis.emulators.backend(init,this.transport,{});
    this.ci.events().onSoundPush(samples=>{this.module.audioPackets=(this.module.audioPackets||0)+1;const p=this.practice?.status;if(this.practiceStandby||this.externalHost?.status.fastForward||this.module.warmingBoot||this.config.externalEffects||p&&(p.preparing||p.waiting||p.outcome))return;if(this.config.workerRuntime){this.audioChunks.push(samples.slice());return;}if(this.frame!==null)this.outputs.get(this.frame)?.push(samples.slice());else this.audio.push([samples]);});
    this.logs=[];this.ci.events().onMessage((type,...messages)=>{this.logs.push([type,...messages]);this.logs=this.logs.slice(-40);if(type==='error'&&messages.some(s=>String(s).includes('[panic]')))this.fail(Error(messages.join(' ')));});
    this.ci.events().onExit(()=>{if(this.disposed||this.resetting)return;if(this.state!=='failed')this.state='exited';this.config.onExit?.();});
    for(const code of this.keys)this.ci.sendKeyEvent(codes[code],true);
    if(this.state!=='running'&&!this.config.lockstep)this.ci.pause();
    this.module.SDL2={audioContext:this.audio.context};
    if(!this.module.framePresenter)throw Error('DOSBox-X 直接呈现器未初始化，请刷新页面并检查运行资源版本');
  }
  getDiskImage(name){if(name===this.diskName&&this.extracted)return this.extracted.export(this.module.FS);const disk=this.disks.get(name);if(!disk)throw Error('未知磁盘');return disk.slice();}
  fail(error){if(this.state==='failed')return;this.failedError=error;this.state='failed';this.config.onError?.(error);}
  run(){if(this.state==='failed'||this.state==='exited')throw this.failedError||Error('DOSBox-X 已退出');this.state='running';this.externalHost?.pause(false);if(!this.config.lockstep)this.ci?.resume();this.audio.context.resume().catch(()=>{});}
  pause(){if(this.state!=='failed'&&this.state!=='exited')this.state='paused';this.externalHost?.pause(true);if(!this.config.lockstep)this.ci?.pause();this.module?.framePresenter?.resetTiming();this.audio.flush();}
  async reset(){
    const running=this.state==='running',diskName=this.diskName,disks=this.disks;
    this.resetting=true;this.pause();this.externalHost?.dispose();
    if(this.ci){const exiting=this.ci.exit();if(this.config.lockstep){for(let i=0;!this.ci.exited&&i<1000;i++){this.module.virtualNow=Math.max(this.module.virtualNow,this.module.wakeAt);this.module.advanceNative();}}await exiting;}
    this.dispose();this.state='loading';this.failedError=null;this.keys=new Set();this.outputs=new Map();this.frame=null;this.replaying=false;this.tick=0;this.audioChunks=[];this.snapshots=null;
    this.disposed=false;this.externalHost=null;await this.initialize();this.disks=disks;
    if(diskName)await this.setHdd(0,diskName);
    this.resetting=false;if(running)this.run();
  }
  step(){
    if(!this.config.lockstep||this.state!=='running')throw Error('DOSBox-X 没有进入同步运行状态');
    const m=this.module;this.tick++;m.targetNow=Math.max(m.virtualNow,Math.floor(this.tick*1000/60));
    let safety=0;
    while(m.wakeAt<=m.targetNow){if(++safety>1000)throw Error('DOSBox-X 同步步骤未让出执行');if(m.wakeAt>m.virtualNow)m.virtualNow=m.wakeAt;m.advanceNative();if(this.state==='failed'||this.state==='exited')throw this.failedError||Error('DOSBox-X 模拟器已经退出');}
    m.virtualNow=m.targetNow;
    if(!m.pendingWake)throw Error('DOSBox-X 未在同步边界挂起');
  }
  readAudio(){if(!this.audioChunks.length)return null;const length=this.audioChunks.reduce((n,s)=>n+s.length,0),samples=new Float32Array(length);let at=0;for(const block of this.audioChunks.splice(0)){samples.set(block,at);at+=block.length;}return [samples];}
  dispose(){if(this.disposed)return;this.disposed=true;this.rejectPrepared?.(Error('练习实例已关闭'));this.externalHost?.disable();if(this.audio)this.pause();this.externalHost?.dispose();this.ci?.exit();this.module?.framePresenter?.dispose();this.audio?.disconnect();this.audio?.context.close().catch(()=>{});for(const type of ['keydown','keyup'])this.config.canvas.removeEventListener?.(type,this.onKey);if(typeof window!=='undefined')window.removeEventListener('message',this.onSleep);}
}
// Source imports keep their legacy class name, while every new instance uses DOSBox-X.
export {DOSBoxPC98 as NP21};
