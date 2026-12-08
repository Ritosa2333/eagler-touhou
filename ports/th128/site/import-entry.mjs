import {DatPackageArchiveStore,installDatPackage,reopenDatPackage} from './runtime/dat-package-install.mjs';
import {installResourceFetchProvider} from './resource-fetch.mjs';
import {readOnlineDeployment,loadOnlineResources} from './runtime/online-resources.mjs';
import {mountLauncherSession} from './runtime/launcher-session.mjs';
import {bindManagedDatProvider,openManagedDatPackage} from './runtime/managed-dat-owner.mjs';
import {createReplayFileBridge} from './runtime/replay-file-bridge.mjs';
import {createPageLaunchContext,installPageLaunchContext} from './runtime/page-launch-context.mjs';
import {standalonePlayer} from './runtime/standalone-player.mjs';
import {requestLocalMinchoFont} from './runtime/original-mincho-raster.mjs';
const main=document.querySelector('main');
if(main)main.hidden=true;
const launchQuery=new URLSearchParams(location.search??'');
const managedPackage=launchQuery.has('managedPackage');
const parentWindow=typeof window==='undefined'?globalThis.window:window;
const sharedPackage=managedPackage&&parentWindow&&parentWindow.parent!==parentWindow;
let loader,file,start,status,retry,hint,meter;
if(standalonePlayer&&!sharedPackage){
 loader=document.createElement('section');
 loader.id='resource-loader';
 loader.innerHTML='<h1>妖精大战争</h1><p data-hint>正在准备游戏…</p><progress max="1" value="0" aria-label="资源下载进度" hidden></progress><div class="resource-actions"><input type="file" accept=".zip,application/zip" aria-label="TH128 资源 ZIP" disabled><button type="button" disabled>开始游戏</button><button type="button" data-retry hidden>重新下载</button></div><p role="status">正在读取网站配置…</p>';
 if(parentWindow&&parentWindow.parent!==parentWindow&&launchQuery.get('hosted')==='1')loader.hidden=true;
 document.body.prepend(loader);
 file=loader.querySelector('input');start=loader.querySelector('button');status=loader.querySelector('[role="status"]');
 retry=loader.querySelector('[data-retry]');hint=loader.querySelector('[data-hint]');meter=loader.querySelector('progress');
}
let store=null,storeError=null;
if(standalonePlayer&&!managedPackage&&typeof globalThis.indexedDB?.open==='function'){
 try{store=new DatPackageArchiveStore();}catch(error){storeError=error;}
}
let busy=true,launched=false,launchAttempted=false,pageGone=false,provider=null,deployment=null,launcher=null,pageLaunch=null,managedOwner=null,replayFiles=null,localLaunchPanel=null;
let audioLevels=null;
function setLauncherAudioLevels(music,effects){
 if(!isCurrent()||![music,effects].every(value=>Number.isFinite(value)&&value>=0&&value<=1))return;
 audioLevels=Object.freeze({musicVolume:Math.round(music*100),effectsVolume:Math.round(effects*100)});
 pageLaunch?.runtime?.setAudioLevels?.(audioLevels);
}
const controller=new AbortController(),isCurrent=()=>!pageGone&&!controller.signal.aborted;
function requireCurrent(){if(!isCurrent())throw new DOMException('Game launch page was closed','AbortError');}
function progress(value){
 if(!status||!isCurrent())return;
 if(value.phase==='download'){
  meter.hidden=false;meter.max=value.total;meter.value=value.loaded;
  status.textContent='正在下载游戏资源：'+(value.loaded/1024/1024).toFixed(1)+' / '+(value.total/1024/1024).toFixed(1)+' MB';
 }else if(value.phase==='hash')status.textContent='正在校验完整资源包…';
 else if(value.phase==='cache')status.textContent='正在读取已缓存的游戏资源…';
 else if(value.verified)status.textContent='正在检查资源：'+value.verified+'/'+value.total;
 else if(value.completed)status.textContent='正在读取资源：'+value.completed+'/'+value.total;
}
function options(){return{store,origin:location.origin,pageURL:location.href,signal:controller.signal,isCurrent,onProgress:progress};}
async function ready(next,nextOwner=null){
 if(next&&!nextOwner&&new URLSearchParams(location.search??'').has('managedData')){
  if(!launcher)throw new Error('Managed DATA needs an authenticated launcher session');
  nextOwner=await bindManagedDatProvider(next,{window:parentWindow,document,location,signal:controller.signal,isCurrent});
 }
 try{requireCurrent();}catch(error){nextOwner?.dispose();throw error;}
 managedOwner?.dispose();provider?.dispose();managedOwner=nextOwner;provider=next;
 if(start){start.disabled=!provider;status.textContent=provider?'资源已准备好，点击“开始游戏”。':'请选择 TH128 资源 ZIP。';}
 if(localLaunchPanel){
  let variants=null;if(provider)try{const response=await provider.fetch(location.origin+'/assets/catalog.json',{signal:controller.signal});variants=(await response.json()).variants;}catch{}
  requireCurrent();localLaunchPanel.ready(variants);
 }
}
async function launch(config=null){
 if(launchAttempted){if(config)throw new Error('Runtime initialization was already attempted; reopen this page');return;}
 if(!provider||!isCurrent()){if(config)throw new DOMException('Runtime page owner exited','AbortError');return;}
 launchAttempted=true;busy=true;
 if(start){start.disabled=true;file.disabled=true;retry.hidden=true;status.textContent='正在进入游戏…';}
 try{
  requireCurrent();installResourceFetchProvider(provider);
  if(config){pageLaunch=createPageLaunchContext({config,readAudioLevels:()=>audioLevels,onPresented:actual=>launcher?.notePresented(actual),
    onStartupPresented:actual=>launcher?.noteStartupPresented(actual),onRuntimeInfo:info=>launcher?.runtimeInfo(info),onHealth:(frame,audio)=>launcher?.health(frame,audio),onExit:()=>launcher?.requestExit()});installPageLaunchContext(pageLaunch);}
  else if(localLaunchPanel){
   const settings=localLaunchPanel.settings();
   if(settings.language==='ja')requestLocalMinchoFont();
   standalonePlayer.configureLocalPlayerLaunch(settings);
   if(settings.openLayout)standalonePlayer.writeLocalPlayerSettings(window,{openLayout:false});
  }
  // The original startup ANM is drawn before the game reports Title ready.
  if(main)main.hidden=false;
  if(loader)loader.hidden=true;
  await import('./play.mjs');requireCurrent();
  if(pageLaunch)await pageLaunch.waitRuntime();requireCurrent();
  launched=true;loader?.remove();if(main)main.hidden=false;store?.close();
 }catch(error){if(isCurrent()){if(main)main.hidden=true;if(loader){loader.hidden=false;status.textContent='启动失败，请重新打开页面：'+error.message;}}throw error;}
}
async function runOnline(){
 if(launched||launchAttempted||!isCurrent())return;
 busy=true;retry.hidden=true;retry.disabled=true;
 let next=null;
 try{
  const result=await loadOnlineResources(deployment,options());next=result.provider;requireCurrent();
  await ready(next);next=null;
  if(!result.cached)hint.textContent='资源已就绪；此浏览器未保存缓存，关闭后需要重新下载。';
  if(launcher)hostedReady();else if(new URLSearchParams(location.search).has('settings'))start.hidden=false;else await launch();
 }catch(error){
  next?.dispose();
  if(isCurrent()&&!launchAttempted){loader.hidden=false;status.textContent='游戏资源加载失败：'+error.message;retry.hidden=false;retry.disabled=false;}
 }finally{if(!launchAttempted)busy=false;}
}
file?.addEventListener('change',async()=>{
 if(busy||launchAttempted||!file.files?.[0]||deployment)return;
 const selected=file.files[0];busy=true;file.disabled=true;start.disabled=true;
 let next=null;
 try{
  if(selected.size>256*1024*1024)throw new Error('资源包过大，请选择 DAT + OGG 版本。');
  status.textContent='正在导入资源…';
  next=await installDatPackage(new Uint8Array(await selected.arrayBuffer()),options());requireCurrent();
  await ready(next);next=null;if(launcher)hostedReady();
 }catch(error){next?.dispose();if(isCurrent()){status.textContent='导入失败：'+error.message+(provider?'。已保留原资源。':'');start.disabled=!provider;}}
 finally{busy=false;if(isCurrent())file.disabled=false;}
});
start?.addEventListener('click',()=>{if(!busy)return launch().catch(()=>{});});
retry?.addEventListener('click',()=>{if(!busy)return deployment?runOnline():discover();});
function closeEntry(){
 if(pageGone)return;
 pageGone=true;controller.abort();
 if(parentWindow?.Module?.eaglerSetAudioLevels===setLauncherAudioLevels)delete parentWindow.Module.eaglerSetAudioLevels;
 if(main)main.hidden=true;
 try{replayFiles?.dispose();}finally{try{managedOwner?.dispose();}finally{try{pageLaunch?.abort();}finally{try{provider?.dispose();}finally{store?.close();if(status)status.textContent='游戏已退出。';}}}}
}
addEventListener('pagehide',()=>{try{closeEntry();}finally{launcher?.dispose();}},{once:true});
let reloadAfterRestore=false;
addEventListener('pageshow',event=>{
 if(event.persisted===true&&pageGone&&!reloadAfterRestore){reloadAfterRestore=true;location.reload();}
});
async function discover(){
 if(launched||launchAttempted||!isCurrent())return;
 busy=true;
 if(file){file.disabled=true;start.disabled=true;retry.hidden=true;retry.disabled=true;}
 let next=null,nextOwner=null;
 try{
  if(managedPackage){
   if(!launcher)throw new Error('Package Store mode needs an authenticated launcher session');
   if(file){file.hidden=true;start.hidden=true;}
   const opened=await openManagedDatPackage({window:parentWindow,document,location,signal:controller.signal,isCurrent,onProgress:progress});
   next=opened.provider;nextOwner=opened.owner;
   await ready(next,nextOwner);next=null;nextOwner=null;hostedReady();return;
  }
  if(!standalonePlayer)throw Error('请从共享启动器打开游戏。');
  deployment=await readOnlineDeployment({pageURL:location.href,signal:controller.signal,isCurrent});requireCurrent();
  if(deployment){
   file.hidden=true;start.hidden=true;hint.textContent='首次打开自动下载游戏；以后优先读取缓存。';await runOnline();
  }else{
   hint.textContent='选择 TH128 资源包，导入后即可开始游戏。';meter.hidden=true;
   if(!store)throw storeError??new Error('浏览器未启用本地资源存储，请允许此页面使用存储后重试。');
   next=await reopenDatPackage(options());requireCurrent();await ready(next);next=null;file.disabled=false;if(launcher){if(!provider)loader.hidden=false;hostedReady();}
  }
 }catch(error){
  nextOwner?.dispose();next?.dispose();
  if(isCurrent()){
   if(loader){loader.hidden=false;status.textContent='游戏准备失败：'+error.message;}
   if(launcher)launcher.reportError(error);
   if(!loader){
    const output=document.querySelector('#error');
    if(output){output.hidden=false;output.textContent=error.message;}
   }else if(!managedPackage){retry.textContent='重试加载';retry.hidden=false;retry.disabled=false;}
  }
 }finally{if(!launchAttempted)busy=false;}
}

