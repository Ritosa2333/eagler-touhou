import {createManagedTransport} from './managed-transport.mjs';
import {Pc98RollbackCore,loadRollbackCore} from './rollback-client.mjs';
import {MAX_INPUT,packTouch,unpackTouch} from './touch-input.js';
import {ConfirmedRoomClock,createConfirmedPeerRun} from './native-coop-peers.mjs';
import {createPc98SpectatorPublisher} from './pc98-spectator-publisher.mjs';
import {createLocalSpectator} from './pc98-local-spectator.mjs';
import {createPc98SpectatorChannel} from './pc98-spectator-channel.mjs';

const roles=['host','guest','guest2'],tickMs=1000/56;
const keys=[38,40,37,39,88,90,160,27,13,162];
// Keep the full PC-98 touch word intact. The upper five bits carry input age.
const ageUnit=MAX_INPUT+1;
const validInput=v=>Number.isSafeInteger(v)&&v>=0&&v<32*ageUnit&&!(v&0xc00)&&
    v%ageUnit===packTouch(v&1023,unpackTouch(v));
export function sampleInput(input){
    const buttons=input.sample()|(input.dialogueFastForward?.()?512:0);
    const motion=input.motion?.();
    // The shared free stick reports full deflection as 5 px; TH04 uses 4.
    if(motion?.active&&!motion.radial&&!motion.unlimited)
        return packTouch(buttons,{...motion,x:motion.x*4/5,y:motion.y*4/5});
    return packTouch(buttons,motion);
}
export function tick(m,masks,render=true,phase=1){
    const keysForStage=masks[0]|((masks[1]|masks[2])&512);
    keys.forEach((code,i)=>m._th05_key(code,(keysForStage>>i)&1));
    m._th04_local_input(masks[1]&127,masks[2]&127);
    for(let seat=0;seat<masks.length;seat++){
        const word=masks[seat],t=unpackTouch(word);
        m._th04_touch(seat,t.x,t.y,+t.active,t.begin?1:0,+t.unlimited,(word>>6)&1);
    }
    if(render)m._th05_motion(phase,0);
    if(!m._th05_tick(+render))throw Error('TH04 stopped');
    // Headless native ticks already run PostPresent.
    if(render)m._th05_post_present();
}
export function roomTick(m,row,render=true,phase=1){
    m._th04_input_age(...row.map(word=>Math.floor(word/ageUnit)));
    tick(m,row,render,phase);
}
function rulesFor(o){
    return [o.netplayPlayerCount,o.netplayDifficulty,o.netplayInitialSpares??2,o.netplayInitialBombs??2,
        o.netplayChallengeMode?(o.netplayChallengeKeepBullets?2:1):0,o.netplaySeed>>>0,...roles.map((_,i)=>{
            const l=o.netplayLoadouts[i];
            return l?l.character*2+l.shot:0;
        })];
}
export function validateHeader(h){
    const r=h.rules;
    if(h.game!=='04'||h.version!==3||h.tickMs!==tickMs||!h.spectatorInputOnly||![2,3].includes(h.players)||
       !Array.isArray(r)||r.length!==9||r[0]!==h.players||r.some((v,i)=>!Number.isInteger(v)||v<0||v>[3,4,5,2,2,0xffffffff,3,3,3][i]))
        throw Error('TH04 房间规则无效');
}
export function validateRow(row,h){
    if(!Array.isArray(row)||row.length!==3||row.some((v,i)=>!validInput(v)||(i>=h.players&&v)))throw Error('TH04 输入无效');
}
export function start(m,rules,seat){
    const [count,difficulty,spares,bombs,challenge,seed,...styles]=rules;
    m._th04_local_players(count);
    m._th04_view(seat,0);
    m._th04_coop_rules(spares,bombs,challenge);
    if(!m._th04_launch_room(difficulty,seed,...styles))throw Error('TH04 开局失败');
}
// The native world contains pointers into its own linear memory. Keep
// checkpoints within the same WASM instance, taken between exported calls.
export function predictedWorld(m,limit,count,seat,phase){
    // Presentation survives heap restores. Only visible ticks advance it.
    const remotes=Array.from({length:count},(_,i)=>({i,x:-1,y:-1,image:0})).filter(p=>p.i!==seat);
    const stride=6,slots=Array.from({length:1+Math.ceil(limit/stride)},()=>({frame:-1}));
    const inputs=new Array(slots.length*stride);
    let base=0;
    const slotAt=frame=>slots[Math.floor((frame-base)/stride)%slots.length];
    // A texture deleted by a predicted tick is still live in older snapshots.
    // Retire it only when the checkpoint covering that deletion expires.
    function retire(slot){
        if(!slot.gpu)return;
        for(const id of slot.gpu.deleted)m._th04_release_texture(id);
        slot.gpu=null;
    }
    function checkpoint(slot){
        m.th04Gpu=slot.gpu={created:[],deleted:[],buffers:[],updated:new Set()};
    }
    // Audio lives outside the rewindable heap. Record commands, including
    // headless ticks, and release them in order only when inputs settle.
    const output=m.eaglerAudio,pending=new Map();
    let recording;
    const capture={measure:()=>-1,akyuAvailable:false};
    for(const method of ['bank','song','select','action','sound','focus']){
        capture[method]=(...args)=>{recording?.push([method,args]);};
    }
    function simulate(row,render,events){
        recording=events;
        m.eaglerAudio=capture;
        try{roomTick(m,row,render,render?phase():1);}
        finally{m.eaglerAudio=output;recording=undefined;}
    }
    return {
        headlessReplay:true,
        canPredict:()=>!!m._th04_can_predict(),
        restore(frame){
            const slot=slotAt(frame);
            if(slot.frame!==frame-(frame-base)%stride)throw Error('TH04 回滚快照已过期');
            m._th04_save_motion();
            m.HEAPU8.set(slot.bytes.subarray(0,slot.size));
            const updated=new Set(),created=new Set();
            for(const s of slots)if(s.gpu&&s.frame>=slot.frame){
                for(const id of s.gpu.buffers)m._th04_release_buffer(id);
                for(const id of s.gpu.created)created.add(id);
                for(const id of s.gpu.updated)updated.add(id);
                s.gpu=null;
            }
            for(const id of created)m._th04_release_texture(id);
            for(const id of updated)if(!created.has(id))m._th04_restore_texture(id);
            m._th04_restore_motion();
            checkpoint(slot);
            for(const at of pending.keys())if(at>=frame)pending.delete(at);
            // The prefix rebuilds the snapshot only. Its events already exist.
            for(let at=slot.frame;at<frame;at++)simulate(inputs[at%inputs.length],false);
        },
        step(frame,row,speculative,render){
            // Scene changes destroy GL resources. They run only on settled
            // inputs and start a new history on the following tick.
            if(!m._th04_can_predict()){
                slots.forEach(retire);
                m.th04Gpu=null;
                base=frame+1;
            }
            else if((frame-base)%stride===0){
                const slot=slotAt(frame);
                retire(slot);
                checkpoint(slot);
                slot.frame=frame;
                slot.size=m._th04_heap_end();
                if(!slot.bytes||slot.bytes.length<slot.size)slot.bytes=new Uint8Array(slot.size);
                slot.bytes.set(m.HEAPU8.subarray(0,slot.size));
            }
            inputs[frame%inputs.length]=row;
            if(render){
                for(const p of remotes){
                    if(m._th04_can_predict()){
                        m._th04_track_remote(p.i,p.x,p.y,p.image);
                        p.x=m._th04_local_state(p.i,19);
                        p.y=m._th04_local_state(p.i,20);
                        p.image=m._th04_local_state(p.i,21);
                    }else p.x=-1;
                }
            }
            const events=[];
            simulate(row,render,events);
            if(events.length)pending.set(frame,events);
            return m._th05_scene()!==4;
        },
        confirm(frame){
            const events=pending.get(frame);
            if(!events)return;
            pending.delete(frame);
            for(const [method,args] of events)output[method](...args);
        },
        hash:()=>m._th04_coop_hash()>>>0
    };
}
export async function joinRoom({m,options,input,emit,fail,exit,saveReplay}){
    const rules=rulesFor(options),count=rules[0],seat=options.netplayPlayer;
    const header={game:'04',players:count,version:3,spectatorInputOnly:true,tickMs,rules};
    validateHeader(header);
    start(m,rules,seat);
    const limit=options.netplayAdonisMode===0?options.netplayPredictionLimit:0;
    if(!Number.isInteger(limit)||limit<0||limit>12)throw Error('无效的回滚帧数');
    const delay=limit?0:3,clock=new ConfirmedRoomClock(tickMs,{adaptive:true}),rows=[];
    const rollback=limit?{limit,core:new Pc98RollbackCore(await loadRollbackCore(),{
        // Expiring held movement before the prediction window ends forces
        // a full heap restore on every packet during continuous movement.
        players:count,slot:seat,limit,held:0x6f,directions:15,directionFrames:limit
    })}:null;
    const transport=createManagedTransport(options,roles,fail,'TH04');
    const status=globalThis.__th04PeerTransport=transport.status;
    const url=new URL(options.netplayUrl);
    const limited=!!options.netplayDisableCheatMovement;
    const identity=['th04/7',...['room','run','runtimeGeneration'].map(k=>url.searchParams.get(k)),rules,limited];
    let checkedFrame=0,ended=false,saving=Promise.resolve(),savedFrames=0,path,ending=false,due=0;
    const starts=[0],firstStage=m._th04_stage_index();
    function save(){
        if(!saveReplay||savedFrames===rows.length)return saving;
        savedFrames=rows.length;
        const hash=peer.finished?m._th04_coop_hash()>>>0:undefined;
        const snapshot=rows.slice(),stages=starts.slice();
        saving=saving.then(async()=>{
            path=await saveReplay(header,snapshot,stages,hash,path);
        }).catch(error=>{
            savedFrames=0;
            emit({event:'runtime-info',replaySaveError:error.message});
        });
        return saving;
    }
    async function finish(){
        const saved=save();
        await publisher?.seal();
        await transport.finish();
        peer.close();
        await saved;
        input.clear();
        ending=m._th05_scene()===5||m._th05_scene()===7;
        if(!ending)exit();
    }
    const tape={get length(){return rows.length;},slice:(a,b)=>rows.slice(a,b),get end(){return ended;}};
    const publisher=seat===0?createPc98SpectatorPublisher(header,tape,()=>status.relay,fail):null;
    // Leave 60 Hz rooms on the current frame. Interpolate only when the
    // display routinely has spare refreshes between two logic ticks.
    let refreshMs=tickMs;
    const phase=()=>refreshMs<tickMs*.75 ? clock.stepDue/tickMs-1 : 1;
    const peer=createConfirmedPeerRun({count,seat,delay,identity,transport,fail,
        validateInput:word=>validInput(word)&&!(limited&&unpackTouch(word).unlimited),
        sample:age=>age*ageUnit+sampleInput(input),
        rollback,world:rollback?predictedWorld(m,limit,count,seat,phase):{
            step(frame,row,speculative,render){
                roomTick(m,row,render,phase());
                return m._th05_scene()!==4;
            },
            hash:()=>m._th04_coop_hash()>>>0
        },
        checkpoint(frame){checkedFrame=frame;},
        confirmed(frame,row){
            // A stage transition only executes once all previous inputs are confirmed.
            if(frame && m._th04_stage_index()>=firstStage+starts.length)starts.push(frame);
            rows.push(row);
            publisher?.kick();
            if(rows.length===120||rows.length%1680===0)void save();
        }
    });
    const inputDelay=()=>delay+peer.captured-peer.frame;
    status.timing=()=>({frame:peer.frame,confirmed:peer.confirmedFrame,checkedFrame,waits:clock.waits,catchups:clock.catchups,
        playoutLead:rollback?peer.frame-peer.confirmedFrame:clock.playoutLead,inputDelay:inputDelay(),corrections:peer.corrections,
        x:m._th04_local_state(seat,0),y:m._th04_local_state(seat,1),
        death:roles.slice(0,count).map((_,i)=>m._th04_local_state(i,5)),
        lives:roles.slice(0,count).map((_,i)=>m._th04_local_state(i,6)),
        stageFrame:m._th04_local_state(0,12),bombs:roles.slice(0,count).map((_,i)=>m._th04_local_state(i,3))});
    let canRedraw=false;
    peer.start();
    return {
        frame(now){
            if(ended){
                if(ending&&now>=due){
                    due=Math.max(now,due+tickMs);
                    tick(m,[sampleInput(input),0,0]);
                    m._th05_present();
                    if(!m._th05_alive()||![5,7].includes(m._th05_scene()))exit();
                }
                return peer.frame;
            }
            if(!peer.ready)return 0;
            const old=peer.frame,corrections=peer.corrections;
            if(clock.last!==undefined)refreshMs+=(now-clock.last-refreshMs)/8;
            clock.frame(now,peer);
            // A headless correction restores heap state but does not rebuild the GPU batches.
            if(peer.corrections!==corrections)canRedraw=false;
            if(peer.frame!==old){
                m._th05_present();
                canRedraw=refreshMs<tickMs*.75 && !!m._th04_can_predict();
            }else if(canRedraw&&m._th05_motion(clock.stepDue/tickMs,1))m._th05_present();
            if(peer.finished){ended=true;publisher?.kick();void finish().catch(fail);}
            Object.assign(globalThis,{__eaglerNetplayLanActive:true,__eaglerNetplayLanFrame:peer.frame,
                __eaglerNetplayLanConfirmed:peer.confirmedFrame,__eaglerNetplayInputDelayFrames:inputDelay()});
            return peer.frame;
        },
        sync:save,
        cancel:save,
        stop(){publisher?.stop();peer.close();delete globalThis.__th04PeerTransport;}
    };
}

