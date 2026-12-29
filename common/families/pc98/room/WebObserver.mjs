import {roomHeader} from './pc98-web-room.mjs';
import {loadRollbackCore,instantiateRollback} from './pc98-rollback-client.mjs';
import {createLocalSpectator} from './pc98-local-spectator.mjs';
import {createPc98SpectatorChannel} from './pc98-spectator-channel.mjs';

// A late viewer replays confirmed input only. Bind every slice to this run's
// native rules before accepting its rows or constructing a game instance.
export function createObserver({title,tickMs,emit,valid,createReplica,audioState}){
    let viewer,channel,run,timer,revision=0;
    const game='0'+title,key='__th'+game+'PeerTransport';
    const status={peers:new Map(),get relay(){return channel?.relay;}};
    const muted=()=>!viewer||viewer.paused||!viewer.following||viewer.catching||viewer.seeking;
    function report(){
        emit({event:'runtime-info',spectatorPlayback:{version:1,run,revision:++revision,min:viewer.min,
            position:viewer.frame,received:viewer.received,edge:viewer.received,target:viewer.target,
            paused:viewer.paused,seeking:viewer.seeking,following:viewer.following,ended:viewer.ended,nodes:viewer.nodes}});
    }
    function stop(){
        clearInterval(timer);viewer?.stop();viewer=null;
        if(globalThis[key]===status)delete globalThis[key];
        emit({event:'runtime-info',spectatorPlayback:null});
    }
    return {
        async start(args){
            const {options}=args;
            const expected=roomHeader(instantiateRollback(await loadRollbackCore()),title,options);
            run='pc98_'+game+'_'+new URL(options.netplayUrl).searchParams.get('run');
            const onError=error=>{stop();emit({event:'error',message:error.message});};
            viewer=createLocalSpectator({game,options,smoothPresentation:true,stable:JSON.stringify,
                validateHeader(header){
                    verifyHeader(header,expected,tickMs);
                },
                validateRow(row){
                    if(!Array.isArray(row)||row.length!==expected.players||!row.every(valid))throw Error('观战输入无效');
                },
                channelFactory(){channel=createPc98SpectatorChannel(options,onError);globalThis[key]=status;return channel;},
                createReplica:(header,events)=>createReplica(header,{...events,...args,muted}),onError});
            timer=setInterval(report,200);
        },
        health(){return {frames:viewer?.frames??0,gameFrame:viewer?.frame??0,audio:{state:audioState?.(muted())??'suspended'}};},
        playback(message){
            if(message.run!==run||!viewer)throw Error('观战对局已改变');
            if(message.action==='pause')viewer.pause(true);
            else if(message.action==='play')viewer.pause(false);
            else if(message.action==='live')viewer.live();
            else if(message.action==='seek')viewer.seek(message.frame);
            else throw Error('观战命令无效');
            report();return {};
        },
        files:message=>globalThis.__eaglerPC98FileCommands(message),
        stop,
    };
}

export function verifyHeader(header,expected,tickMs){
    const {tickMs:tick,...wire}=header;
    if((tick!==undefined&&tick!==tickMs)||JSON.stringify(wire)!==JSON.stringify(expected))
        throw Error('观战开局规则与本局不一致');
    header.tickMs=tickMs;
}
