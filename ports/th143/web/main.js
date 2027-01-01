import {ScenePreviewStore} from './scene-preview-store.mjs?v=20261207tracking41';
import {attachThprac} from './thprac.mjs?v=20261207tracking41';
import {OriginalResources} from './resources.mjs?v=20261207tracking41';
import {OriginalAudio} from './ogg-audio.mjs';
import {HostFiles,LauncherReplays,savePath} from './host-files.mjs';
import {readMotion,createTouchInput} from './host-motion.mjs';
import {OriginalSoundEffects} from './sound-effects.mjs';
import {createRenderer} from './renderer.mjs?v=20261207tracking41';
import {bankList} from './original-code.mjs';
import {readScene,installScene,sceneIdentity} from './scene-loader.mjs';
import {SceneRecords} from './scene-records.mjs';
import {ProgressStore} from './progress-store.mjs';
import {ScoreStore} from './score-store.mjs';
import {decodeReplay} from './replay-codec.mjs';
import {ReplayTiming,replaySpeed} from './replay-timing.mjs?v=20261207tracking41';
import {ordinaryFrame} from './shared/ordinary-frame.mjs';
import {MenuDirectionRepeat} from './menu-input.mjs?v=20261207tracking41';
import {createStageBackground} from './stage-background.js?v=20261207tracking41';
import createBoot from './runtime.mjs?v=20261207tracking41';
const canvas=document.querySelector('#game'),renderer=createRenderer(canvas);
const resources=new OriginalResources();
const files=new HostFiles();
const replays=new LauncherReplays(resources,files),replayTiming=new ReplayTiming();
const status={textContent:''},message={textContent:''},detail={textContent:''};
let hostOptions={},hostEmit=()=>{},hostFirstFrame=false,hostLaunched=false,viewerRecord=null,viewerPath='',touchPulseHeld=0,touchPending=0,practiceFont=null;
const textures=new Map(),loading=new Map(),loadedBanks=new Map();
let recordStorage;try{recordStorage=localStorage;}catch{const memory=new Map();recordStorage={getItem:key=>memory.get(key)??null,setItem:(key,value)=>memory.set(key,value)};}
let scoreStore,records,progress,replacingSave=false,saveReady=false,scoreBusy=false;
let runtime=null,practice=null,menus=null,pending=0,running=false,accumulator=0,last=null,loaded=0,total=0,lastMessageAt=0,lastRequest=0,held=0,gamepadHeld=0,touchHeld=0,stageLoading=false,loadedScene='',stageBackground=null;
let replayReady=false,replaySaveSerial=0,replaySaving=false;
  const previews=new ScenePreviewStore(files,resources);let previewRequest='',previewGeneration=0,previewSerial=0,previewCaptureSerial=0,previewRunSerial=0;
function updateScenePreviewCapture(){const p=runtime._stage_preview_state()/4,run=runtime.HEAP32[p+4],capture=runtime.HEAP32[p+3];if(run!==previewRunSerial){previewRunSerial=run;renderer.resetScenePreview();}if(capture===previewCaptureSerial)return false;previewCaptureSerial=capture;renderer.requestScenePreview();return true;}
function saveScenePreview(){const p=runtime._stage_preview_state()/4,serial=runtime.HEAP32[p];if(serial===previewSerial)return;previewSerial=serial;const day=runtime.HEAP32[p+1],scene=runtime.HEAP32[p+2],image=renderer.snapshotScenePreview();if(!image)return;previews.save(day,scene,image).catch(e=>showMessage('关卡预览保存失败：'+e.message));previewRequest='';}
async function refreshPreview(path){
 const name=savePath(path);
 if(!/^sc\d\d_\d\d\.dat$/.test(name))return;
 ++previewGeneration;previewRequest='';
 await previews.invalidate(name);
}
function selectScenePreview(s){const key=s[0]===9&&s[2]>0?s[10]+'-'+(s[2]-1)+':'+runtime._boot_preview_revision():'';if(key===previewRequest)return;previewRequest=key;const generation=++previewGeneration;if(!key)return;const day=s[10],scene=s[2]-1,saved=records.records[String(day+1).padStart(2,'0')+'-'+String(scene+1).padStart(2,'0')];
 const apply=image=>{if(generation!==previewGeneration)return;if(image){renderer.drop(1002);textures.set(1002,image);}runtime._boot_preview_available(day,scene,image?1:0);};
 if(!saved||saved[1]<1){apply(null);return;}const cached=previews.peek(day,scene);if(cached!==undefined){apply(cached);return;}
 previews.get(day,scene).then(apply).catch(e=>{apply(null);showMessage('关卡预览读取失败：'+e.message);});}
