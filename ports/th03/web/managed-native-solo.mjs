import {FireControl} from './fire-control.js';
import {createNativeMusic,nativeMusicSource} from './native-music-player.mjs';
import {drawHitPoint,showHitPoint} from './native-hit-point.mjs';
import {packTouch,unpackTouch} from './touch-input.js';
import {encodeReplay,decodeReplay} from './native-replay.mjs';
import {createNativeReplayPlayer} from './native-replay-player.mjs';
import {storyLanguages} from './story-languages.mjs';
import {nativeFrameClock,TH03_TICK_MS} from './native-frame-clock.mjs';
let engine,audio,loop,timer,frames=0,ticks=0,audioTime=0,stopped=true,settings={},musicMode='ogg',lastPlaying=false,lastSave=0,localFocus=false,recordRows=[],recordFiles={},replaySerial=0,replayPlayer,bgm;
let advance,frameImage,frameBuffer,framePointer;
let storyLanguage=1;
const canvas=()=>document.getElementById('canvas'),fire=new FireControl();
const names=['YUME.CFG','YUME.NEM','PODD.CFG'];
function readMusicTrack(id){return engine.FS.readFile('/content/YUME1.DAT/'+id.toUpperCase()+'.M');}
function applyMusic(){
 bgm.setSource(nativeMusicSource(engine._th03_classic_music_source(),settings.musicSource??'original'));
 bgm.setMasterVolume(engine._th03_classic_master_volume());
 bgm.commands(engine.HEAPU8.subarray(engine._th03_classic_audio_commands(),engine._th03_classic_audio_commands()+engine._th03_classic_audio_command_count()*4));
}
function unlock(){if(settings.previewMuted)return;if(!audio)audio=new AudioContext({sampleRate:48000});bgm?.unlock(audio);if(audio.state==='suspended')void audio.resume();}
async function save(){if(!engine)return;const fs=engine.FS;for(const name of names){try{const bytes=fs.readFile('/user/'+name),old=__eaglerPC98Files.memory.get(name);if(bytes.length&&(!old||bytes.length!==old.length||bytes.some((v,i)=>v!==old[i])))await __eaglerPC98Files.write(name,bytes);}catch(error){if(error?.code!=='ENOENT'&&error?.errno!==44)throw error;}}}
function play(){const n=engine._th03_classic_audio_frames();if(!audio||audio.state!=='running'||!n)return;const p=engine._th03_classic_audio()>>>2,src=engine.HEAP32.subarray(p,p+n*2),buf=audio.createBuffer(2,n,48000),volume=engine._th03_classic_master_volume()/100;for(let i=0;i<n;i++){buf.getChannelData(0)[i]=src[i*2]/2147483648*volume;buf.getChannelData(1)[i]=src[i*2+1]/2147483648*volume;}if(audioTime<audio.currentTime||audioTime>audio.currentTime+.3)audioTime=audio.currentTime+.04;const node=audio.createBufferSource();node.buffer=buf;node.connect(audio.destination);node.start(audioTime);audioTime+=n/48000;}
function soloStep(row){const [bits,system,charge,packed,focus]=row,t=unpackTouch(packed);localFocus=!!focus;engine._th03_classic_assist(focus);engine._th03_classic_touch(0,t.active,!!t.begin,t.unlimited,t.x,t.y);const result=engine._th03_classic_step(bits,system,charge);if(result!==0)throw Error('游戏结束或运行失败：'+result);}
function archive(){const serial=engine._th03_classic_replay_serial();if(serial<=replaySerial)return;replaySerial=serial;if(recordRows.length>=216000)return;const ptr=engine._th03_classic_replay_data(),size=engine._th03_classic_replay_size(),native=engine.HEAPU8.slice(ptr,ptr+size),rows=recordRows.slice(),files=recordFiles;void (async()=>{const bytes=await encodeReplay(rows,rows.some(row=>row[4]),native,{mode:'solo',files});let path;do{path='replay/native-'+Date.now()+'-'+crypto.getRandomValues(new Uint32Array(1))[0].toString(16)+'.th03r';}while(__eaglerPC98Files.memory.has(path));await __eaglerPC98Files.write(path,bytes);})().catch(report);}
function sampleRow(){
 const input=__eaglerPC98Input,scene=engine._th03_classic_scene(),playing=scene===9,options=engine._th03_classic_options();
 const sampled=input.sample({play:playing}),focus=playing&&!!(options&2)&&!!(sampled&64);
 let bits,system,charge;
 if(engine._th03_classic_prepare_solo){
  const at=engine._th03_classic_prepare_solo(sampled,scene,options)>>>2;
  [bits,system,charge]=engine.HEAP32.subarray(at,at+3);
  if(engine.HEAP32[at+3])input.discardMotion();
 }else{
  if(playing!==lastPlaying){input.discardMotion();fire.reset();lastPlaying=playing;}
  charge=sampled&32?1:0;
  const shot=fire.sample(!!(sampled&512),!!charge,ticks*1000/60,playing&&!!(options&1));
  bits=(sampled&31)|(shot?32:0);
  system=bits|((sampled&128)?0x1000:0)|((sampled&256)?0x2000:0);
 }
 return [bits,system,charge,packTouch(0,playing?input.motion():{}),focus?1:0];
}
function tick(){if(stopped)return;try{const row=sampleRow();soloStep(row);applyMusic();if(recordRows.length<216000)recordRows.push(row);archive();ticks++;play();if(performance.now()-lastSave>5000){lastSave=performance.now();void save().catch(report);}}catch(error){report(error);}}
function report(error){if(!stopped){stop();__eaglerPC98Emit({event:'error',message:String(error?.message||error)});}}
function draw(){
 if(stopped)return;
 advance?.(performance.now());
 if(stopped)return;
 present();
 loop=requestAnimationFrame(draw);
}
function restoreSurface(event){
 if(!stopped&&event.currentTarget===canvas())present();
}
function present(){
 if(engine){
  const pointer=engine._th03_classic_present(engine._th03_classic_present_phase());
  if(pointer){
   const ctx=canvas().getContext('2d',{alpha:false}),buffer=engine.HEAPU8.buffer;
   if(frameBuffer!==buffer||framePointer!==pointer){frameBuffer=buffer;framePointer=pointer;frameImage=new ImageData(new Uint8ClampedArray(buffer,pointer,640*400*4),640,400);}
   ctx.putImageData(frameImage,0,0);
   if(showHitPoint({playing:engine._th03_classic_point_x()>=0,focus:localFocus,focusPoint:settings.focusHitboxEnabled,always:settings.alwaysHitbox}))drawHitPoint(ctx,engine._th03_classic_point_x(),engine._th03_classic_point_y());
   frames++;
  }
 }
}
function stop(){if(stopped)return;canvas()?.removeEventListener('contextrestored',restoreSurface);stopped=true;bgm?.stop();bgm=undefined;replayPlayer?.stop();replayPlayer=undefined;clearInterval(timer);cancelAnimationFrame(loop);advance=frameBuffer=frameImage=undefined;if(!settings.replayViewer)void save().catch(()=>{});canvas().removeEventListener('pointerdown',unlock);removeEventListener('keydown',unlock);engine?._th03_classic_destroy();engine=undefined;void audio?.close();audio=undefined;}
async function load(files=__eaglerPC98Files.memory){if(!globalThis.createTh03Classic)await new Promise((resolve,reject)=>{const script=document.createElement('script');script.src='./native-classic.js';script.onload=resolve;script.onerror=()=>reject(Error('原生运行时加载失败'));document.head.append(script);});engine=await createTh03Classic({locateFile:name=>name.endsWith('.wasm')?'./native-classic.wasm':name});const fs=engine.FS;fs.mkdir('/content');fs.mkdir('/user');fs.mkdir('/user/REPLAY');for(const path of __eaglerPC98Content.files.keys()){if(!path.startsWith('native-th03/'))continue;const relative=path.slice(12),parts=relative.split('/');let dir='/content';for(const part of parts.slice(0,-1)){dir+='/'+part;if(!fs.analyzePath(dir).exists)fs.mkdir(dir);}const response=await __eaglerPC98Content.fetch(path);if(!response.ok)throw Error('缺少游戏资源：'+relative);fs.writeFile('/content/'+relative,new Uint8Array(await response.arrayBuffer()));}for(const name of names){const bytes=files instanceof Map?files.get(name):files[name];if(bytes)fs.writeFile('/user/'+name,bytes);}}
export const managedAPI={
 display({reducedFlash}){settings.th03ReducedFlash=reducedFlash;engine?._th03_classic_reduced_flash(+reducedFlash);return {};},
 async start({options,music,language='ja'}){settings=options;musicMode=music;storyLanguage=storyLanguages.find(item=>item.id===language).native;frames=ticks=0;lastPlaying=false;fire.reset();stopped=false;
  canvas().addEventListener('contextrestored',restoreSurface);
  if(options.replayViewer){frames=1;return;}
  recordRows=[];replaySerial=0;recordFiles={};for(const name of names){const bytes=__eaglerPC98Files.memory.get(name);if(bytes)recordFiles[name]=Array.from(bytes);}
  await load();bgm=createNativeMusic({onError:error=>__eaglerPC98Emit({event:'music-error',message:error.message}),source:options.musicSource,muted:music==='none',readTrack:readMusicTrack});engine._th03_classic_external_music(1);engine._th03_classic_story_language(storyLanguage);engine._th03_classic_room_preview(options.roomPreview?1:0);const result=engine._th03_classic_create();if(result!==1)throw Error('原生游戏启动失败：'+result);if(typeof settings.th03ReducedFlash==='boolean')engine._th03_classic_reduced_flash(+settings.th03ReducedFlash);bgm.setMusicVolume(engine._th03_classic_music_volume());applyMusic();canvas().addEventListener('pointerdown',unlock);addEventListener('keydown',unlock);canvas().focus();advance=nativeFrameClock(tick);timer=setInterval(()=>{if(document.hidden)advance?.(performance.now());},TH03_TICK_MS);loop=requestAnimationFrame(draw);
 },
 unlock,
  health(){return {frames,gameFrame:replayPlayer?.state().frame??ticks,scene:engine?._th03_classic_scene()??0,reducedFlash:!!((engine?._th03_classic_options()??0)&8),player:engine?{x:engine._th03_classic_point_x(),y:engine._th03_classic_point_y(),focused:localFocus}:null,running:!stopped,audio:{state:audio?.state??'suspended',music:bgm?.track??null,musicPlaying:bgm?.playing??false}};},
 async files(message){if(message.command==='sync'&&!settings.replayViewer)await save();return __eaglerPC98FileCommands(message);},
 async playback(message){if(!settings.replayViewer)throw Error('当前不是录像模式');
  if(['pause','play','seek','rate'].includes(message.action)){if(!replayPlayer)throw Error('请先选择录像');return {playback:await replayPlayer.control(message.action,message.value)};}
  const path=message.path?.replace(/^\/savesth03(?:mp)?\//,'');const bytes=__eaglerPC98Files.memory.get(path);if(!bytes)throw Error('录像文件不存在');const replay=await decodeReplay(bytes);if(replay.mode!=='solo')throw Error('录像不属于单人模式');
  if(message.action==='inspect')return {description:{name:path.split('/').pop(),character:-1,difficulty:-1,stages:[{id:0,score:null,frames:replay.rows.length}]}};
  if(message.action!=='open'||message.stage!==undefined&&message.stage!==0)throw Error('录像命令无效');
  replayPlayer?.stop();cancelAnimationFrame(loop);clearInterval(timer);advance=undefined;
  replayPlayer=createNativeReplayPlayer({replay,path,async boot(){engine?._th03_classic_destroy();await load(replay.files);bgm?.stop();bgm=createNativeMusic({onError:error=>__eaglerPC98Emit({event:'music-error',message:error.message}),source:settings.musicSource,muted:musicMode==='none',outputEnabled:false,readTrack:readMusicTrack});engine._th03_classic_external_music(1);engine._th03_classic_story_language(storyLanguage);if(engine._th03_classic_create()!==1)throw Error('原生游戏启动失败');if(typeof settings.th03ReducedFlash==='boolean')engine._th03_classic_reduced_flash(+settings.th03ReducedFlash);bgm.setMusicVolume(engine._th03_classic_music_volume());applyMusic();bgm.unlock(audio);},step(row,_frame,audible){soloStep(row);if(!audible)bgm.setOutputEnabled(false);applyMusic();if(audible){bgm.setOutputEnabled(true);play();}},onState:state=>__eaglerPC98Emit({event:'runtime-info',playback:state}),onFrame(){},onError:report});
  canvas().addEventListener('pointerdown',unlock);addEventListener('keydown',unlock);loop=requestAnimationFrame(draw);return {playback:await replayPlayer.start()};
 },stop
};
