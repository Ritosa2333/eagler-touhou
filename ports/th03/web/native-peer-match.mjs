import {connectGame,openRoom} from './pc98-web-room.mjs';
import {instantiateRollback} from './pc98-rollback-client.mjs';
import {createPc98SpectatorPublisher} from './pc98-spectator-publisher.mjs';
import {createMatchInput} from './native-match-input.mjs';
import {synthesizeConfirmedAudio} from './native-confirmed-audio.mjs';

// Selection, pause and round transitions wait for both inputs. Only battle
// ticks have a semantic snapshot, including the C++ controls and compositor.
export function createPeerMatch({module,engine,seat,launch,sample,onConfirmedInput,onFrame}) {
    if(!engine._th03_classic_prepare_pair)throw Error('请更新梦时空原生对战核心');
    const room=openRoom({title:3,options:launch,module,instantiate:instantiateRollback,
        canvas:document.querySelector('#canvas')});
    const {header,status}=room;
    globalThis.__th03PeerTransport=status;
    const input=createMatchInput(engine,{focus:header.focus,restartVote:true});
    const outputs=new Map(),deferred=new Set(),rows=[];
    let publisher,running=true,checkedFrame=0,checkedHash=0,confirmedInput=[],battleFrame=0;
    if(!seat){
        const tape={get length(){return rows.length;},get end(){return !running;},slice:(a,b)=>rows.slice(a,b)};
        publisher=createPc98SpectatorPublisher(header,tape,()=>status.relay,
            error=>{publisher?.stop();publisher=null;rows.length=0;console.warn('观战发布：',error);},()=>[],'none');
    }
    engine._th03_classic_defer_audio();
    const scene=()=>engine._th03_classic_scene();
    const characters=()=>[engine._th03_selection_index(0),engine._th03_selection_index(1)];
    function release(frame){
        if(deferred.delete(frame))engine._th03_classic_release_visual(frame%16);
    }
    const world={
        capture(frame,values){
            if(scene()!==9||input.pause.state.owner!==null||engine._th03_classic_paused()||
                (values[0]|values[1])&(128|2048)||!engine._th03_classic_capture(frame%16))return false;
            deferred.add(frame);
            return true;
        },
        restore(frame){
            if(!deferred.has(frame)||!engine._th03_classic_restore(frame%16))throw Error('梦时空原生回滚失败');
            input.restore();
            for(const at of deferred)if(at>=frame)release(at);
            for(const at of outputs.keys())if(at>=frame)outputs.delete(at);
        },
        step(frame,values,speculative,replaying){
            const {native,menu}=input.prepare(values,frame);
            let commands; // An empty command list still advances the native mixer.
            if(native){
                engine._th03_classic_speculative(+speculative,+replaying);
                let status;
                try{status=engine._th03_classic_step_pair(...native);}
                finally{engine._th03_classic_speculative(0,0);}
                if(speculative&&(status||engine._th03_classic_boundary()||scene()!==9||engine._th03_classic_paused()))return null;
                if(status!==0)throw Error('原生对局失败：'+status);
                const at=engine._th03_classic_audio_commands();
                commands=engine.HEAPU8.slice(at,at+engine._th03_classic_audio_command_count()*4);
            }
            outputs.set(frame,{commands,inputs:values,scene:scene(),characters:characters(),
                serial:engine._th03_classic_match_serial(),winner:engine._th03_classic_match_winner(),
                restartRequested:menu.restartRequested&&menu.seat===seat});
            return false;
        },
        hash(){
            if(scene()===9)return engine._th03_semantic_state_hash()>>>0;
            const [first,second]=characters();
            return (scene()<<16|(first&255)<<8|second&255)>>>0;
        },
        confirm(frame){
            release(frame);
            const meta=outputs.get(frame);outputs.delete(frame);
            confirmedInput=meta.inputs;
            if(meta.scene===9&&(frame+1)%120===0)battleFrame=frame+1;
            onConfirmedInput(frame,meta.inputs,meta);
            onFrame(frame,synthesizeConfirmedAudio(engine,meta.commands),meta.commands);
        },
    };
    const game=connectGame({room,world,sample,
        confirmed(_frame,inputs){
            if(!publisher)return;
            if(rows.length>=216000){publisher.stop();publisher=null;rows.length=0;return;}
            rows.push(inputs);publisher.kick();
        },
        checkpoint(frame,hash){checkedFrame=frame;checkedHash=hash;}});
    status.timing=()=>({frame:game.frame,confirmed:game.confirmedFrame,corrections:game.corrections,checkedFrame,checkedHash,battleFrame});
    return {
        tick(){
            if(!running||!game.pump()||!game.reconcile())return false;
            if(room.needsInput)game.capture();
            return game.advance();
        },
        pause:input.pause,predictionLimit:header.mode===0?16:0,
        get running(){return running;},
        get frame(){return game.frame;},
        get confirmed(){return game.confirmedFrame;},
        get confirmedInput(){return confirmedInput;},
        get rollbacks(){return game.corrections;},
        get recovering(){return room.replaying;},
        stop(){
            if(!running)return;
            running=false;publisher?.stop();
            for(const frame of deferred)release(frame);
            if(globalThis.__th03PeerTransport===status)delete globalThis.__th03PeerTransport;
            game.close();
        },
    };
}
