import {playFull} from './native/full.mjs';
import {PC98_INITIAL_STOCK,defaultPc98Bombs} from './pc98-initial-stock.mjs';
import {createManagedTransport} from './native/network/managed-transport.mjs';
import {ConfirmedRoomClock,createConfirmedPeerRun} from './native-coop-peers.mjs';
import {decodeReplay,encodeReplay,tickMs,validateHeader,validateRow} from './coop-replay.mjs';
import {createLocalReplay} from './local-replay.mjs';
import {Pc98RollbackCore,loadRollbackCore} from './rollback-client.mjs';
import {packTouch} from './touch-input.js';
import {nativeSettings,nativeLanguage,nativeMusic} from './native-settings.mjs';
import {createPc98SpectatorPublisher} from './pc98-spectator-publisher.mjs';
import {createLocalSpectator} from './pc98-local-spectator.mjs';
import {createPc98SpectatorChannel} from './pc98-spectator-channel.mjs';

const roles=['host','guest','guest2'];
const own=(value,min,max)=>Number.isInteger(value)&&value>=min&&value<=max;
function roomCanvas(host){
    const canvas=document.createElement('canvas');canvas.width=640;canvas.height=400;canvas.tabIndex=0;
    host.append(canvas);return canvas;
}
const roomRules=(options,language)=>[
    options.netplayPlayerCount,options.netplayDifficulty===4?5:0,Math.min(options.netplayDifficulty,3),
    options.netplayInitialSpares??PC98_INITIAL_STOCK.spares,options.netplayInitialBombs??defaultPc98Bombs('th02mp',options.netplayDifficulty),
    ...roles.map((_,i)=>options.netplayLoadouts[i]?.shot??0),
    options.netplaySeed>>>0,(options.netplayDisableFocus?0:1)|(options.netplayRapidFire===false?0:2)|
        (options.netplayDisableCheatMovement?4:0)|(options.netplayChallengeMode?8:0)|
        (options.netplayChallengeKeepBullets?16:0),nativeLanguage(language),
];

export function createNativeRoomPreview(host){
    let current;
    function stop(){current?.player?.stop();current?.canvas.remove();current=null;}
    return {stop,prepare(language){
        if(current)return current.task;
        const run=current={canvas:roomCanvas(host)};
        return run.task=(async()=>{
            const player=await playFull(run.canvas,undefined,{hosted:true,manualFrames:true,titleLanguage:nativeLanguage(language)});
            if(current!==run){player.stop();throw Error('标题预览已取消');}
            run.player=player;
            return {presented:true};
        })().catch(error=>{if(current===run)stop();throw error;});
    }};
}

