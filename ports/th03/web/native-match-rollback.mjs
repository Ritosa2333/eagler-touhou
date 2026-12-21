import {NativeRollback,NATIVE_INPUT_AHEAD,NATIVE_ROLLBACK_SLOTS} from './native-rollback.mjs';
import {FireControl} from './fire-control.js';
import {unpackTouch} from './touch-input.js';
import {createVersusPause} from './native-versus-pause.mjs';
import {createRoomBombInput,versusSystemInput} from './native-versus-input.mjs';
import {NativeChargeHistory,validChargeSample} from './native-charge-history.mjs';
import {ownsShot,confirmedAudioCommands,synthesizeConfirmedAudio} from './native-confirmed-audio.mjs';
import {createSelectionInputGate} from './native-selection-input-gate.mjs';

const RECOVERY_STEPS=4,RECOVERY_MS=5;
const POSE_DELAY=4,POSE_UNITS=8;

export function createRollbackMatch({seat,channel,engine,sample,options={},onFrame=()=>{},onConfirmedInput=()=>{},onShot,confirmedAudio,onError=()=>{},now=()=>performance.now(),schedule=callback=>setTimeout(callback,0)}){
  const bomb = createRoomBombInput(engine);
  const fire=[new FireControl(),new FireControl()], pause=createVersusPause(), selectionGate=createSelectionInputGate(options.selection), outputs=new Map(),proofs=new Map(),remoteProofs=new Map();let running=true,lastProgress=now(),confirmedInput=[0,0];
  const metadata=()=>({scene:engine._th03_classic_scene(),round:engine._th03_semantic_round?.()??-1,serial:engine._th03_classic_match_serial?.()??0,characters:[0,1].map(i=>options.selection?.seats[i].result??engine._th03_selection_index?.(i)??-1),winner:engine._th03_classic_match_winner?.()??-1});
  const compare=frame=>{if(!proofs.has(frame)||!remoteProofs.has(frame))return;if(proofs.get(frame)!==remoteProofs.get(frame))throw Error(`双方游戏状态不同步（第 ${frame} 帧）`);proofs.delete(frame);remoteProofs.delete(frame);};
  const freeSlots=Array.from({length:NATIVE_ROLLBACK_SLOTS},(_,i)=>NATIVE_ROLLBACK_SLOTS-1-i);let captures=0,restores=0,correction=Infinity;
  let replayThrough=0,scheduled=false,paintTicks=0,paintStall,confirmationStall;
  const batchInputs=channel.batchInputs?.bind(channel)??(run=>run());
  let peerCursor=-1,bombHeld=false;
  engine._th03_classic_peer_seat?.(1-seat);
  let highWater=-1;
  const earlyShots=new Map();
  const remoteCharge=new NativeChargeHistory(NATIVE_INPUT_AHEAD-1),localCharge=new Map(),chargeBoundaries=new Set();
  let localShadow;
  const supportsCharge=typeof engine._th03_classic_charge_enable==='function';
  const activeCharge=()=>supportsCharge&&engine._th03_classic_scene()===9&&!!engine._th03_classic_surrender_allowed()&&pause.state.owner===null&&!engine._th03_classic_paused();
  const needsCharge=frame=>{
    if(chargeBoundaries.has(frame))return false;
    if(outputs.has(frame))return !!outputs.get(frame).needsCharge;
    if(!activeCharge())return false;
    const a=sync.local.get(frame),b=sync.remote.get(frame);
    return !((a!==undefined&&b!==undefined)&&((a|b)&128));
  };
  engine._th03_classic_defer_audio();
  const snapshot=()=>{const slot=freeSlots.pop();if(slot===undefined)throw Error('原生回滚历史已满');if(!engine._th03_classic_capture(slot)){freeSlots.push(slot);return null;}captures++;return {slot,bomb:bomb.capture(),fire:fire.map(item=>({...item.state})),pause:pause.capture(),selectionGate:selectionGate.capture()};};
  const release=s=>{engine._th03_classic_release_visual?.(s.slot);freeSlots.push(s.slot);};
  const restore=s=>{if(!engine._th03_classic_restore(s.slot))throw Error('原生回滚状态恢复失败');restores++;bomb.restore(s.bomb);fire.forEach((item,i)=>item.state={...s.fire[i]});pause.restore(s.pause);selectionGate.restore(s.selectionGate);};
  const sync=new NativeRollback({seat,send:text=>channel.send(text),canSpeculate:inputs=>pause.state.owner===null&&!(engine._th03_classic_scene()===9&&((inputs[0]|inputs[1])&(128|2048))),capture:snapshot,restore,release,onError,maxPrediction:NATIVE_ROLLBACK_SLOTS,canConfirm:frame=>frame<correction&&(!needsCharge(frame)||(localCharge.has(frame)&&!!remoteCharge.get(frame))),onCaptureUnavailable(frame){if(!supportsCharge||!needsCharge(frame))return false;chargeBoundaries.add(frame);channel.send(JSON.stringify({type:'native-charge-boundary',frame}));return true;},step(inputs,frame,speculative){
    // Scene transitions may consult the native music clock (e.g. WIN).
    if(!speculative&&engine._th03_classic_scene()!==9)confirmedAudio?.flush();
    const recordedInputs=[...inputs];
    const chargeFrame=needsCharge(frame);
    const menu=pause.advance(inputs,engine._th03_classic_scene(),engine._th03_classic_surrender_allowed());
    if(menu.paused){bomb.clear();peerCursor=-1;fire.forEach(f=>f.reset());outputs.set(frame,{lanes:[0,0],inputs:recordedInputs,replaySamples:engine._th03_semantic_replay_samples(),...metadata()});highWater=Math.max(highWater,frame);lastProgress=now();return;}
    if(menu.resumed){fire.forEach(f=>f.reset());if(menu.result>1)engine._th03_classic_surrender(menu.seat,menu.result===3);inputs=[0,0];}
    inputs=selectionGate.apply(engine._th03_classic_scene(),inputs,frame);
    inputs.forEach((value,seat)=>{const t=unpackTouch(value);engine._th03_classic_touch(seat,t.active,t.begin||false,t.unlimited,t.x,t.y);});
    const selecting=engine._th03_classic_scene()===3;
    const lanes=inputs.map((bits,index)=>(bits&31)|((selecting?fire[index].selection(!!(bits&512),!!(bits&32)):fire[index].sample(!!(bits&512),!!(bits&32),frame*1000/60,!(bits&1024)))?32:0));
    bomb.apply(lanes);
    engine._th03_classic_assist_pair(options.focus!==false&&!!(inputs[0]&64),options.focus!==false&&!!(inputs[1]&64));
    const system=versusSystemInput(engine._th03_classic_scene(),inputs,lanes);
    const charge=((inputs[0]&32)?1:0)|((inputs[1]&32)?2:0);
    if(supportsCharge){
      engine._th03_classic_charge_enable(chargeFrame?1:0);
      if(chargeFrame)for(let p=0;p<2;p++){
        const sample=p===seat?localCharge.get(frame):remoteCharge.get(frame);
        const previous=p===seat&&!sample&&localShadow?.frame===frame-1&&(localShadow.sample[3]&4)?localShadow.sample:undefined;
        engine._th03_classic_charge_set(p,sample?1:previous?2:0,...(sample??previous??[0,0,-1,0]));
      }
    }
    // This is the opponent's pose stream, not an input delay. Never read a
    // speculative pose or advance the display cursor during resimulation.
    const historical=frame<replayThrough;
    const target=Math.min(frame-POSE_DELAY,sync.confirmed-1)*POSE_UNITS;
    const cursor=!inBattleScene()||target<0?-1:historical?peerCursor:
      peerCursor<0?target:Math.max(peerCursor,Math.min(target,peerCursor+POSE_UNITS+1));
    engine._th03_classic_peer_frame?.(frame,cursor);
    engine._th03_classic_speculative(speculative?1:0,frame<replayThrough?1:0);
    let result;try{result=engine._th03_classic_step_pair(lanes[0],lanes[1],system,charge);}finally{engine._th03_classic_speculative(0,0);}
    let chargePair;
    if(chargeFrame){
      const observed=[0,1].map(p=>[0,1,2,3].map(field=>engine._th03_classic_charge_get(p,field)));
      if(observed.some(sample=>!validChargeSample(sample)))throw Error('原生蓄力数据无效');
      if(!localCharge.has(frame)){localCharge.set(frame,observed[seat]);localShadow={frame,sample:observed[seat]};channel.send(JSON.stringify({type:'native-charge',frame,sample:observed[seat]}));}
      const remoteSample=remoteCharge.get(frame)??observed[1-seat];
      remoteCharge.markUsed(frame,remoteSample);
      chargePair=seat===0?[localCharge.get(frame),remoteSample]:[remoteSample,localCharge.get(frame)];
    }else if(localShadow?.frame===frame-1)localShadow=undefined;
    if(speculative&&(result!==0||engine._th03_classic_boundary()||engine._th03_classic_scene()!==9||engine._th03_classic_paused()))return false;
    if(result!==0)throw Error('游戏结束或同步失败：'+result);
    if(!historical)peerCursor=cursor;
    const ptr=engine._th03_classic_audio_commands(),count=engine._th03_classic_audio_command_count();
    let proof;
    if((frame+1)%120===0)proof=engine._th03_classic_scene()===9?engine._th03_semantic_state_hash()>>>0:0;
    const commands=engine.HEAPU8.slice(ptr,ptr+count*4);
    if(onShot&&speculative&&frame>highWater&&frame>=replayThrough){
      for(let at=0;at<commands.length;at+=4)if(ownsShot(commands,at,seat)&&onShot(frame))earlyShots.set(frame,1+(earlyShots.get(frame)??0));
    }
    highWater=Math.max(highWater,frame);
    outputs.set(frame,{commands,proof,lanes,native:[...lanes,system,charge],appliedInputs:[...inputs],surrender:menu.resumed&&menu.result>1?[menu.seat,menu.result===3]:undefined,inputs:recordedInputs,needsCharge:chargeFrame,chargePair,replaySamples:engine._th03_semantic_replay_samples(),selection:selecting?(options.selection?.spectatorSnapshot()??engine._th03_classic_selection_state?.()):undefined,...metadata()});
    lastProgress=now();
  },confirm(frame){
    const output=outputs.get(frame);outputs.delete(frame);
    if(!output)throw Error('确认帧音频缺失');
    if(output.needsCharge)remoteCharge.confirm(frame);else remoteCharge.skip(frame);
    localCharge.delete(frame);chargeBoundaries.delete(frame);confirmedInput=output.lanes;
    const commands=confirmedAudioCommands(output.commands,seat,earlyShots.get(frame));
    earlyShots.delete(frame);
    if(output.proof!==undefined){proofs.set(frame,output.proof);channel.send(JSON.stringify({type:'native-rollback-proof',frame,proof:output.proof}));compare(frame);}
    onConfirmedInput(frame,output.inputs,{native:output.native??null,appliedInputs:output.appliedInputs,surrender:output.surrender,charge:output.chargePair,replaySamples:output.replaySamples,scene:output.scene,selection:output.selection,round:output.round,serial:output.serial,winner:output.winner,characters:output.characters});
    if(confirmedAudio){if(commands)confirmedAudio.push(commands);}
    else onFrame(frame,synthesizeConfirmedAudio(engine,commands),commands);
  }});
  const originalRestore=sync.restore;
  sync.restore=(s,at)=>{originalRestore(s);remoteCharge.rewind(at);for(const frame of outputs.keys())if(frame>=at)outputs.delete(frame);};
  const inBattleScene=()=>engine._th03_classic_scene()===9;
  const selecting=()=>engine._th03_classic_scene()===3;
  // The native snapshot API also covers reversible round banners. Whether
  // surrender is allowed governs the menu/charge rules, not presentation.
  const canPredict=()=>inBattleScene()&&pause.state.owner===null&&!engine._th03_classic_paused();
  function fail(error){running=false;sync.close();confirmedAudio?.stop();onError(error);}
  function scheduleDrain(){
    if(scheduled)return;
    scheduled=true;
    schedule(()=>{
      scheduled=false;
      if(running)try{drain();}catch(error){fail(error);}
    });
  }
  function drain(maxSteps=RECOVERY_STEPS){
    const deadline=now()+RECOVERY_MS;let steps=0;
    const spent=()=>steps>=maxSteps||(steps>0&&now()>=deadline);
    if(correction!==Infinity){
      const frame=correction;correction=Infinity;
      replayThrough=Math.max(replayThrough,sync.beginRewind(frame));
    }
    sync.flush();
    while(sync.frame<replayThrough){
      if(spent()){scheduleDrain();return;}
      if(!sync.advance(true))return; // Await exact input at a lifecycle edge.
      steps++;
    }
    replayThrough=0;
    // Exact-input character selection can unblock immediately. In the
    // battle scene, including round banners, leave new frames for paint.
    while(selecting()&&sync.local.has(sync.frame)&&sync.remote.has(sync.frame)){
      if(spent()){scheduleDrain();return;}
      if(!sync.advance(false))return;
      steps++;
    }
  }
  function receive(messages){
    if(!running)return;
    try{
      let receivedInput=false,boundary=false;
      for(const text of messages){
        const msg=JSON.parse(text);
        if(msg.type==='native-rollback-proof'){
          if(!Number.isSafeInteger(msg.frame)||msg.frame<0||(msg.frame+1)%120!==0||msg.frame>sync.frame+240||!Number.isInteger(msg.proof)||msg.proof<0||msg.proof>0xffffffff||remoteProofs.has(msg.frame))throw Error('回滚校验消息无效');
          remoteProofs.set(msg.frame,msg.proof);compare(msg.frame);continue;
        }
        receivedInput=true;
        if(msg.type==='native-charge-boundary'){
          if(!supportsCharge||!sync.canReceive(msg.frame))throw Error('蓄力边界数据无效');
          if(msg.frame<sync.confirmed)continue;
          boundary=true;
          chargeBoundaries.add(msg.frame);
          if(msg.frame<sync.frame&&outputs.get(msg.frame)?.needsCharge)correction=Math.min(correction,msg.frame);
        }else if(msg.type==='native-charge'){
          if(!supportsCharge)throw Error('联机版本不同，请刷新双方页面');
          if(remoteCharge.accept(msg.frame,msg.sample,sync.nextLocal)&&msg.frame<sync.frame)correction=Math.min(correction,msg.frame);
        }else {
          const frame=sync.acceptInput(msg);
          if(frame!==undefined){correction=Math.min(correction,frame);boundary||=!!(msg.input&(128|16));}
        }
      }
      if(!receivedInput)return;
      // Coalesce ordinary corrections outside the presentation callback. A
      // waiting frame or a lifecycle boundary still needs immediate recovery.
      if(scheduled)return;
      if(correction!==Infinity&&!replayThrough&&!boundary&&!sync.blocked&&sync.frame-sync.confirmed<sync.maxPrediction&&canPredict()){
        scheduleDrain();return;
      }
      drain();
    }catch(error){fail(error);}
  }
  channel.onmessage=event=>receive([event.data]);
  channel.oninputbatch=receive;
  channel.onclose=()=>{if(running)fail(Error('另一位玩家已断开'));};
  return {
    *pendingSelection(){
      if(!selectionGate.allowsPreview(seat))return;
      for(let frame=sync.frame;frame<sync.nextLocal;frame++)yield sync.local.get(frame);
    },
    tick(){if(!running)return;if(now()-lastProgress>(sync.frame===0?45000:10000)){fail(Error('另一位玩家连接超时'));return;}
    return forwardTick();
  },stop(){running=false;sync.close();confirmedAudio?.stop();earlyShots.clear();remoteCharge.clear();localCharge.clear();chargeBoundaries.clear();outputs.clear();proofs.clear();remoteProofs.clear();},get recovering(){return sync.frame<replayThrough;},get pacing(){return {paintTicks,paintStall,confirmationStall,recoveryFrames:Math.max(0,replayThrough-sync.frame),transport:channel.transportStats};},get predictionLimit(){return sync.maxPrediction;},get snapshotStats(){return {captures,restores};},get pause(){return pause;},get frame(){return sync.frame;},get confirmed(){return sync.confirmed;},get confirmedInput(){return confirmedInput;},get rollbacks(){return sync.rollbacks;},get running(){return running;}};
  function forwardTick(){
    paintTicks++;
    const recovering=sync.frame<replayThrough;
    const frontier=Math.max(sync.frame,replayThrough);
    const frontierOnly=recovering||(canPredict()&&engine._th03_classic_surrender_allowed());
    // Active controls stay at the frontier. During the round transition,
    // keep the exact-input pipeline full without fast-forwarding the display.
    const ready=frontierOnly ? sync.nextLocal===frontier&&frontier-sync.confirmed<sync.maxPrediction : sync.nextLocal-sync.confirmed<NATIVE_INPUT_AHEAD;
    let input=ready ? sample()+(options.rapid===false?1024:0) : undefined;
    // Disabled focus must not trigger a rewind. Subtract to preserve touch bits above bit 31.
    if(ready&&options.focus===false)input-=input&64;
    // Send the X edge before any expensive resimulation. Held X and ordinary
    // inputs share the usual packet with the charge sample.
    const urgent=ready && !bombHeld && !!(input&16) && inBattleScene();
    if(ready)bombHeld=!!(input&16);
    if(urgent)sync.enqueue(input);
    return batchInputs(()=>{
      if(ready&&!urgent)sync.enqueue(input);
      return advancePaint(recovering);
    });
  }
  function advancePaint(recovering){
    // Use the remaining time budget before paint, even if more than one background slice fits.
    if(recovering)drain(sync.maxPrediction);
    // Send the fresh frontier input first; historical steps use stored inputs.
    // An already queued recovery does not take away the paint's forward tick.
    // The correction barrier above keeps this speculative tick out of the tape.
    const advanced=!replayThrough&&sync.advance(canPredict());
    paintStall=advanced?undefined:replayThrough?'recovery':sync.stall;
    confirmationStall=paintStall==='prediction-window'?
      !sync.remote.has(sync.confirmed)?'input':sync.confirmed>=correction?'correction':
      needsCharge(sync.confirmed)&&!remoteCharge.get(sync.confirmed)?'charge':undefined:undefined;
    if(correction!==Infinity)scheduleDrain();
    return selecting()||advanced;
  }
}