const pointerInputs=[];
const stateNames=['原版开场资源载入','标题入场','主菜单','Option','Replay','Music Room','Manual','Nickname','Key Config','Game Start','Quit','关卡'];
const bits={ArrowUp:1,ArrowDown:2,KeyZ:4,Enter:4,Escape:8,KeyX:8,ArrowLeft:16,ArrowRight:32};
function showMessage(value){message.textContent=value;lastMessageAt=performance.now();}
const audio=new OriginalAudio(e=>showMessage('音乐载入失败：'+e.message));
let soundEffects=null;
const unlockAudio=()=>audio.unlock();
function consumeSoundEvents(){try{if(soundEffects)soundEffects.consumeRuntime(runtime);else runtime._boot_sound_consume?.();}catch(e){showMessage('音效播放失败：'+e.message);}}
const heldBits={...bits,ShiftLeft:64,ShiftRight:64,KeyX:128,Escape:1024,ControlLeft:2048,ControlRight:2048,Space:4096};
const heldKeys=new Set();
const menuInput=new MenuDirectionRepeat();
function updateHeld(){held=0;for(const code of heldKeys)held|=heldBits[code]||0;}
function touchPulse(bit,hold=0){touchPending|=bit;touchPulseHeld|=hold;}
function clearTouchHold(hold){touchHeld&=~hold;}
function cancelTouch(id){touchInput.cancel(id);if(id===undefined)touchHeld=touchPulseHeld=touchPending=0;}
function clearInput(clearPractice=true){cancelTouch();heldKeys.clear();held=gamepadHeld=pending=0;pointerInputs.length=0;menuInput.reset();if(clearPractice)runtime?._thprac_blur();}
function key(code,down){
 if(hostOptions.thpracEnabled&&practice?.key(code,down))return;
 if(!down){heldKeys.delete(code);updateHeld();return;}
 if(heldKeys.has(code))return;heldKeys.add(code);updateHeld();pointerInputs.length=0;
 if(code==='Escape'&&runtime&&readState()[0]===11)pending|=256;
 else if(code==='KeyR')pending|=512;
 else if(code==='ControlLeft'||code==='ControlRight')pending|=2048;
 else pending|=bits[code]||0;
 unlockAudio();
}
function readState(){const p=runtime._boot_state()/4;return Array.from(runtime.HEAP32.subarray(p,p+23));}
function captureSerial(){return runtime._stage_camera_state?runtime.HEAP32[runtime._stage_camera_state()/4+4]:0;}
function trimTextures(){let count=0;for(const k of textures.keys())if(k>=70000)count++;for(const [k,image] of textures){if(count<=256)break;if(k>=70000&&(k<70001||k>70005)){renderer.drop(k);textures.delete(k);image.close?.();count--;}}}
function ensureTexture(key){
 if(textures.has(key))return Promise.resolve(textures.get(key));if(loading.has(key))return loading.get(key);
 if(!resources.descriptors.has(key))return Promise.resolve(null);
 const p=resources.texture(key).then(image=>{if(image){textures.set(key,image);trimTextures();}return image;}).catch(e=>{showMessage('素材载入失败：'+e.message);return null;});
 loading.set(key,p);p.finally(()=>loading.delete(key));return p;
}
async function loadBank(bank){
 if(loadedBanks.get(bank.slot)===bank.name)return;
 const {bytes,textures:images}=await resources.request('bank',bank.name),ptr=runtime._malloc(bytes.length);
 try{runtime.HEAPU8.set(bytes,ptr);if(!runtime._boot_load(bank.slot,ptr,bytes.length))throw Error(bank.name+': ANM v8 校验失败');}finally{runtime._free(ptr);}
 for(const [key,image]of textures)if(key>=bank.slot*1000&&key<(bank.slot+1)*1000){renderer.drop(key);textures.delete(key);image.close?.();}
 for(const image of images)textures.set(bank.slot*1000+image.entry,image);loaded++;
 loadedBanks.set(bank.slot,bank.name);
}
let previousPad=0;
function pollGamepad(){
 const sample=globalThis.__eaglerGamepadInputBridge?.sample(0),pad=sample>=0?sample:0,edge=pad&~previousPad;previousPad=pad;
 gamepadHeld=(pad&1?4:0)|(pad&2?128:0)|(pad&4?64:0)|(pad&8?1024:0)|(pad&16?1:0)|(pad&32?2:0)|(pad&64?16:0)|(pad&128?32:0)|(pad&256?2048:0)|(pad&512?4:0);
 if(edge&3)pending|=edge&1?4:8;if(edge&8)pending|=runtime&&readState()[0]===11?256:8;if(edge&512)pending|=4;if(edge&2048)pending|=512;
}
let recordedMotion=new Map(),playbackMotion=new Map(),motionFrame=0,previousMotionFrame=-1;
const touchInput=createTouchInput({options:()=>hostOptions,stageActive:()=>!!runtime&&readState()[0]===11&&readStageUI()[0]===0,
 pulse:type=>touchPulse(({up:1,down:2,left:16,right:32,bomb:8,confirm:4})[type]||0,type==='bomb'?128:0),focus:enabled=>{touchHeld=enabled?touchHeld|64:touchHeld&~64;},motion:(x,y,mode)=>runtime?._stage_host_motion(x,y,mode)});
