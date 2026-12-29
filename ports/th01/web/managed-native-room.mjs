import {NetSession} from './netplay/session.js';
import {GameRuntime} from './netplay/runtime.js';
import {NativeSimulation} from './netplay/runtime-core.js';
import {loadRollbackCore,instantiateRollback} from './pc98-rollback-client.mjs';
import {openRoom,roomHeader} from './pc98-web-room.mjs';
import {createObserver} from './pc98-web-observer.mjs';

const tickMs=1000*440/24830;
function settings(header){
    return {players:header.players,count:header.ballCount,rank:header.difficulty,
        restartVote:true,lifeCompensation:false,initialSpares:header.spares,
        initialBombs:header.bombs,startStage:'normal',rollback:header.mode===0};
}

export class NativeSession extends NetSession {
    async prepare(){
        const options=globalThis.__eaglerPC98Options(),module=await loadRollbackCore();
        const rules=settings(roomHeader(instantiateRollback(module),1,options));
        Object.assign(this.room.settings,rules);
        const opening=await this.game.load(this.room.settings,this.status);
        if(this.closed){this.game.stop();return;}
        const wire=this.wire=openRoom({title:1,options,module,instantiate:instantiateRollback,canvas:this.game.canvas});
        this.relay={close(){
            wire.close();
            if(globalThis.__th01PeerTransport===wire.status)delete globalThis.__th01PeerTransport;
        },async finish(){}};
        const status=globalThis.__th01PeerTransport=wire.status;
        status.pc98Header=wire.header;
        status.timing=()=>({frame:wire.frame,confirmed:this.confirmedPrefix,corrections:this.rollbackCount,
            checkedFrame:this.lastHash,checkedHash:this.checkedHash});
        this.queue={get frame(){return wire.frame;},get confirmed(){return wire.confirmed;},
            delay:wire.header.delay,rollback:!!this.game.asyncExecution&&rules.rollback};
        await this.recorder.boot({settings:this.room.settings,players:this.roles.length,hostSlot:this.room.seats.host,opening,tickMs});
        if(this.closed){this.recorder.close(true);return;}
        this.start();
    }

    close(){
        if(!this.closed)this.recorder.close(true);
        super.close();
    }

    publish(){
        const prefix=this.wire.confirmed;
        if(prefix<=this.confirmedPrefix)return;
        this.confirmedPrefix=prefix;
        this.recorder.confirm(prefix,false);
        this.game.confirm?.(prefix);
        for(const [frame,hash] of this.pendingHashes)if(frame<=prefix){
            this.pendingHashes.delete(frame);
            this.lastHash=frame;this.checkedHash=hash;
        }
        this.wire.discard(prefix);
    }

    async pump(){
        // A worker may still be stepping or restoring. Keep the prepared row
        // immutable until its reply, then consume inbound packets on the next pump.
        if(this.pumping||this.closed||!this.running)return;
        this.pumping=true;
        const wire=this.wire;
        try{
            if(!wire.pump()){this.nextTick=performance.now();return;}
            const dirty=wire.dirty;
            if(dirty!==null){
                if(dirty<this.confirmedPrefix||!this.queue.rollback)throw Error('TH01 回滚范围无效');
                await this.game.restore(dirty);
                if(this.closed)return;
                wire.rewind(dirty);this.recorder.rewind(dirty);
                for(const frame of this.pendingHashes.keys())if(frame>dirty)this.pendingHashes.delete(frame);
                this.rollbackCount++;
            }
            this.publish();
            const now=performance.now();
            for(let budget=4;budget>0&&(wire.replaying||now>=this.nextTick);--budget){
                const replay=wire.replaying,frame=wire.frame;
                if(!replay&&wire.needsInput)wire.capture(document.hidden?0:this.buttons());
                const row=wire.prepare(!this.queue.rollback);
                if(!row){this.nextTick=Math.max(this.nextTick,now);break;}
                const inputs=row.inputs;
                if(this.game.asyncExecution)await this.game.execute(inputs,frame,row.predicted||frame>this.confirmedPrefix);
                else this.game.step(inputs);
                if(this.closed)return;
                const hash=(frame+1)%120===0?this.game.checksum():null;
                this.recorder.stage(frame,{inputs,offlineMask:0,proof:this.game.replayProof(),hash});
                if(hash)this.pendingHashes.set(frame+1,parseInt(hash.hash,16)>>>0);
                wire.commit(frame);
                this.publish();
                const state=this.game.state();
                if(state&&!state.menu)this.sawGameplay=true;
                if(this.sawGameplay&&state?.menu===1&&wire.frame<=this.confirmedPrefix){
                    clearInterval(this.timer);void globalThis.__eaglerPC98RoomEnd();return;
                }
                if(replay)this.replayedFrames++;
                else{this.nextTick+=tickMs;if(this.nextTick<now-4*tickMs)this.nextTick=now;}
            }
            if(!wire.replaying&&!document.hidden)this.game.requestPresent?.();
        }catch(error){this.fail(error);}
        finally{this.pumping=false;}
    }
}

export function createNativeObserver(emit){
    let player;
    return createObserver({title:1,tickMs,emit,
        audioState(muted){
            if(player)player.setMusicVolume(muted?0:player.gain);
            return player?.audio.context?.state;
        },
        valid:n=>Number.isInteger(n)&&n>=0&&n<=0xffffffff,
        async createReplica(header,{music,onFrame,muted,signal}){
            const canvas=document.querySelector('#canvas'),game=new GameRuntime(canvas,0,-1);
            await game.load(settings(header));
            game.start();
            player=game;game.gain=music==='none'?0:.7;
            game.setMusicVolume(muted()?0:game.gain);
            const unlock=()=>void game.unlockAudio().catch(()=>{});
            for(const target of [window,parent])for(const name of ['click','keydown'])
                target.addEventListener(name,unlock,{signal,capture:true});
            return {
                get frame(){return game.frame;},
                advance(inputs){
                    NativeSimulation.prototype.step.call(game,inputs);
                    if(muted())game.audio.cursor=game.core.th_get(11,0)>>>0;
                    else game.audio.update(game.core);
                },
                present(){game.present();onFrame(canvas);},
                stop(){game.stop();if(player===game)player=null;},
            };
        }});
}
