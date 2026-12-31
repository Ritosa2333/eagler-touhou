import {browserBindings} from './pc98-browser-bindings.mjs';

const encoder=new TextEncoder();
const invalid=0xffffffff;
function writeText(api,text) {
    const bytes=encoder.encode(text);
    if(!bytes.length||bytes.length>=8192)throw Error('PC-98 room parameter is too long');
    new Uint8Array(api.memory.buffer,api.pc98_room_text(),bytes.length).set(bytes);
    return bytes.length;
}
function identity(api,text) {
    if(!api.pc98_room_identity(writeText(api,text)))throw Error('Invalid PC-98 room identity');
    const data=new DataView(api.memory.buffer,api.pc98_room_text(),8);
    return [data.getUint32(0,true),data.getUint32(4,true)||1];
}

// Use the same canonical header as the native peer. The trusted launcher
// supplies the prepared generation and seats. A URL flag alone cannot complete
// the session handshake with a peer using a different agreement.
export function roomHeader(api,title,options) {
    const url=new URL(options.netplayUrl),query=url.searchParams;
    const product='th0'+title+'mp',room=query.get('room'),run=query.get('run');
    const generation=query.get('runtimeGeneration');
    const count=options.netplayPlayerCount,seed=options.netplaySeed;
    if(query.get('pc98Native')!=='1'||!['ws:','wss:'].includes(url.protocol)||
        !room?.startsWith(product+'-')||!/^\d{4,8}$/.test(room.slice(product.length+1))||
        !/^[1-9]\d*$/.test(run)||Number(run)>invalid||!/^[a-f0-9]{64}$/.test(generation)||
        ![2,3].includes(count)||options.netplayLoadouts?.length!==count||
        !Number.isInteger(seed)||seed<0||seed>65535)
        throw Error('Invalid PC-98 room setup');
    const session=identity(api,product+':'+room+':'+run);
    const mode=options.netplayAdonisMode??0;
    const header={game:'0'+title,players:count,runtimeGeneration:generation,session,
        difficulty:options.netplayDifficulty,ballCount:options.netplayBallCount??2,
        loadouts:[0,1,2].map(i=>options.netplayLoadouts[i]?.shot??0),seed,mode,
        delay:mode===1?(options.netplayInputDelay??0):0,
        focus:!(options.netplayDisableFocus??(title===3)),rapidFire:options.netplayRapidFire!==false,
        hitboxes:!!options.netplayShowHitboxes,restrictSpeed:!!options.netplayDisableCheatMovement,
        challenge:!!options.netplayChallengeMode,keepBullets:!!options.netplayChallengeKeepBullets,
        spares:options.netplayInitialSpares??2,bombs:options.netplayInitialBombs??(title===2?3:2),
        spectatorInputOnly:true};
    return Object.fromEntries(Object.keys(header).sort().map(key=>[key,header[key]]));
}

// Only a launch from a host with an exit prompt may opt into waiting.
// Keep the callback out of serializable game options and the peer agreement.
const launches=new WeakMap();
export function bindRoomWait(options,{netplayWaitOnInputLoss,launchSerial},emit) {
    launches.delete(options);
    if(netplayWaitOnInputLoss!==true||!Number.isSafeInteger(launchSerial)||launchSerial<1||
        options.netplaySpectator||options.multiplayerPreflight||options.replayViewer)return;
    const query=new URL(options.netplayUrl).searchParams;
    if(query.get('pc98Native')!=='1'||!query.get('roomInstance')?.trim()||!query.get('member')?.trim()||
        query.get('player')!==String(options.netplayPlayer)||query.has('spectator')||query.has('lobby'))return;
    launches.set(options,netplayInputWaiting=>emit({event:'runtime-info',launchSerial,netplayInputWaiting}));
}