function beforeStep(){
 if(!runtime._stage_host_motion)return;runtime._stage_host_motion(0,0,-1);motionFrame=runtime._stage_replay_frame();
 if(motionFrame<previousMotionFrame||motionFrame===0&&previousMotionFrame!==0)recordedMotion.clear();previousMotionFrame=motionFrame;
 if(runtime._stage_replay_mode()===2){const point=playbackMotion.get(motionFrame);if(point)runtime._stage_host_motion(...point,2);}
 else touchInput.step();
}
function afterStep(){if(runtime._stage_replay_mode()===1&&runtime._stage_host_applied){const p=runtime._stage_host_applied()/4;if(runtime.HEAPF32[p])recordedMotion.set(motionFrame,Array.from(runtime.HEAPF32.subarray(p+1,p+3)));}}

let drawCalls=0,diagnosticAt=0,frameTimes=[],renderTimes=[],lastRender=0;
function saveRecord(){if(runtime&&!replacingSave)records.save(runtime);}
addEventListener('pagehide',()=>{if(runtime&&!replacingSave&&records&&progress){const now=performance.now();records.save(runtime,now,true);progress.save(runtime,now,true);}});
document.addEventListener('visibilitychange',()=>{if(document.hidden)clearInput(false);last=null;accumulator=0;replayTiming.suspend(performance.now());});
function updateReplayFiles(){}
async function openReplays(){await replays.open();replays.publish(runtime);replayReady=true;runtime._boot_replay_ready(1);}
function replaySaveState(){const p=runtime._boot_replay_save_state()/4;return Array.from(runtime.HEAP32.subarray(p,p+5));}
async function saveReplay(){if(!replayReady||replaySaving)return;const [serial,slot,waiting]=replaySaveState();if(!waiting||serial===replaySaveSerial)return;replaySaveSerial=serial;replaySaving=true;try{runtime._stage_replay_finalize(runtime._boot_replay_name(),runtime._boot_replay_timestamp(),replayTiming.slowRate());const size=runtime._stage_replay_body_size(),ptr=runtime._stage_replay_body_ptr();if(!size)throw Error('没有可保存的录像输入');const body=runtime.HEAPU8.slice(ptr,ptr+size);await replays.save(slot,body,recordedMotion);replays.publish(runtime,slot);runtime._boot_replay_saved(1);updateReplayFiles(slot);showMessage(`录像已保存到 No.${String(slot+1).padStart(2,'0')}，可导出为原版 .rpy。`);}catch(error){runtime._boot_replay_saved(0);showMessage(`录像保存失败：${error.message}`);}finally{replaySaving=false;}}
function saveSnapshot(){const now=performance.now();records.save(runtime,now,true);progress.save(runtime,now,true);const p=runtime._boot_progress_state()/4;return {records:structuredClone(records.records),progress:Array.from(runtime.HEAP32.subarray(p,p+runtime._boot_progress_size()))};}
function updateScoreControls(){}
function draw(){
 const requested=readState();selectScenePreview(requested);if(requested[17]!==lastRequest){lastRequest=requested[17];startStage(requested);}
 // The selector remains live on initial entry. Success -> Next Scene has
 // already destroyed the old Stage; its load gap draws only surviving ANMs.
 const inStage=readState()[0]===11&&readStage()[0]!==0;if(inStage)stageBackground.draw(runtime,textures);
 runtime._boot_fps(replayTiming.fps,inStage&&!stageLoading&&!document.hidden?1:0);
 updateScenePreviewCapture();const count=runtime._boot_commands(),ptr=runtime._boot_draw_buffer()/4;
 drawCalls=renderer.draw(runtime.HEAPF32,ptr,count,textures,ensureTexture,inStage?stageBackground.canvas:null);saveScenePreview();
 const s=readState();
 const gs=s[0]===11?readStage():null,us=gs?readStageUI():null;
 status.textContent=stageLoading?'正在读取原版场景资源…':us?.[0]?`${us[0]===1?'暂停':us[0]===2?'挑战失败':us[0]===3?'挑战完成':us[0]===5?'操作说明':'装备选择'} · ↑↓ 选择 · Z 确认 · X / Esc 返回`:gs?`第 ${s[10]+1} 天 · 场景 ${s[15]+1} · ${gs[2]===1?'方向键移动 · Z 射击 · Shift 低速 · R 重试 · Esc 暂停':gs[2]===2?'被弹 · R 重试 · Esc 暂停':gs[2]===3?'击破 · R 重试 · Esc 暂停':'时间到 · R 重试 · Esc 暂停'}`:s[0]===9?(s[12]===2?'道具环形选择 · 方向键更换 · Z / X 返回槽位':s[12]===1?'道具配置 · ↑↓ 切换主副槽 · Z 更换 · ← / X 返回场景':'Game Start · ↑↓ 场景 · 日期行 ←→ 换天 · 场景行 → 配置道具 · Z 开始'):s[0]===0?`载入资源 ${loaded}/${total}`:`${stateNames[s[0]]} · 方向键选择 · Z 确认 · X / Esc 返回`;
 detail.textContent=gs?`C++ / WASM · ${sceneIdentity(s[10],s[15]).ecl} · 敌弹 ${gs[3]} · 自弹 ${gs[4]} · Boss HP ${gs[5]} · 剩余 ${(gs[6]/60).toFixed(2)} 秒 · ECL 执行错误 ${gs[9]}（${gs[10]}） · ANM 未识别 ${s[5]}（${s[6]}）`:`C++ / WASM · ANM v8 · ${count} 绘制指令 · 帧 ${s[3]} · 未完成指令 ${s[5]}（最后 ${s[6]}）`;
 if(message.textContent&&performance.now()-lastMessageAt>9000)message.textContent='';
 audio.update(s);
 if(!hostFirstFrame){hostFirstFrame=true;hostEmit('first-frame');}
 if(s[0]===10&&hostLaunched){hostLaunched=false;running=false;audio.stop();void flushSave().then(()=>hostEmit('exit',{code:0,status:'success'}));}
 updateScoreControls();
 canvas.dataset.screen=String(s[0]);canvas.dataset.selected=String(s[2]);canvas.dataset.frame=String(s[3]);canvas.dataset.itemMode=String(s[12]);canvas.dataset.fps=String(replayTiming.fps);
}
function frame(now){
 if(!running)return;
 const delta=Math.max(0,now-(last??now));last=now;pollGamepad();
 runtime._boot_progress_clock(now/1000,!document.hidden&&!stageLoading&&readState()[0]===11&&readStageUI()[0]===0?1:0);runtime._stage_replay_clock(Date.now()/1000);runtime._stage_replay_fps(replayTiming.fps);
 const photoBefore=captureSerial();let first=true,steps=0;const speed=()=>practice?practice.rate(runtime._stage_replay_mode(),readState()[0],readStageUI()[0],held|gamepadHeld|touchHeld,stageLoading):replaySpeed(runtime._stage_replay_mode(),readState()[0],readStageUI()[0],held|gamepadHeld|touchHeld,stageLoading);
 while(steps<48){
  const rate=speed(),tickTime=1000/60/rate;
  const ordinary=rate===1&&runtime._stage_replay_mode()!==2;
  // Borrow up to 1 ms for rounded timestamps only within ordinary play.
  if(first)accumulator=(ordinary?accumulator:Math.max(0,accumulator))+delta;
  if(ordinary){
   const due=ordinaryFrame(accumulator,tickTime,1);
   accumulator=due.remainder;
   if(!first||!due.steps)break;
  }else{
   // Playback and explicit practice rates keep their bounded step budget.
   accumulator=Math.min(accumulator,100);
   if(accumulator+1e-7<tickTime)break;
   accumulator=Math.max(0,accumulator-tickTime);
  }
  if(first)pending|=touchPending;
  const liveHeld=stageLoading?0:held|gamepadHeld|touchHeld|touchPulseHeld,pressed=stageLoading?0:first&&pending?pending:(pointerInputs.shift()||0);beforeStep();runtime._stage_input(liveHeld);runtime._boot_step(menuInput.step(liveHeld,pressed));afterStep();touchPulseHeld=0;const previewCapture=updateScenePreviewCapture();consumeSoundEvents();if(first)touchPending=pending=0;first=false;++steps;
  // Draw a requested native capture on its exact tick before advancing again.
  if(ordinary||captureSerial()!==photoBefore||previewCapture)break;
 }
 canvas.dataset.replaySpeed=String(speed());
 if(runtime._stage_replay_mode()===1)replayTiming.observeFrame(runtime._stage_replay_frame());saveReplay();
  const begin=performance.now();if(steps||!hostOptions.limitPresentationTo60)draw();const elapsed=performance.now()-begin;
 // RAF callbacks with no accepted update only repaint the cached scene. The
 // native Present counter runs once per rendered logical frame, after draw.
 if(!first)replayTiming.present(now,!stageLoading&&!document.hidden&&runtime._stage_replay_mode()===1&&readState()[0]===11&&readStage()[1]>=20&&readStageUI()[0]===0);
 renderTimes.push(elapsed);if(lastRender)frameTimes.push(now-lastRender);lastRender=now;
 if(now-diagnosticAt>1000){const sorted=renderTimes.sort((a,b)=>a-b),frames=frameTimes.sort((a,b)=>a-b);canvas.dataset.drawP95=String(sorted[Math.floor(sorted.length*.95)]?.toFixed(2));canvas.dataset.frameP95=String(frames[Math.floor(frames.length*.95)]?.toFixed(2));canvas.dataset.drawCalls=String(drawCalls);canvas.dataset.audioTrack=String(audio.current);canvas.dataset.audioState=audio.context?.state||'locked';hostEmit('frame-health',{fps:frames.length*1000/Math.max(1,now-diagnosticAt),frameMs:frames.reduce((a,b)=>a+b,0)/Math.max(1,frames.length),p95Ms:frames[Math.floor(frames.length*.95)]||0,maxGapMs:frames.at(-1)||0,presentFps:frames.length*1000/Math.max(1,now-diagnosticAt)});hostEmit('audio-health',{backend:'web-audio',outputLatencyMs:(audio.context?.outputLatency||0)*1000,robust:true,...audio.health?.()});renderTimes=[];frameTimes=[];diagnosticAt=now;}
 saveRecord();progress.save(runtime,now);requestAnimationFrame(frame);
}
function practiceFrame(now){if(!practice)return;practice.frame(now);requestAnimationFrame(practiceFrame);}
function readStageUI(){const p=runtime._stage_ui_state()/4;return Array.from(runtime.HEAP32.subarray(p,p+11));}
function readStage(){const p=runtime._stage_state()/4;return Array.from(runtime.HEAP32.subarray(p,p+12));}
async function startStage(s,overrideReplay=null){
 if(stageLoading)return;stageLoading=true;records.suspend(runtime);const playback=!!overrideReplay||s[16]===2;let identity;showMessage('正在读取原版场景资源…');
 try{
  const replay=overrideReplay||(playback?await replays.decode(replaySaveState()[4]):null);identity=sceneIdentity(replay?.day??s[10],replay?.scene??s[15]);
  const storyMode=playback?0:runtime._boot_story_mode(identity.day,identity.scene),sceneKey=identity.key+':'+Number(!!storyMode);runtime._stage_story_mode(storyMode);
  if(loadedScene!==sceneKey){
   loadedScene='';
   const scene=await readScene(name=>resources.request('read',name),identity.day,identity.scene,{story:!!storyMode});
   for(const bank of [...bankList.filter(b=>[8,9,10,13,16].includes(b.slot)),...scene.banks])await loadBank(bank);
   installScene(runtime,scene);
   const spellKey=92000+(identity.day*10+identity.scene)*4;
   const sceneImages=await Promise.all([...resources.descriptors.keys()].filter(k=>(k>=90000&&k<92000)||(k>=spellKey&&k<spellKey+4)||scene.storyKeys.includes(k)).map(ensureTexture));
   if(sceneImages.some(image=>!image))throw Error('关卡文字或图像未能完整载入，请重试');
   stageBackground??=createStageBackground();loadedScene=sceneKey;
  }
  if(replacingSave)return;
  runtime._stage_camera_ready(loadedBanks.get(16)==='bestshot.anm'?1:0);
  recordedMotion.clear();previousMotionFrame=-1;playbackMotion=replay?readMotion(replay):new Map();
  if(replay){const ptr=runtime._malloc(replay.body.length);try{runtime.HEAPU8.set(replay.body,ptr);if(!runtime._stage_replay_load(ptr,replay.body.length))throw Error('原版录像输入校验失败');}finally{runtime._free(ptr);}}
  else{runtime._stage_replay_clear();records.select(runtime,identity.day,identity.scene);}
  if(!runtime._stage_start(identity.day,identity.scene))throw Error('关卡资源尚未就绪');heldKeys.clear();updateHeld();touchPending=pending=0;pointerInputs.length=0;touchHeld=gamepadHeld=0;menuInput.reset();accumulator=0;replayTiming.reset();saveRecord();showMessage(playback?`正在播放原版录像：第 ${identity.day+1} 天 / 场景 ${identity.scene+1}。按住 Ctrl 加速，Esc 暂停。`:`第 ${identity.day+1} 天 / 场景 ${identity.scene+1}：方向键移动，Z 射击，Shift 低速，X 道具，R 重试，Esc 暂停。`);
 }catch(e){if(replacingSave)return;runtime._stage_replay_clear();runtime._stage_return_to_select();showMessage(`关卡加载失败：${e.message}`);console.error(e);}finally{stageLoading=false;}
}
async function boot(dataUrl){
 await files.open();scoreStore=new ScoreStore(recordStorage);if(files.rows.has('scoreth143.dat'))scoreStore.import(files.read('scoreth143.dat'));records=new SceneRecords(scoreStore,(...args)=>scoreStore.trackRecord(...args));progress=new ProgressStore(scoreStore);
 status.textContent='正在初始化运行时';message.textContent='';const wasmResponse=await fetch('./runtime.wasm?v=20261207tracking41',{cache:'no-cache'});if(!wasmResponse.ok)throw Error('运行时载入失败：HTTP '+wasmResponse.status);const wasmBinary=new Uint8Array(await wasmResponse.arrayBuffer());runtime=await createBoot({wasmBinary,locateFile:name=>`./${name}?v=20261207tracking41`});
 runtime._stage_seed(Date.now()&65535);records.publish(runtime);progress.restore(runtime);const replayOpening=openReplays();
 const metadata=await resources.open(dataUrl);menus=metadata;audio.music=menus.music;canvas.dataset.archive='th143.dat';canvas.dataset.archiveEntries=String(metadata.entries);for(const d of metadata.declarations)runtime._boot_declaration(d.day,d.width,d.lineCount);
 total=bankList.filter(b=>b.slot<7||b.slot===17||b.slot===18||b.slot===19||b.slot===29).length;loaded=0;
 for(const bank of bankList.filter(b=>b.slot===0||b.slot===3))await loadBank(bank);
 runtime._boot_start();runtime._stage_host_options?.(hostOptions.alwaysHitbox?1:0);if(files.rows.has("th143.cfg")){const cfg=JSON.parse(new TextDecoder().decode(files.read("th143.cfg")));runtime._boot_host_config?.(cfg.music??100,cfg.effects??80);}running=true;last=null;requestAnimationFrame(frame);
 for(const bank of bankList.filter(b=>(b.slot<7||b.slot===17||b.slot===18||b.slot===19||b.slot===29)&&b.slot!==0&&b.slot!==3))await loadBank(bank);
 await Promise.all([70001,70002,70003,70004,70005,84990,...[...resources.descriptors.keys()].filter(k=>k>=73000&&k<74000),...Array.from({length:20},(_,i)=>93000+i),...Array.from({length:70},(_,i)=>94000+i),...menus.music.flatMap(t=>[t.titleKey,t.lockedKey]),...menus.music[0].commentKeys].map(ensureTexture));
 const waves=await resources.request('sounds');soundEffects=new OriginalSoundEffects(audio.prepare(),new Map(waves));canvas.dataset.soundFiles=String(waves.length);
 await replayOpening;await previews.preload(records.records);runtime._boot_resources_ready();saveReady=true;
  if(hostOptions.thpracEnabled)try{runtime._thprac_locale?.(hostOptions.thpracLocale==='ja-JP'?2:hostOptions.thpracLocale==='en-US'?1:0);practice=attachThprac(runtime,canvas,{hosted:true,fontData:practiceFont,clearInput:()=>clearInput(false),onError:e=>showMessage('thprac：'+e.message)});requestAnimationFrame(practiceFrame);}catch(e){showMessage('thprac 载入失败：'+e.message);console.error(e);}
 hostLaunched=true;hostEmit('runtime-info',{renderer:'WebGL2',architecture:'C++ / WASM',version:'th143-local-20261206'});
}

