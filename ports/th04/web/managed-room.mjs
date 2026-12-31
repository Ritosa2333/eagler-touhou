import {createManagedTransport} from './managed-transport.mjs';
import {Pc98RollbackCore,loadRollbackCore} from './rollback-client.mjs';
import {MAX_INPUT,packTouch,unpackTouch} from './touch-input.js';
import {ConfirmedRoomClock,createConfirmedPeerRun} from './native-coop-peers.mjs';
import {createPc98SpectatorPublisher} from './pc98-spectator-publisher.mjs';
import {createLocalSpectator} from './pc98-local-spectator.mjs';
import {createPc98SpectatorChannel} from './pc98-spectator-channel.mjs';

const roles=['host','guest','guest2'],tickMs=1000/56,roomVersion=4;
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
    applyMotion(m,masks);
    if(render)m._th05_motion(phase,0);
    if(!m._th05_tick(+render))throw Error('TH04 stopped');
    // Headless native ticks already run PostPresent.
    if(render)m._th05_post_present();
}
function applyMotion(m,masks){
    m._th04_local_input(masks[1]&127,masks[2]&127);
    for(let seat=0;seat<masks.length;seat++){
        const word=masks[seat],t=unpackTouch(word);
        m._th04_touch(seat,t.x,t.y,+t.active,t.begin?1:0,+t.unlimited,(word>>6)&1);
    }
}
function drawRoom(m,phase,sameFrame=false){
    m._th05_motion(phase,0);
    if(!m._th04_coop_draw(+sameFrame))throw Error('TH04 draw failed');
}
export function roomTick(m,row,render=true){
    m._th04_input_age(...row.map(word=>Math.floor(word/ageUnit)));
    applyMotion(m,row);
    // Only the synchronized row drives the native stage. Never poll the
    // local keyboard or gamepad a second time while replaying remote input.
    const keys=(row[0]&127)|((row[0]&384)<<5)|(((row[0]|row[1]|row[2])&512)>>2);
    if(!m._th04_coop_step(keys))throw Error('TH04 stopped');
    if(render)drawRoom(m,1);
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
    if(h.game!=='04'||(h.version!==3&&h.version!==roomVersion)||h.tickMs!==tickMs||!h.spectatorInputOnly||![2,3].includes(h.players)||
       !Array.isArray(r)||r.length!==9||r[0]!==h.players||r.some((v,i)=>!Number.isInteger(v)||v<0||v>[3,4,5,2,2,0xffffffff,3,3,3][i]))
        throw Error('TH04 房间规则无效');
}
export function playbackRules({rules,version}){
    return [...rules,version];
}
export function validateRow(row,h){
    if(!Array.isArray(row)||row.length!==3||row.some((v,i)=>!validInput(v)||(i>=h.players&&v)))throw Error('TH04 输入无效');
}
export function start(m,rules,seat){
    const [count,difficulty,spares,bombs,challenge,seed,one,two,three,version=roomVersion]=rules;
    m._th04_local_players(count);
    m._th04_view(seat,0);
    m._th04_coop_rules(spares,bombs,challenge);
    if(!m._th04_launch_room(difficulty,seed,one,two,three,+(version===3)))throw Error('TH04 开局失败');
}
export function predictedWorld(m,count,seat){
    const remotes=Array.from({length:count},(_,i)=>({i,x:-1,y:-1,image:0})).filter(p=>p.i!==seat);
    const output=m.eaglerAudio,pending=new Map();
    const capture={measure:()=>-1,akyuAvailable:output.akyuAvailable};
    let recording;
    for(const method of ['bank','song','select','action','sound','focus']){
        capture[method]=(...args)=>recording.push([method,args]);
    }
    return {
        headlessReplay:true,
        canPredict:()=>!!m._th04_can_predict(),
        restore(frame){
            if(!m._th04_coop_restore(frame))throw Error('TH04 回滚快照已过期');
            for(const at of pending.keys())if(at>=frame)pending.delete(at);
        },
        step(frame,row,speculative){
            if(speculative){
                m._th04_coop_save(frame);
                recording=[];
                m.eaglerAudio=capture;
                try{roomTick(m,row,false);}
                finally{m.eaglerAudio=output;}
                if(recording.length)pending.set(frame,recording);
            }else roomTick(m,row,false);
            return m._th05_scene()!==4;
        },
        confirm(frame){
            const events=pending.get(frame);
            if(!events)return;
            pending.delete(frame);
            for(const [method,args] of events)output[method](...args);
        },
        draw(phase,sameFrame=false){
            for(const p of remotes){
                if(!sameFrame){
                    p.x=m._th04_local_state(p.i,19);
                    p.y=m._th04_local_state(p.i,20);
                    p.image=m._th04_local_state(p.i,21);
                }
                m._th04_track_remote(p.i,p.x,p.y,p.image);
            }
            drawRoom(m,phase,sameFrame);
        },
        hash:()=>m._th04_coop_hash()>>>0
    };
}
export async function joinRoom({m,options,input,emit,fail,exit,saveReplay}){
    const rules=rulesFor(options),count=rules[0],seat=options.netplayPlayer;
    const header={game:'04',players:count,version:roomVersion,spectatorInputOnly:true,tickMs,rules};
    validateHeader(header);
    start(m,rules,seat);
    const limit=options.netplayAdonisMode===0?options.netplayPredictionLimit:0;
    if(!Number.isInteger(limit)||limit<0||limit>6)throw Error('无效的回滚帧数');
    const delay=limit?0:3,clock=new ConfirmedRoomClock(tickMs,{adaptive:!limit}),rows=[];
    const rollback=limit?{limit,core:new Pc98RollbackCore(await loadRollbackCore(),{
        players:count,slot:seat,limit,held:0x6f,directions:15,directionFrames:2
    })}:null;
    const transport=createManagedTransport(options,roles,fail,'TH04');
    const status=globalThis.__th04PeerTransport=transport.status;
    const url=new URL(options.netplayUrl);
    const limited=!!options.netplayDisableCheatMovement;
    const identity=['th04/8',...['room','run','runtimeGeneration'].map(k=>url.searchParams.get(k)),rules,limited];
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
    const world=predictedWorld(m,count,seat);
    const peer=createConfirmedPeerRun({count,seat,delay,identity,transport,fail,
        validateInput:word=>validInput(word)&&!(limited&&unpackTouch(word).unlimited),
        sample:age=>age*ageUnit+sampleInput(input),
        rollback,world,
        onInput(){
            if(document.hidden||clock.stepDue>=tickMs)advance();
        },
        checkpoint(frame){checkedFrame=Math.max(checkedFrame,frame);},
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
    let displayedFrame=0,displayedCorrections=0,previousRefresh,poll;
    function advance(){
        if(!peer.ready||ended)return;
        clock.frame(performance.now(),peer);
        if(peer.finished){
            ended=true;
            clearInterval(poll);
            publisher?.kick();
            void finish().catch(fail);
        }
    }
    peer.start();
    // As in TH02, network input and the simulation keep moving between paints.
    poll=setInterval(advance,8);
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
            if(previousRefresh!==undefined)refreshMs+=(now-previousRefresh-refreshMs)/8;
            previousRefresh=now;
            advance();
            if(ended)return peer.frame;
            const smooth=refreshMs<tickMs*.75;
            const sameFrame=displayedFrame===peer.frame;
            if(!sameFrame||displayedCorrections!==peer.corrections){
                world.draw(smooth?clock.stepDue/tickMs:1,sameFrame);
                m._th05_present();
                displayedFrame=peer.frame;
                displayedCorrections=peer.corrections;
            }else if(smooth&&displayedFrame&&m._th05_motion(clock.stepDue/tickMs,1))m._th05_present();
            Object.assign(globalThis,{__eaglerNetplayLanActive:true,__eaglerNetplayLanFrame:peer.frame,
                __eaglerNetplayLanConfirmed:peer.confirmedFrame,__eaglerNetplayInputDelayFrames:inputDelay()});
            return peer.frame;
        },
        sync:save,
        cancel:save,
        stop(){clearInterval(poll);publisher?.stop();peer.close();delete globalThis.__th04PeerTransport;}
    };
}

export function watchRoom({m,options,canvas,emit,fail}){
    const run='pc98_04_'+new URL(options.netplayUrl).searchParams.get('run');
    let revision=0,pendingPresentation;
    const viewer=createLocalSpectator({game:'04',options,smoothPresentation:true,stable:JSON.stringify,
        validateHeader,validateRow,onError:fail,
        channelFactory(){
            const channel=createPc98SpectatorChannel(options,fail);
            globalThis.__th04PeerTransport={peers:new Map(),get relay(){return channel.relay;}};
            return channel;
        },
        async createReplica(header,{onFrame}){
            start(m,playbackRules(header),-1);
            let frame=0;
            return {get frame(){return frame;},advance(row){
                roomTick(m,row);
                ++frame;
                pendingPresentation=this;
            },present(){
                if(frame===0){
                    if(!viewer.following&&viewer.target>0){pendingPresentation=this;return;}
                    m._th05_draw();
                }
                pendingPresentation=null;
                m._th05_present();
                onFrame(canvas);
            },stop(){pendingPresentation=null;}};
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
        if(!viewer.seeking||viewer.target===viewer.frame)pendingPresentation?.present();
        report();
    },stop(){clearInterval(timer);viewer.stop();delete globalThis.__th04PeerTransport;}};
}