export function createNativeRoom({input,emit,audioLevels,files}){
    let player,peer,transport,publisher,canvas,keys,delay,closed=true,ending=false,save;
    function disconnect(){
        publisher?.stop();peer?.close();
        if(globalThis.__th02PeerTransport===transport?.status)delete globalThis.__th02PeerTransport;
    }
    function stop(){
        closed=true;keys?.abort();disconnect();player?.stop();canvas?.remove();
    }
    function exit(){if(!closed){stop();emit({event:'exit',code:0});}}
    function fail(error){if(!closed){stop();emit({event:'error',message:error.message});}}
    return {
        async start({options,music,language}){
            closed=false;
            const rules=roomRules(options,language),count=rules[0],seat=options.netplayPlayer;
            const limit=options.netplayAdonisMode===0?options.netplayPredictionLimit:0;
            if(!own(limit,0,6))throw Error('无效的回滚帧数');
            delay=limit?0:3;
            const module=limit?await loadRollbackCore():null;
            if(closed)return;
            const clock=new ConfirmedRoomClock(tickMs),rows=[],starts=[0];
            const header={game:'02',players:count,version:3,spectatorInputOnly:true,tickMs,rules};
            let ended=false,checkedFrame=0,stage=rules[1],buttons=0,saving;
            save=()=>{
                if(!rows.length)return;
                return saving??=(async()=>{
                    const data=encodeReplay(header,rows,starts,peer.finished?player.confirmed.hash():undefined);
                    await (await files()).save(data);
                })().catch(error=>emit({event:'runtime-info',replaySaveError:error.message}));
            };
            async function finish(){
                const saved=save();
                await publisher?.seal();
                if(closed)return;
                await transport.finish();
                disconnect();
                await saved;
                if(closed)return;
                input.clear();
                ending=player.confirmed.ending();
                if(!ending)exit();
            }
            function advance(){
                if(!peer?.ready||ended)return;
                clock.frame(performance.now(),peer);
                if(peer.finished){
                    ended=true;publisher?.kick();
                    void finish().catch(fail);
                }
            }
            canvas=roomCanvas(document.querySelector('#game'));
            player=await playFull(canvas,undefined,{
                hosted:true,audioLevels,settings:nativeSettings({options,music,language}),confirmedCoop:{rules,seat,music:nativeMusic(music,options)},
                onExit:exit,
                onFocusLost(){buttons=0;},
                beforeFrame(host){
                    if(ending){
                        const next=host.focused()?input.sample({keyboard:false}):0;
                        for(const [mask,code] of [[32,'KeyZ'],[16,'KeyX'],[256,'Enter']]){
                            if((next^buttons)&mask)host.key(code,!!(next&mask));
                        }
                        buttons=next;
                        return;
                    }
                    advance();
                },
            });
            if(closed){player.stop();return;}
            transport=createManagedTransport(options,roles,fail,'TH02');
            const status=globalThis.__th02PeerTransport=transport.status;
            const url=new URL(options.netplayUrl);
            const identity=[url.searchParams.get('room'),url.searchParams.get('run'),url.searchParams.get('runtimeGeneration'),rules.slice(0,-1)];
            if(seat===0){
                const tape={get length(){return rows.length;},slice:(a,b)=>rows.slice(a,b),get end(){return ended;}};
                publisher=createPc98SpectatorPublisher(header,tape,()=>status.relay,fail);
            }
            const rollback=limit?{limit,core:new Pc98RollbackCore(module,{
                players:count,slot:seat,limit,held:0x41f,directions:15,directionFrames:2,
            })}:null;
            peer=createConfirmedPeerRun({count,seat,delay,identity,transport,world:player.confirmed,rollback,fail,
                // Background timers can run at 1 Hz. Incoming rows still wake
                // the room clock; elapsed time, not packet count, drives ticks.
                onInput(){
                    if(document.hidden||clock.stepDue>=tickMs)advance();
                },
                sample(){
                    const bits=input.sample();
                    const buttons=(bits&15)|((bits&16)<<1)|((bits&32)>>1)|((bits&64)<<4)|((bits&128)>>1)|((bits&256)>>1);
                    return packTouch(buttons,options.touchEnabled?input.motion():undefined);
                },
                checkpoint(frame){checkedFrame=Math.max(checkedFrame,frame);},
                confirmed(frame,masks){
                    if(stage!==rules[1]+starts.length-1)starts.push(frame);
                    rows.push(masks);
                    stage=player.confirmed.stage();
                    publisher?.kick();
                },
            });
            status.timing=()=>({frame:peer.frame,confirmed:peer.confirmedFrame,corrections:peer.corrections,checkedFrame,playoutLead:clock.playoutLead,waits:clock.waits,catchups:clock.catchups});
            keys=new AbortController();
            for(const target of [window,parent])target.addEventListener('keydown',player.unlock,{capture:true,signal:keys.signal});
            canvas.focus();player.unlock();peer.start();
        },
        key(code,down,event){if(ending)player.key(code,down,event);},
        async cancel(){stop();await save?.();},
        inputScene:()=>player?.inputScene()??0,
        unlock:()=>player?.unlock(),
        setAudioLevels:(music,effects)=>player?.setAudioLevels(music,effects),
        health(){
            const h=player?.health()??{frames:0,gameFrame:0,audio:{state:'loading'}};
            const running=!!peer?.ready,frame=peer?.frame??0;
            Object.assign(globalThis,{__eaglerNetplayLanActive:running,__eaglerNetplayLanFrame:frame,
                __eaglerNetplayLanConfirmed:peer?.confirmedFrame??0,__eaglerNetplayInputDelayFrames:delay});
            return {...h,frames:running||ending?h.frames:0};
        },
        stop,
    };
}

