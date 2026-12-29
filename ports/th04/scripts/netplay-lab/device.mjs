import factory from './th04.mjs';
import {decodeContent,installAssets} from './data.mjs';
import {fontCells} from './font-cells.mjs';
import {createAudio} from './audio.mjs';
import {joinRoom,tick} from './managed-room.mjs';
import {shape} from './network.mjs';

const query=new URLSearchParams(location.search),seat=Number(query.get('seat')),run=query.get('run');
const owner='http://127.0.0.1:'+location.port;
const send=(type,value)=>parent.postMessage({type,seat,run,value},owner);
const network=shape(seat);
let m,room,audio,stopped=false,held=0,pulse=0;
function fail(error){
    stopped=true;
    send('error',String(error.message||error));
}
const state=k=>m._th04_local_state(seat,k);
const input={sample(){
    if(!seat){
        const keys=held|pulse;
        pulse=0;
        return keys;
    }
    if(state(13))return 0;
    const frame=state(12);
    const cycle=seat===1?168:220;
    const phase=frame%cycle;
    const home=seat===1?94:290;
    const target=home+Math.sin(phase*2*Math.PI/cycle)*56;
    const dx=target-state(0);
    return 32|64|(Math.abs(dx)<6?0:dx<0?4:8);
}};
let nowAt=0,confirmed=0,worst=0,lastReport=0,trail=[];
function frame(now){
    if(stopped)return;
    try{
        room.frame(now);
        if(stopped)return;
        const stats=window.__th04PeerTransport.timing();
        if(stats.confirmed!==confirmed){
            if(nowAt)worst=Math.max(worst,now-nowAt);
            nowAt=now;confirmed=stats.confirmed;
        }
        if(now-lastReport>=150){
            lastReport=now;
            trail.push([now,confirmed]);
            while(trail.length>1&&trail[1][0]<=now-1000)trail.shift();
            const [t,f]=trail[0];
            const fps=now-t<500?null:Math.round((confirmed-f)*1000/(now-t));
            send('stats',{...stats,...network.stats(),fps,gap:Math.round(Math.max(worst,nowAt?now-nowAt:0)),
                x:state(0),y:state(1),dialogue:state(13)});
        }
        requestAnimationFrame(frame);
    }catch(e){fail(e);}
}
// Preview initializes the effect bank before the first user gesture.
let effectBank;
const sound={measure:()=>-1,akyuAvailable:false,bank(bytes){effectBank=bytes;}};
for(const key of ['song','select','action','sound','focus'])sound[key]=(...args)=>audio?.[key](...args);
async function start(config){
    network.configure(config);
    if(!seat){
        audio=await createAudio({separateEffects:true});
        audio.bank(effectBank);
    }
    const options={netplayPlayerCount:3,netplayPlayer:seat,netplaySeed:17904,netplayDifficulty:1,
        netplayAdonisMode:0,netplayPredictionLimit:6,
        netplayLoadouts:[{character:0,shot:0},{character:1,shot:0},{character:0,shot:1}],
        netplayUrl:'ws://'+location.host+'/?room=th04mp-lab&run='+run+'&member=p'+seat+'&runtimeGeneration=1'};
    room=await joinRoom({m,options,input,fail,exit(){stopped=true;send('end');}});
    requestAnimationFrame(frame);
}
addEventListener('message',event=>{
    if(event.source!==parent||event.origin!==owner)return;
    const {type,value}=event.data;
    if(type==='start')start(value).catch(fail);
    if(type==='key'){held=value.mask;pulse|=value.tap;}
    if(type==='config'){network.configure(value);worst=0;}
    if(type==='cut')network.cut(value);
    if(type==='reset')worst=0;
});
addEventListener('pagehide',()=>{stopped=true;room?.stop();audio?.close();});
try{
    const canvas=document.querySelector('canvas');
    m=await factory({canvas,eaglerAudio:sound,eaglerError:e=>{console.error(e);fail(e);}});
    m.eaglerFontCells=await fontCells();
    m.FS.mkdirTree('/savesth04/replay');
    installAssets(m,await decodeContent(await (await fetch('/th04.data')).arrayBuffer()));
    if(!m._th05_initialize())throw Error('TH04 初始化失败');
    m._th04_local_players(3);m._th04_view(seat,0);m._th04_coop_rules(2,3,0);
    if(!m._th04_launch_room(1,17904,0,2,1,0))throw Error('TH04 预览失败');
    for(let n=0;n<211;n++)m._th05_tick(0);
    tick(m,[0,0,0]);m._th05_present();
    send('ready');
}catch(e){fail(e);}