let booting=null,saveQueue=Promise.resolve(),lastExport='';
async function flushSave(){
 await previews.sync();
 if(!runtime||!scoreStore||!saveReady||hostOptions.replayViewer)return;
 const snapshot=saveSnapshot(),value=scoreStore.value;
 const payload={native:value.native,...snapshot,details:structuredClone(value.details)},identity=JSON.stringify(payload);
 const s=readState(),configText=JSON.stringify({version:1,music:s[8],effects:s[9]});
 // Serialize snapshot encoding and commits together, so a slow older worker
 // result cannot overwrite a newer save. Compression stays off the game clock.
 const task=saveQueue.then(async()=>{
  if(!files.rows.has('th143.cfg')||new TextDecoder().decode(files.read('th143.cfg'))!==configText)await files.write('th143.cfg',new TextEncoder().encode(configText));
  if(identity===lastExport)return;
  const bytes=await resources.request('score-encode',payload);
  await files.write('scoreth143.dat',bytes);lastExport=identity;
 });saveQueue=task.catch(()=>{});await task;
}
setInterval(()=>{if(hostLaunched&&!document.hidden)void flushSave().catch(e=>hostEmit('error',{message:e.message}));},5000);
function description(record){const score=(record.score*10)>>>0;return {game:'th143',name:record.name,timestamp:Number(record.timestamp),score,slowdown:record.slowRate,difficulty:-1,character:-1,loadout:`鬼人正邪 · MAIN ${record.primary+1} / SUB ${record.secondary+1}`,spell:`第${record.day+1}日 / 场景${record.scene+1}`,stages:[{id:record.day*10+record.scene+1,label:`第${record.day+1}日 / 场景${record.scene+1}`,frames:record.records.length/3-1,score}],day:record.day+1,scene:record.scene+1};}
export const game={
 files,canvas,audio,
 get debug(){return {status:status.textContent,message:message.textContent,running,loaded,total,saveReady,replayReady,stageLoading,screen:runtime?readState():null,worker:resources.phase,requests:[...resources.pending.keys()]};},
 get module(){return runtime;},get options(){return hostOptions;},get launched(){return hostLaunched;},
 initializeFiles:()=>files.open(),
  installPracticeFont(bytes){practiceFont=bytes;},
  configure(options,emit,music){hostOptions={...options,thpracEnabled:!!options.thpracEnabled&&!options.replayViewer,thpracLocale:'zh-CN'};hostEmit=emit;audio.configure({music,options:hostOptions});},
 launch(dataUrl){return booting??=boot(dataUrl).catch(error=>{running=false;throw error;});},
 key,clearInput,cancelTouch,
 async sync(){await flushSave();await saveQueue;},
 async list(){await files.open();await flushSave();return files.list();},
 async read(path){await files.open();await previews.sync();if(savePath(path)==='scoreth143.dat')await flushSave();return files.read(path);},
 async write(path,bytes){await files.open();if(hostLaunched&&savePath(path)==='scoreth143.dat')throw Error('请退出游戏后导入存档');await previews.sync();await files.write(path,bytes);await refreshPreview(path);},
 async remove(path){await files.open();if(hostLaunched&&savePath(path)==='scoreth143.dat')throw Error('请退出游戏后删除存档');await previews.sync();await files.remove(path);await refreshPreview(path);if(savePath(path)==='scoreth143.dat'){new ScoreStore(recordStorage).reset();}},
 inspectReplay(path){return description(decodeReplay(files.read(path)));},
 stopLoop(){running=false;clearInput();},
 async openReplay(path){
  if(!booting)throw Error('Runtime has not launched');await booting;
  viewerRecord=decodeReplay(files.read(path));viewerPath=path;
  runtime._stage_replay_clear();runtime._boot_start();runtime._boot_resources_ready();lastRequest=0;
   // Complete the native boot transition so its loading ANM is retired before
   // the hosted viewer enters a stage directly, without going through menus.
   for(let n=0;n<10&&readState()[0]===0;n++)runtime._boot_step(0);
  await startStage(readState(),viewerRecord);if(readState()[0]!==11)throw Error('录像场景载入失败');draw();
 },
  stepReplay(present=true){const photo=captureSerial();beforeStep();runtime._stage_input(0);runtime._boot_step(0);afterStep();consumeSoundEvents();const capture=updateScenePreviewCapture();if(present||capture||captureSerial()!==photo)draw();else runtime._boot_commands();return true;},
  presentReplay(){draw();},
 replayState(){const frame=runtime?runtime._stage_replay_frame():0,total=viewerRecord?viewerRecord.records.length/3-1:0,stage=viewerRecord?viewerRecord.day*10+viewerRecord.scene+1:0;return {frame:Math.min(frame,total),total,ended:frame>=total||readStageUI()[0]===9,stage,startStage:stage};},
 audioState({paused,hidden,seeking,ended}){const silent=paused||hidden||seeking||ended;if(audio.context){if(silent&&audio.context.state==='running')void audio.context.suspend();else if(!silent&&audio.context.state!=='running')void audio.unlock();}return true;},
 mouse(message){practice?.mouse(message);},
 controls(message){const c=message.controls??message;if(Number.isFinite(c.touchSensitivity))hostOptions.touchSensitivity=c.touchSensitivity;touchHeld=(c.fireEnabled?4:0)|(c.focusEnabled?64:0)|(c.joystickX<0?16:c.joystickX>0?32:0)|(c.joystickY<0?1:c.joystickY>0?2:0);if(this.controlSerials){if(c.bombSerial!==this.controlSerials.bombSerial)touchPulse(8,128);if(c.escapeSerial!==this.controlSerials.escapeSerial)touchPulse(runtime&&readState()[0]===11?256:8);}this.controlSerials={bombSerial:c.bombSerial,escapeSerial:c.escapeSerial};},
 directTouch(message){const r=canvas.getBoundingClientRect();touchInput.event({...message,x:(message.x*innerWidth-r.left)/r.width,y:(message.y*innerHeight-r.top)/r.height});},
};
globalThis.__th143Runtime=game;
// Native channel hook consumed by the Launcher's shared volume controls.
globalThis.Module={eaglerSetAudioLevels(music){audio.volume=Math.max(0,Math.min(1,music));}};