export function openRoom({title,options,module,instantiate,canvas}) {
    const notify=launches.get(options);
    launches.delete(options);
    let api;
    api=instantiate(module,browserBindings({eaglerOptions:options,canvas},()=>api.memory));
    const header=roomHeader(api,title,options),abi=identity(api,JSON.stringify(header))[1];
    const seat=options.netplayPlayer;
    if(!Number.isInteger(seat)||seat<0||seat>=header.players)throw Error('Invalid PC-98 room seat');
    let room=api.pc98_room_connect(title,header.players,seat,header.seed,...header.session,abi,
        header.mode,header.delay,writeText(api,options.netplayUrl),performance.now(),notify?1:0);
    if(!room)throw Error('Cannot connect to the PC-98 room');
    let ready=false,waiting=false;
    function setWaiting(next) {
        if(waiting===next)return;
        waiting=next;
        notify?.(waiting);
    }
    return {
        header,status:globalThis.__eaglerPeerTransport,
        pump() {
            const state=api.pc98_room_pump(room,performance.now());
            if(state<0)throw Error('PC-98 peer session failed '+(-state-1));
            ready=!!(state&1);
            setWaiting(!!(state&2));
            return ready;
        },
        get ready(){return ready;},
        get frame(){return api.pc98_room_next(room)>>>0;},
        get needsInput(){return !!api.pc98_room_needs_input(room);},
        capture(value){
            if(!api.pc98_room_capture(room,value,performance.now()))throw Error('Invalid PC-98 local input');
        },
        get dirty(){const frame=api.pc98_room_correction(room)>>>0;return frame===invalid?null:frame;},
        get replaying(){return (api.pc98_room_replay_end(room)>>>0)!==invalid;},
        rewind(frame){if(!api.pc98_room_rewind(room,frame))throw Error('PC-98 rewind failed');},
        prepare(exact=false){
            const state=api.pc98_room_prepare(room,exact);
            if(state<0)throw Error('Invalid PC-98 peer input');
            if(!state)return null;
            const inputs=Array.from({length:header.players},(_,i)=>api.pc98_room_input(room,i));
            return {inputs,predicted:state===2};
        },
        commit(frame){if(!api.pc98_room_finish(room,frame))throw Error('PC-98 commit failed');},
        get confirmed(){const frame=api.pc98_room_confirmed(room)>>>0;return frame===invalid?0:frame+1;},
        discard(frame){api.pc98_room_discard(room,frame);},
        close(){
            if(!room)return;
            // Match NativeRoomTransport's orderly exit. Socket closure alone
            // also occurs during ICE recovery and does not retire the peer.
            const status=this.status;
            if(status.route==='rtc'&&!status.disconnected&&status.signal?.readyState===WebSocket.OPEN)
                try{status.sendSignal({type:'peer-disconnected'});}catch{}
            api.pc98_room_close(room);
            room=0;ready=false;setWaiting(false);
        },
    };
}

// Synchronous engines attach their own save/restore and publish hooks. The
// shared C++ session supplies the same rows and confirmation prefix as SDL.
export function connectGame({room,world,sample,confirmed,checkpoint}) {
    let settled=0,corrections=0,finished=false;
    const history=new Map();
    function publish(){
        const end=room.confirmed;
        while(settled<end){
            const row=history.get(settled);
            if(!row)throw Error('Missing PC-98 frame');
            world.confirm(settled);
            confirmed(settled,row.inputs);
            history.delete(settled);
            ++settled;
            if(row.hash!==undefined)checkpoint(settled,row.hash);
        }
        room.discard(settled);
    }
    function advance(){
        const frame=room.frame;
        const row=room.prepare();
        if(!row)return false;
        const speculative=row.predicted||frame>settled;
        if(speculative&&world.capture&&!world.capture(frame,row.inputs))return false;
        const result=world.step(frame,row.inputs,speculative,room.replaying);
        // TH03 can reach a round transition that is unsafe to predict.
        // Restore its pre-frame snapshot and retry when both inputs arrive.
        if(speculative&&result===null){
            world.restore(frame);
            return false;
        }
        finished=result;
        if(!((frame+1)%120))row.hash=world.hash();
        history.set(frame,row);
        room.commit(frame);
        publish();
        return true;
    }
    return {
        pump:()=>room.pump(),
        get ready(){return room.ready;},
        get frame(){return room.frame;},
        get confirmedFrame(){return settled;},
        get corrections(){return corrections;},
        get finished(){return finished&&settled===room.frame;},
        // Input delay is scheduled by the session. The presentation clock
        // must sample only on the current live tick, including strict mode.
        rollback:true,
        get captured(){return room.frame+(room.needsInput?0:1);},
        capture(){if(finished)return false;room.capture(sample());return true;},
        advance(){return !finished&&advance();},
        reconcile(){
            const dirty=room.dirty;
            if(dirty!==null){
                if(dirty<settled||!history.has(dirty))throw Error('Invalid PC-98 correction');
                world.restore(dirty);
                room.rewind(dirty);
                finished=false;
                ++corrections;
            }
            publish();
            while(room.replaying&&!finished)if(!advance()){
                if(world.capture)return false;
                throw Error('PC-98 correction stalled');
            }
            return true;
        },
        close(){room.close();},
    };
}
