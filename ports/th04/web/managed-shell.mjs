import factory from './th04.mjs';
import {decodeContent,installAssets} from './data.mjs';
import {fontCells} from './font-cells.mjs';
import {createAudio} from './audio.mjs';
import {createStore} from './storage.mjs';
import {managedInput} from './managed-input.mjs';
import {createDirectInputBridge} from './direct-input-bridge.mjs';
import {joinRoom,watchRoom,tick,sampleInput} from './managed-room.mjs';

const protocol='eagler-touhou/1',game='th04',q=new URL(location.href).searchParams;
const epoch=Number(q.get('runtimeEpoch')),mp=q.get('runtimeVariant')==='multiplayer';
const canvas=document.querySelector('canvas'),fonts=new Map();
const emit=msg=>parent.postMessage({protocol,game,epoch,...msg},location.origin);
const fail=e=>{console.error(e);emit({event:'error',message:e.message,error:e.message});stop();};
let m,assets,store,audio,options={},active=false,api,raf,serial,first,music,language;
function touchScene(){
    const id=m?._th05_input_scene();
    if(id===4)return 1;
    if(id===13)return 5;
    return id===0?4:0;
}
const input=managedInput({game,epoch,active:()=>active,options:()=>options,scene:touchScene,
    onKey(code,down){
        if(active&&!mp&&down&&/^Key[A-Z]$/.test(code))m._th04_about_letter(code.charCodeAt(3));
    }
});
globalThis.__eaglerPC98Options=()=>options;
function live(msg){
    switch(msg.command){
        case 'keyboard':input.key(msg);break;
        case 'keyboard-clear':input.clearKeyboard();break;
        case 'touch-controls':input.touch(msg);break;
        case 'direct-touch':input.pointer(msg);break;
        case 'touch-cancel':input.cancelTouch();break;
        default:return false;
    }
    return true;
}
globalThis.__eaglerDirectInputBridge=createDirectInputBridge({protocol,game,epoch,origin:location.origin,ready:()=>active,dispatch:live});
async function prepare(){
    if(m)return;
    const sound={measure:()=>-1,akyuAvailable:false};
    for(const method of ['bank','song','select','action','sound','focus'])sound[method]=(...args)=>audio?.[method](...args);
    m=await factory({canvas,eaglerAudio:sound,eaglerError:console.error});
    m.eaglerFontCells=await fontCells(fonts);
    if(mp)m.FS.mkdirTree('/savesth04/replay');
    else {store=createStore(m);await store.initialize();}
    installAssets(m,assets);
    if(language && language!=='ja')m.ccall('th05_language_configure',null,['string','string'],[language,language]);
    if(!m._th05_initialize())throw Error('TH04 初始化失败');
    m._th05_options(options.alwaysHitbox?1:0,0);
}
function stop(){
    active=false;cancelAnimationFrame(raf);api?.stop();api=null;input.clear();
    m?._th05_shutdown();m=null;
    audio?.close();audio=null;
}
function exit(){stop();emit({event:'exit',code:0,status:'success'});}
function frame(now){
    try{
        const frames=api.frame(now);
        if(!active)return;
        if(!first&&frames){first=true;emit({event:'first-frame',launchSerial:serial});}
        raf=requestAnimationFrame(frame);
    }catch(e){fail(e);}
}
function solo(){
    let due=performance.now();
    return {frame(now){
        if(now>=due){
            tick(m,[sampleInput(input),0,0]);m._th05_present();
            due=Math.max(now,due+1000*m._th05_frame_seconds());
            if(!m._th05_alive()){exit();return 0;}
        }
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
                options=msg.options??{};music=msg.music;language=msg.language;
                if(options.netplayDisableCheatMovement&&options.touchMovementMode==='touch-unlimited')
                    options.touchMovementMode='touch';
                globalThis.Module={eaglerOptions:options};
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
            if(music!=='none')audio=await createAudio();
            await prepare();
            active=true;
            const params={m,options,input,canvas,emit,fail,exit};
            api=!mp?solo():options.netplaySpectator?watchRoom(params):await joinRoom(params);
            canvas.focus();raf=requestAnimationFrame(frame);return;
        }
        case 'spectator-playback':api.playback(msg);return;
        case 'network-cancel':exit();return;
        case 'sync':if(store&&m){m._th05_save();await store.sync();}return;
        case 'list':return {files:[]};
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
    const data=await parent.__eaglerPrepareManagedRuntimeDataV1({game,generation:q.get('gameGeneration'),epoch});
    assets=await decodeContent(data.buffer);
    emit({event:'ready',saveRoot:mp?'/savesth04mp':'/savesth04',roomPreview:mp});
}catch(e){fail(e);}