function hostedReady(){
 if(!provider)return;
 if(file){file.hidden=true;start.hidden=true;hint.textContent='资源已准备好，等待启动器开始游戏。';}
 launcher.runtimeInfo({version:'th128-hosted-bootstrap/1',partialAdapter:true,musicOutput:{modes:['ogg','none'],midi:false},dataMode:managedPackage?'launcher-package-store':managedOwner?'managed-original-DAT-with-verified-package':'validated-installed-DAT-OGG',fileBridge:false,managedResources:!!managedOwner,replayFiles:{root:'replay/',slots:25,userReplays:true,commands:['list','read','write','remove','sync'],mutableBeforeLaunchOnly:true},nativeScoreExport:{path:'scoreth128.dat',readOnly:true}});
 launcher.markReady();
}
launcher=mountLauncherSession({window:parentWindow,document,location,hooks:{
 async configure(config){
  requireCurrent();if(!provider)throw new Error('Installed game resources are not ready');
  if(config.music!=='ogg'&&config.music!=='none')throw Object.assign(new Error('This page currently supports OGG or no BGM'),{errno:'unsupported-command'});
  if(config.runtimePack!=null||!managedOwner&&[config.resources,config.runtimeResources,config.sharedResources].some(rows=>rows?.length))
   throw Object.assign(new Error('External resource maps are not installed by this page'),{errno:'unavailable'});
  const options=config.options??{},booleanOptions=new Set(['limitPresentationTo60','touchEnabled','thpracEnabled','doubleTapBombEnabled','restartButtonEnabled','thpracTouchControlsEnabled','replayViewer']);
  if(options.alwaysHitbox!==undefined&&options.alwaysHitbox!==false)
   throw Object.assign(new Error('TH128 does not support an always-visible hitbox'),{errno:'unsupported-command'});
  if(options.oggDecodeMode!==undefined&&options.oggDecodeMode!=='full')
   throw Object.assign(new Error('TH128 decodes the full OGG track'),{errno:'unsupported-command'});
  if(Object.entries(options).some(([key,value])=>booleanOptions.has(key)?typeof value!=='boolean':!['touchMovementMode','touchFocusMode','touchSensitivity','touchControlOpacity','alwaysHitbox','oggDecodeMode','thpracLocale'].includes(key)))
   throw Object.assign(new Error('A requested page option is not implemented'),{errno:'unsupported-command'});
  if(config.language){
   const response=await provider.fetch(location.origin+'/assets/catalog.json',{signal:controller.signal}),catalog=await response.json();requireCurrent();
   if(!catalog.variants?.[config.language])throw Object.assign(new Error('Requested language is unavailable'),{errno:'unsupported-command'});
  }
  if(managedOwner)await managedOwner.resources([...(config.resources??[]),...(config.runtimeResources??[]),...(config.sharedResources??[])]);
 },
 acceptLiveResources(){return !!managedOwner;},
 async resources(rows){requireCurrent();if(managedOwner)return managedOwner.resources(rows);if(rows.length||!provider)throw Object.assign(new Error('External DATA maps are unavailable; this page uses its verified installed package'),{errno:'unavailable'});},
 async launch({config,signal}){
  if(signal.aborted)throw new DOMException('Launcher exited','AbortError');
  await launch(config);
 },
 keyboard(value){
  requireCurrent();const runtime=pageLaunch?.runtime;
  if(!runtime)throw new Error('Runtime page is not ready');runtime.keyboard(value);
 },
 keyboardClear(){pageLaunch?.runtime?.clearInput();},
 directTouch(value){requireCurrent();const runtime=pageLaunch?.runtime;if(typeof runtime?.directTouch!=='function')throw new Error('Runtime direct touch is not ready');return runtime.directTouch(value);},
 touchControls(value){requireCurrent();const runtime=pageLaunch?.runtime;if(typeof runtime?.touchControls!=='function')throw new Error('Runtime touch controls are not ready');return runtime.touchControls(value);},
 touchCancel(){pageLaunch?.runtime?.touchCancel?.();},
 playback(data,signal){requireCurrent();return pageLaunch.runtime.playback(data,signal);},
 async files({command,data,signal}){
  requireCurrent();
  if(signal.aborted||!provider)throw new DOMException('Replay file owner unavailable','AbortError');
  replayFiles??=createReplayFileBridge({signal:controller.signal,isCurrent});
  return replayFiles.execute(command,data);
 },
 exit(){closeEntry();}
}});
if(launcher){
 (parentWindow.Module??={}).eaglerSetAudioLevels=setLauncherAudioLevels;
 if(loader)loader.hidden=true;
 if(document.documentElement)document.documentElement.dataset.managed='true';
}else if(loader&&parentWindow)localLaunchPanel=standalonePlayer.mountLocalLaunchPanel({window:parentWindow,loader,file,start,retry,hint,meter,status,signal:controller.signal});
await discover();