export function createNativeReplay({files,preview,emit,audioLevels}){
    let player,canvas,config,record,frame,startStage,bootstrapTarget;
    const gestures=new AbortController();
    const unlock=()=>player?.unlock();
    const read=async path=>decodeReplay((await files()).read(path));
    const playback=createLocalReplay({
        inspect:async path=>(await read(path)).description,
        stopLoop(){preview.stop();player?.stop();},
        async open(path,stage){
            record=await read(path);
            frame=0;startStage=stage;
            bootstrapTarget=record.starts[stage-record.rules[1]];
            canvas??=roomCanvas(document.querySelector('#game'));
            const {options,music,language}=config;
            player=await playFull(canvas,undefined,{hosted:true,manualFrames:true,audioLevels,settings:nativeSettings(config),
                confirmedCoop:{rules:[...record.rules.slice(0,-1),nativeLanguage(language)],seat:-1,music:nativeMusic(music,options)}});
            player.unlock();
        },
        // The shared playback clock counts 60 ticks per second.
        raf:callback=>requestAnimationFrame(time=>callback(time*1000/(60*tickMs))),
        state:()=>({frame,total:record.frames,stage:player.confirmed.stage(),startStage,bootstrapTarget,ended:frame===record.frames}),
        step(render){
            const finished=player.confirmed.step(frame,record.row(frame));
            frame++;
            if(finished&&frame!==record.frames||frame===record.frames&&record.hash!==undefined&&
                (!finished||player.confirmed.hash()!==record.hash))throw Error('录像与本局结果不一致');
            if(render)player.present();
        },
        present:()=>player.present(),
        deferPresentation:()=>true,
        audioState:state=>player?.pausePlayback(state.paused||state.hidden||state.seeking||state.ended),
        onState:playback=>emit({event:'runtime-info',playback}),
        onError:error=>emit({event:'error',message:error.message}),
    });
    return {
        async start(settings){
            config=settings;
            for(const target of [window,parent])for(const type of ['click','keydown'])
                target.addEventListener(type,unlock,{capture:true,signal:gestures.signal});
            await preview.prepare(settings.language);
        },
        playback:playback.command,
        health:()=>player?.health()??{frames:1,gameFrame:0,audio:{state:'suspended'}},
        setAudioLevels:(music,effects)=>player?.setAudioLevels(music,effects),
        unlock,
        stop(){gestures.abort();playback.close();preview.stop();player?.stop();canvas?.remove();},
    };
}

export function createNativeRoomSpectator(emit,audioLevels){
    let player,viewer,canvas,channel,timer,run,revision=0;
    const status={peers:new Map(),get relay(){return channel.relay;}};
    const muted=()=>viewer.paused||viewer.catching||viewer.seeking;
    function report(){
        const position=viewer.frame,received=viewer.received;
        player?.pausePlayback(muted());
        emit({event:'runtime-info',spectatorPlayback:{version:1,run,revision:++revision,min:viewer.min,position,received,tickMs,
            edge:received,target:viewer.target,paused:viewer.paused,seeking:viewer.seeking,following:viewer.following,ended:viewer.ended,nodes:viewer.nodes}});
    }
    function stop(){
        clearInterval(timer);viewer?.stop();viewer=null;canvas?.remove();
        if(globalThis.__th02PeerTransport===status)delete globalThis.__th02PeerTransport;
        emit({event:'runtime-info',spectatorPlayback:null});
    }
    return {
        async start({options,music,language}){
            run='pc98_02_'+new URL(options.netplayUrl).searchParams.get('run');
            canvas=roomCanvas(document.querySelector('#game'));
            const onError=error=>{stop();emit({event:'error',message:error.message});};
            viewer=createLocalSpectator({game:'02',options,smoothPresentation:true,bufferedLive:true,stable:JSON.stringify,validateHeader,
                validateRow,
                channelFactory(){channel=createPc98SpectatorChannel(options,onError);globalThis.__th02PeerTransport=status;return channel;},
                async createReplica(header,{onFrame}){
                    const instance=await playFull(canvas,undefined,{hosted:true,manualFrames:true,audioLevels,
                        confirmedCoop:{rules:[...header.rules.slice(0,-1),nativeLanguage(language)],seat:-1,music:nativeMusic(music,options)}});
                    player=instance;instance.pausePlayback(muted());
                    const gestures=new AbortController();
                    for(const target of [window,parent])for(const name of ['click','keydown'])target.addEventListener(name,instance.unlock,{capture:true,signal:gestures.signal});
                    let frame=0;
                    return {get frame(){return frame;},advance(row){instance.pausePlayback(muted());instance.confirmed.step(frame++,row);},
                        present(){instance.present();onFrame(canvas);},stop(){gestures.abort();instance.stop();if(player===instance)player=null;}};
                },onError});
            timer=setInterval(report,200);
        },
        health(){return {frames:viewer?.frames??0,gameFrame:viewer?.frames??0,audio:player?.health().audio??{state:'loading'}};},
        setAudioLevels:(music,effects)=>player?.setAudioLevels(music,effects),
        playback(message){
            if(message.run!==run)throw Error('观战对局已改变');
            if(message.action==='pause')viewer.pause(true);
            else if(message.action==='play')viewer.pause(false);
            else if(message.action==='live')viewer.live();
            else if(message.action==='seek')viewer.seek(message.frame);
            else throw Error('观战命令无效');
            report();return {};
        },
        stop,
    };
}