export function watchRoom({m,options,canvas,emit,fail}){
    const run='pc98_04_'+new URL(options.netplayUrl).searchParams.get('run');
    let revision=0;
    const viewer=createLocalSpectator({game:'04',options,smoothPresentation:true,stable:JSON.stringify,
        validateHeader,validateRow,onError:fail,
        channelFactory(){
            const channel=createPc98SpectatorChannel(options,fail);
            globalThis.__th04PeerTransport={peers:new Map(),get relay(){return channel.relay;}};
            return channel;
        },
        async createReplica(header,{onFrame}){
            start(m,header.rules,-1);
            let frame=0;
            return {get frame(){return frame;},advance(row){
                roomTick(m,row);
                ++frame;
            },present(){m._th05_present();onFrame(canvas);},stop(){}};
        }
    });
    function report(){
        emit({event:'runtime-info',spectatorPlayback:{version:1,run,revision:++revision,min:viewer.min,tickMs,
            position:viewer.frame,received:viewer.received,edge:viewer.received,target:viewer.target,
            paused:viewer.paused,seeking:viewer.seeking,following:viewer.following,ended:viewer.ended,nodes:viewer.nodes}});
    }
    const timer=setInterval(report,200);
    return {frame:()=>viewer.frames,playback({action,frame}){
        if(action==='live')viewer.live();
        else if(action==='seek')viewer.seek(frame);
        else viewer.pause(action==='pause');
        report();
    },stop(){clearInterval(timer);viewer.stop();delete globalThis.__th04PeerTransport;}};
}
