import {mountGameFps} from './pc98-game-fps.mjs';
import {installRuntimeFonts} from './runtime-fonts.mjs';
import {ManagedContent} from './managed-data.mjs';
import {managedInput} from './managed-input.mjs';
import {openUserFiles,userPath} from './managed-storage.mjs';
import {createDirectInputBridge} from './direct-input-bridge.mjs';
import {availableStoryLanguages,storyLanguages} from './story-languages.mjs';
const protocol='eagler-touhou/1',game='th03';
const query=new URL(location.href).searchParams,epoch=Number(query.get('runtimeEpoch'));
if(parent===window||!Number.isSafeInteger(epoch)||epoch<=0)throw Error('请从 Eagler Touhou 启动游戏');
const emit=payload=>parent.postMessage({protocol,game,epoch,...payload,
  ...(payload.event==='error'?{error:payload.message}:{}),
  ...(payload.event==='exit'?{status:payload.code===0?'success':'error'}:{})},location.origin);
const multiplayer=query.get('runtimeVariant')==='multiplayer';
let ready=false,configured=false,launched=false,options={},music='ogg',language='ja',api,preview,store,launchSerial=0,firstFrame=false;
// The game keyboard bridge consumes native key events in capture phase.
addEventListener('keydown',()=>{if(launched)api?.unlock?.();},true);
const inputActive=()=>launched||preview?.active===true;
const input=managedInput({game,epoch,active:inputActive,options:()=>options});
globalThis.__eaglerPC98Input=input;globalThis.__eaglerPC98Emit=emit;globalThis.__eaglerPC98Options=()=>options;
const fonts=new Map();
async function installFonts(resources=[]){
 if(!Array.isArray(resources))throw Error('字体资源无效');
 for(const item of resources){
  if(!['/msgothic.ttc','/unifont.otf'].includes(item.path)||!item.url?.startsWith('blob:'))throw Error('字体资源无效');
  const response=await fetch(item.url);
  if(!response.ok)throw Error('字体资源读取失败');
  fonts.set(item.path,await response.blob());
 }
 await installRuntimeFonts(fonts);
}
function live(message){
  if(launched&&((message.command==='keyboard'&&message.down)||(message.command==='touch-controls')||(message.command==='direct-touch'&&message.type==='down')))api?.unlock?.();
  switch(message.command){
    case 'keyboard':if(typeof message.code!=='string'||typeof message.down!=='boolean')throw Error('键盘输入无效');input.key(message);break;
    case 'keyboard-clear':input.clearKeyboard();break;
    case 'touch-cancel':input.cancelTouch();break;
    case 'touch-controls':input.touch(message);break;
    case 'direct-touch':input.pointer(message);break;
    default:return false;
  }return true;
}
globalThis.__eaglerDirectInputBridge=createDirectInputBridge({protocol,game,epoch,origin:location.origin,ready:()=>ready&&inputActive(),dispatch:live});
globalThis.__eaglerPC98FileCommands=async message=>{
  if(message.command==='sync')return {};
  if(message.command==='list')return {files:[...store.memory].map(([path,bytes])=>({path,size:bytes.byteLength}))};
  const path=userPath(message.path);
  if(message.command==='read'){const bytes=store.memory.get(path);if(!bytes)throw Error('文件不存在');return {bytes:Array.from(bytes)};}
  if(launched)throw Error('请退出游戏后管理文件');
  if(message.command==='remove'){await store.remove(path);return {};}
  if(message.command==='write'){
    if(!Array.isArray(message.bytes)||message.bytes.some(n=>!Number.isInteger(n)||n<0||n>255))throw Error('用户文件字节无效');
    const bytes=new Uint8Array(message.bytes);
    if(path.endsWith('.th03r')){const {decodeReplay}=await import('./native-replay.mjs');await decodeReplay(bytes);if(store.memory.has(path))throw Error('录像文件已存在');}
    await store.write(path,bytes);return {};
  }throw Error('用户文件操作无效');
};
let playerApi,content;
const installedLanguage=id=>availableStoryLanguages(content.files).some(item=>item.id===id);
const previewLanguage=()=>installedLanguage(language)?language:'ja';
let queue=Promise.resolve();
async function command(message){
  if(!ready)throw Error('游戏资源尚未就绪');
  if(live(message))return {};
  switch(message.command){
    case 'configure':{
      if(launched)throw Error('请先结束本局');
      if(!['ogg','none'].includes(message.music))throw Error('此版本支持独立音乐或静音');
      if(message.language&&!(multiplayer?storyLanguages.some(item=>item.id===message.language):installedLanguage(message.language)))throw Error('游戏语言未安装');
      for(const key of ['resources','runtimeResources'])if(message[key]!==undefined&&(!Array.isArray(message[key])||message[key].length))throw Error('此安装包已包含运行所需的资源');
      await installFonts(message.sharedResources);
      if(message.runtimePack)throw Error('此入口使用已打包的 PC-98 语言资源');
      if(message.options!==undefined&&(!message.options||typeof message.options!=='object'||Array.isArray(message.options)))throw Error('运行配置无效');
      const next={...message.options};
      if(next.musicSource!==undefined&&!['original','akyu'].includes(next.musicSource))throw Error('音乐音源无效');
      for(const key of ['th03ReducedFlash','th03RapidFire','focusHitboxEnabled','alwaysHitbox','netplayDisableFocus','netplayShowHitboxes'])if(next[key]!==undefined&&typeof next[key]!=='boolean')throw Error('运行配置无效');
      if(next.touchSensitivity!==undefined&&(!Number.isFinite(next.touchSensitivity)||next.touchSensitivity<100||next.touchSensitivity>300))throw Error('触控灵敏度无效');
      const nextLanguage=message.language??(multiplayer?undefined:'ja');if(nextLanguage!==language){await preview?.sync();preview?.stop();}
      options=next;music=message.music;language=nextLanguage;configured=true;
      globalThis.Module ??= {}; globalThis.Module.eaglerOptions=options;
      return {};
    }
    case 'resources':await content.addResources(message.resources);return {};
    case 'display-options':
      if(typeof message.reducedFlash!=='boolean')throw Error('显示选项无效');
      options.th03ReducedFlash=message.reducedFlash;
      return (preview?.active?preview.display:api.display)({reducedFlash:message.reducedFlash});
    case 'prepare-room':if(!multiplayer||!configured||launched)throw Error('房间预载状态无效');return preview.prepare(language);
    case 'launch':
      if(!configured||launched)throw Error('游戏启动状态无效');
      if(multiplayer&&options.netplayUrl&&new URL(options.netplayUrl).searchParams.get('pc98Native')==='1')
        (await import('./pc98-web-room.mjs')).bindRoomWait(options,message,emit);
      await preview?.sync();preview?.stop();input.clear();launchSerial=message.launchSerial??0;firstFrame=false;launched=true;

      api=multiplayer&&options.multiplayerPreflight?(await import('./managed-native-solo.mjs')).managedAPI:playerApi;
      if(options.replayViewer)document.querySelector('#cover')?.setAttribute('hidden','');
      try{await api.start({options,music,language:api===playerApi?language:previewLanguage()});}catch(error){launched=false;api.stop();throw error;}
      emit({event:'runtime-info',renderer:'Native TH03',architecture:'wasm',version:'native-th03/1'});return {};
    case 'network-cancel':await api.files({command:'sync'});input.clear();preview?.stop();api.stop();launched=false;emit({event:'exit',code:0});return {};
    case 'list':case 'read':case 'write':case 'remove':case 'sync':return preview?.active?preview.files(message):api.files(message);
    case 'playback':return api.playback(message);
    case 'spectator-playback':if(!options.netplaySpectator)throw Error('当前不是观战模式');return api.playback(message);
    default:throw Error('未支持的运行命令：'+message.command);
  }
}
addEventListener('message',event=>{
  const message=event.data;
  if(event.source!==parent||event.origin!==location.origin||message?.protocol!==protocol||message.game!==game||message.epoch!==epoch||typeof message.command!=='string')return;
  queue=queue.then(async()=>{
    try{const result=await command(message);if(typeof message.request==='string')emit({request:message.request,ok:true,...result});}
    catch(error){if(typeof message.request==='string')emit({request:message.request,ok:false,error:error.message});else emit({event:'error',message:error.message});}
  });
});
try{
  const provider=parent.__eaglerPrepareManagedRuntimeDataV1;
  if(typeof provider!=='function')throw Error('启动器未提供游戏资源');
  const result=await provider.call(parent,{game,generation:query.get('gameGeneration'),epoch});
  content=await ManagedContent.open(result.buffer,game);const base=new URL('.',location.href).href;
  content.install(globalThis,base);
  store=globalThis.__eaglerPC98Files=await openUserFiles({multiplayer});
  if(multiplayer){
    const {mountManagedRoom}=await import('./managed-room-layout.mjs');mountManagedRoom();
    api=(await import('./managed-native-room.mjs')).managedAPI;
    const previewApi=(await import('./managed-native-solo.mjs')).managedAPI;let previewGeneration=0;
    preview={
      get active(){return previewApi.health().running;},
      files:message=>previewApi.files(message),
        display:message=>previewApi.display(message),
      async sync(){if(this.active)await this.files({command:'sync'});},
      stop(){previewGeneration++;previewApi.stop();input.clear();},
      async prepare(){
        await this.sync();const own=++previewGeneration;previewApi.stop();input.clear();
        await previewApi.start({options:{...options,roomPreview:true,previewMuted:true},music:'none',language:previewLanguage()});
        if(own!==previewGeneration){previewApi.stop();throw Error('房间预载已取消');}
        for(let i=0;i<200;i++){
          if(own!==previewGeneration)throw Error('房间预载已取消');
          if(previewApi.health().frames>0)return {presented:true};
          await new Promise(resolve=>setTimeout(resolve,10));
        }
        previewApi.stop();throw Error('房间预载画面超时');
      },
    };
  }else api=(await import('./managed-native-solo.mjs')).managedAPI;
  playerApi=api;
  const fps=mountGameFps();
  ready=true;emit({event:'ready',saveRoot:'/savesth03'+(multiplayer?'mp':''),roomPreview:multiplayer});
  let lastFrames=0,lastAt=performance.now(),lastHealth=0;
  setInterval(()=>{
    if(!launched)return;
    const health=api.health(),now=performance.now();fps.update(health.gameFrame,now);
    if(!firstFrame&&health.frames>0){firstFrame=true;emit({event:'first-frame',launchSerial});}
    if(now-lastHealth<1000)return;lastHealth=now;
    emit({event:'frame-health',fps:(health.frames-lastFrames)*1000/(now-lastAt),frameMs:health.frameMs??0});
    emit({event:'audio-health',backend:'webaudio',...health.audio});lastFrames=health.frames;lastAt=now;
  },100);
  setInterval(()=>{if(launched)api.files({command:'sync'}).catch(error=>emit({event:'error',message:'存档同步失败：'+error.message}));},10000);
}catch(error){emit({event:'error',message:error.message});const status=document.getElementById('status');if(status)status.textContent=error.message;}
addEventListener('pagehide',()=>{ready=false;input.clear();preview?.stop();api?.stop();store?.close();});

