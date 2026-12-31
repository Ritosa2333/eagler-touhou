import factory from './th04.mjs';
import {FrameClock} from './clock.mjs';
import {decodeContent,installAssets} from './data.mjs';
import {fontCells} from './font-cells.mjs';
import {createAudio} from './audio.mjs';
import {viewer,saveRoom,decode} from './managed-replay.mjs';
import {createStore,roomDisplayConfig,SAVE_ROOT} from './storage.mjs';
import {managedInput} from './managed-input.mjs';
import {createPointerRouter} from './pointer.mjs';
import {createDirectInputBridge} from './direct-input-bridge.mjs';
import {joinRoom,watchRoom,tick,sampleInput} from './managed-room.mjs';

const protocol='eagler-touhou/1',game='th04',q=new URL(location.href).searchParams;
const epoch=Number(q.get('runtimeEpoch')),mp=q.get('runtimeVariant')==='multiplayer';
const generation=q.get('gameGeneration');
const canvas=document.querySelector('canvas'),fonts=new Map();
const emit=msg=>parent.postMessage({protocol,game,epoch,...msg},location.origin);
const fail=e=>{console.error(e);emit({event:'error',message:e.message,error:e.message});stop();};
let m,assets,store,audio,options={},active=false,api,raf,serial,first,language;
let levels=[1,1],panelRouter,leftShift=false,musicMode=-1;
const menuTaps=new Set();
let pendingEdits='';
function clearSoloKeys(){
    pendingEdits='';
    leftShift=false;
    menuTaps.clear();
}
addEventListener('blur',clearSoloKeys);
document.addEventListener('visibilitychange',()=>{if(document.hidden)clearSoloKeys();});
globalThis.Module={eaglerSetAudioLevels(music,effects){
    levels=[music,effects];
    audio?.setAudioLevels(music,effects);
}};
function touchScene(){
    const id=m?._th05_input_scene();
    if(id===4)return 1;
    if(id===13)return 5;
    return id===0?4:0;
}
const practiceKeys={
    Tab:9,PageUp:33,PageDown:34,ShiftLeft:160,ShiftRight:161,
    Space:32,ControlLeft:17,ControlRight:17,
    KeyA:65,KeyD:68,KeyF:70,KeyS:83,KeyU:85,KeyJ:74,KeyK:75,
    KeyR:82,KeyQ:81,KeyX:88,KeyZ:90,
    Numpad1:97,Numpad3:99,Numpad7:103,Numpad9:105,
    F1:112,F2:113,F3:114,F4:115,F5:116,F6:117,F7:118,F12:123
};
const input=managedInput({game,epoch,active:()=>active,options:()=>options,scene:touchScene,
    onKey(code,down){
        if(!active||mp||options.replayViewer)return;
        if(code==='ShiftLeft')leftShift=down;
        if(down&&code==='Backspace')pendingEdits+='\b';
        if(down&&/^Digit[0-9]$/.test(code))pendingEdits+=code[5];
        if(down&&(code==='KeyR'||code==='KeyQ')&&m._th05_scene()===4)menuTaps.add(code.charCodeAt(3));
        if(Object.hasOwn(practiceKeys,code))m._th05_key(practiceKeys[code],+down);
        if(down&&/^Key[A-Z]$/.test(code))m._th04_about_letter(code.charCodeAt(3));
    }
});
function directTouch(msg){
    if(!panelRouter||!options.touchEnabled)return input.pointer(msg);
    // The practice UI uses 480 lines. Keep the original iframe coordinates for gameplay.
    const rect=canvas.getBoundingClientRect();
    panelRouter.pointer({type:msg.type,id:msg.id,original:msg,
        x:(msg.x*innerWidth-rect.left)*640/rect.width,
        y:(msg.y*innerHeight-rect.top)*480/rect.height});
}
globalThis.__eaglerPC98Options=()=>options;
function live(msg){
    switch(msg.command){
        case 'keyboard':input.key(msg);break;
        case 'keyboard-clear':clearSoloKeys();input.clearKeyboard();break;
        case 'touch-controls':input.touch(msg);break;
        case 'direct-touch':directTouch(msg);break;
        case 'touch-cancel':panelRouter?.cancel();input.cancelTouch();break;
        default:return false;
    }
    return true;
}
globalThis.__eaglerDirectInputBridge=createDirectInputBridge({protocol,game,epoch,origin:location.origin,ready:()=>active,dispatch:live});
async function mount(){
    if(m)return;
    const sound={measure:()=>-1,musicMode,get akyuAvailable(){return !!audio?.akyuAvailable;}};
    for(const method of ['bank','song','select','action','sound','focus'])sound[method]=(...args)=>audio?.[method](...args);
    m=await factory({canvas,eaglerAudio:sound,eaglerError:console.error});
    if(mp&&!options.replayViewer){
        m.FS.mkdirTree('/savesth04/replay');
        store=null;
    }else{
        store=createStore(m,mp?2:1,decode);
        await store.initialize();
    }
}
async function prepare(){
    await mount();
    if(m.eaglerFontCells)return;
    if(mp){
        const display=await roomDisplayConfig(m);
        if(display)m.FS.writeFile('/tmp/th04-display.cfg',display);
    }
    m.eaglerFontCells=await fontCells(fonts);
    installAssets(m,assets,mp ? undefined : SAVE_ROOT);
    if(language && language!=='ja')m.ccall('th05_language_configure',null,['string','string'],[language,language]);
    if(!m._th05_initialize())throw Error('TH04 初始化失败');
    m._th05_options(options.alwaysHitbox?1:0,0);
}
let roomFiles;
async function openRoomFiles(){
    if(!roomFiles){
        const module=await factory({canvas:document.createElement('canvas')});
        roomFiles=createStore(module,2,decode);
        await roomFiles.initialize();
    }
    return roomFiles;
}
async function saveReplay(...args){
    return saveRoom(await openRoomFiles(),...args);
}
function stop(){
    active=false;cancelAnimationFrame(raf);api?.stop();api=null;input.clear();
    panelRouter=null;
    if(m?.eaglerFontCells)m._th05_shutdown();
    m=null;store=null;
    audio?.close();audio=null;
}
function exit(){stop();emit({event:'exit',code:0,status:'success'});}
function frame(now){
    try{
        const frames=api.frame(now);
        if(!active)return;
        if(!first&&frames){first=true;emit({event:'first-frame',launchSerial:serial});}
        if(!options.replayViewer)raf=requestAnimationFrame(frame);
    }catch(e){fail(e);}
}
function solo(){
    const clock=new FrameClock();
    clearSoloKeys();
    panelRouter=createPointerRouter(m,{pointer:({original})=>input.pointer(original)});
    return {frame(now){
        clock.add(now);
        while(clock.consume(m._th05_frame_seconds())){
            // Preserve edit order, including repeated taps between frames.
            for(const edit of pendingEdits){
                m._th05_key(edit.charCodeAt(0),1);
                m._th05_key(edit.charCodeAt(0),0);
            }
            pendingEdits='';
            for(const key of menuTaps)m._th05_key(key,1);
            const word=sampleInput(input);
            tick(m,[word,0,0],true,clock.credit/m._th05_frame_seconds());
            // Gameplay writes its focus bit to left Shift. Shortcuts need the held key.
            if(!!(word&64)!==leftShift)m._th05_key(160,+leftShift);
            for(const key of menuTaps)m._th05_key(key,0);
            menuTaps.clear();
            if(!m._th05_alive()){exit();return 0;}
        }
        if(clock.steps||m._th05_motion(clock.credit/m._th05_frame_seconds(),1))m._th05_present();
        return m._th05_ticks();
    },stop(){m._th05_save();store.sync();}};
}
async function preview(){
    await prepare();
    m._th05_key(90,1);
    for(let n=0;n<250&&m._th05_scene()===1;n++)m._th05_tick(0);
    m._th05_clear();
    for(let n=0;n<95;n++)m._th05_tick(0);
    tick(m,[0,0,0]);m._th05_present();
    return {presented:true};
}
async function command(msg){
    if(live(msg))return;
    switch(msg.command){
        case 'configure':case 'resources':
            if(msg.command==='configure'){
                options=msg.options??{};language=msg.language;
                musicMode=msg.music==='none'?0:options.musicSource==='akyu'?3:msg.music==='ogg'?2:-1;
                if(options.netplayDisableCheatMovement&&options.touchMovementMode==='touch-unlimited')
                    options.touchMovementMode='touch';
                globalThis.Module.eaglerOptions=options;
            }
            for(const {path,url} of msg.sharedResources??msg.resources??[])fonts.set(path,await (await fetch(url)).blob());
            return;
        case 'prepare-room':return preview();
        case 'launch':{
            first=false;serial=msg.launchSerial??0;
            emit({event:'runtime-info',renderer:'TH04 Native',architecture:'wasm',version:'th04-native/1'});
            if(options.multiplayerPreflight&&!options.netplaySpectator){
                await preview();emit({event:'first-frame',launchSerial:serial});return;
            }
            if(m)stop();
            const readTrack=musicMode===3 && typeof parent.__eaglerReadRuntimeMusicV1==='function'
                ? (id,signal)=>parent.__eaglerReadRuntimeMusicV1({game,generation,epoch,path:'/bgm/akyu/'+id+'.ogg',signal}) : null;
            audio=await createAudio({separateEffects:mp,readTrack});
            audio.setAudioLevels(...levels);
            await prepare();
            active=true;
            const params={m,options,input,canvas,emit,fail,exit,saveReplay,store,mp,audio};
            api=options.replayViewer?viewer(params):!mp?solo():options.netplaySpectator?watchRoom(params):await joinRoom(params);
            canvas.focus();raf=requestAnimationFrame(frame);return;
        }
        case 'spectator-playback':api.playback(msg);return;
        case 'playback':return api.playback(msg);
        case 'network-cancel':await api?.cancel?.();exit();return;
        case 'sync':
            if(active&&store&&m&&!mp&&!options.replayViewer){m._th05_save();await store.sync();}
            await api?.sync?.();
            return;
        case 'list':case 'read':case 'write':case 'remove':{
            if(!mp||options.replayViewer)await mount();
            const files=store??await openRoomFiles();
            if(msg.command==='list')return {files:files.list()};
            if(msg.command==='read')return {bytes:Array.from(files.read(msg.path))};
            if(msg.command==='write'){
                const bytes=new Uint8Array(msg.bytes);
                if(!mp&&/\.rpy$/i.test(msg.path)){
                    m.FS.writeFile('/tmp/check.rpy',bytes);
                    try{
                        if(!m.ccall('th04_replay_mask','number',['string'],['/tmp/check.rpy']))throw Error('TH04 录像无效');
                    }finally{m.FS.unlink('/tmp/check.rpy');}
                }
                files.write(msg.path,bytes);
            }else files.remove(msg.path);
            await files.sync();
            return {};
        }
        default:throw Error('TH04: '+msg.command);
    }
}
let queue=Promise.resolve();
addEventListener('message',e=>{
    const msg=e.data;
    if(e.source!==parent||e.origin!==location.origin||msg?.protocol!==protocol||msg.game!==game||msg.epoch!==epoch||!msg.command)return;
    queue=queue.then(async()=>{
        try{const result=await command(msg);if(msg.request)emit({request:msg.request,ok:true,...result});}
        catch(err){if(msg.request)emit({request:msg.request,ok:false,error:err.message});else fail(err);}
    });
});
addEventListener('pagehide',stop);
try{
    const data=await parent.__eaglerPrepareManagedRuntimeDataV1({game,generation,epoch});
    assets=await decodeContent(data.buffer);
    emit({event:'ready',saveRoot:mp?'/savesth04mp':'/savesth04',roomPreview:mp});
}catch(e){fail(e);}
