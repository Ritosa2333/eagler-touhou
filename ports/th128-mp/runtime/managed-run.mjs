import {mainEndingStages,openCoopEnding} from './coop-ending.mjs';
import {createCoopPauseMenu} from './coop-pause-menu.mjs';
import {openCoopSound} from './coop-sound.mjs';
import {historyRules,historyWire} from './confirmed-history.mjs';
import {createCoopMatch} from './coop-match.mjs';
import {TH128_COOP_FRAME_LIMIT} from './coop-rules.mjs';
import {analogGamepadDirections,mappedGamepadCodes,rawGamepadDirections,readBrowserGamepad} from '../../th128/site/runtime/gamepad-input.mjs';
import {TouchInput,gameTouchPoint} from '../../th128/site/runtime/upstream-touch-input.mjs';
import {createPlayerMatch} from './player-match.mjs';
import {createMatchClock} from './match-clock.mjs';
import {createSeatInput,TH128_HELD} from './seat-input.mjs';
import {createTh128SpectatorDecoder,createTh128SpectatorEncoder} from './spectator-wire.mjs';
import {openTh128SpectatorRelay} from './spectator-link.mjs';
import {createManagedSpectatorPlayback} from './managed-spectator-playback.mjs';

const heldMask=763;

const menuDirections=['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'];
const rawPadKeys=[['KeyZ',0],['KeyX',1],['KeyC',2],['ShiftLeft',4],['Escape',9]];
function directionCodes(mask){return menuDirections.filter((_,i)=>mask&(16<<i));}
function padCodes(window){
  const mapped=mappedGamepadCodes(window);if(mapped!==null)return mapped;
  const pad=readBrowserGamepad(window.navigator??globalThis.navigator);if(!pad)return [];
  const directions=directionCodes(rawGamepadDirections(pad));
  for(const [code,i] of rawPadKeys)if(pad.buttons?.[i]?.pressed||pad.buttons?.[i]?.value>=.5)directions.push(code);
  return directions;
}
export function createManagedMenuInput(send,options={}){
  let held=new Set(),blocked=new Set(),touchDirections=0,fire=false;
  const device=new TouchInput();
  const menuState={key:'local-menu',kind:'menu',ready:false};
  const idleState={key:'idle',kind:'game',ready:false};
  // The shared room permits arbitrary angles but not unlimited displacement.
  device.configure({...options,touchEnabled:options.touchEnabled!==false,
    touchMovementMode:options.touchMovementMode==='touch-unlimited'?'touch':options.touchMovementMode??'touch'});
  function gamepad(codes,menu){
    const next=new Set(codes);
    for(const code of blocked)if(!next.has(code))blocked.delete(code);
    for(const code of next){
      if(!held.has(code)&&(menu||code==='Escape'||code==='KeyR'))send(code);
      if(menu)blocked.add(code);
    }
    held=next;
    return menu?0:codes.reduce((bits,code)=>blocked.has(code)?bits:bits|(TH128_HELD[code]??0),0);
  }
  function dispatch(menu,toggled=false){
    if(device.takeEscape()){send('Escape');return;}
    if(!menu)return;
    const {held,pressed}=device.sample(menuState);
    const directions=held&240;
    if(pressed&2)send('KeyX');
    else if((pressed&1)||toggled)send('KeyZ');
    else for(const code of directionCodes((directions&~touchDirections)|(pressed&240)))send(code);
    touchDirections=directions;
  }
  function touch(value,menu,state=idleState){
    if(!device.options.touchEnabled)return;
    device.controls(value,menu?menuState:state);
    const toggled=fire!==value.fireEnabled;fire=value.fireEnabled;
    dispatch(menu,toggled);
  }
  function direct(contact,menu,state){
    if(!menu&&!state)return false;
    const point=state?contact:{...contact,x:contact.x*640,y:contact.y*480};
    device.pointer(point,menu?menuState:state);
    dispatch(menu);return true;
  }
  function sample(state,physical){
    return device.sample(state,{arrows:!!(physical&240),keyFocused:!!(physical&8)});
  }
  return Object.freeze({gamepad,touch,direct,sample,clearDirect(){device.cancel();touchDirections=0;},clearGamepad(){held.clear();blocked.clear();}});
}

export async function launchManagedRun({room,view,build,signal,openPeer,present,onError,onStatus=()=>{},onReplay=()=>{},canvas,soundResources,audioEventTargets,audioLevels,musicEnabled=false,limitPresentationTo60=true,onLocalResult=()=>{},onNativeResult=()=>{},openPauseArt,openReplaySave,onReplaySaveActive=()=>{},touchOptions={},openEnding=openCoopEnding}){
  const scope=new AbortController(),live=AbortSignal.any([signal,scope.signal]),scenes=new Map();
  let match=null,link=null,viewer=null,playback=null,sounds=null,renderFrame=null,networkTask=null,closed=false,errorAfterClose=false;
  let readyClock=null,shown=false,path=null,resetDraw=false;
  let inputEpoch=null,audioEpoch=null;
  const player=room.role==='player',input=player?createSeatInput({allowedMask:heldMask,controllerIndex:room.seat}):null;
  let padBattle=0,restartHeld=false,lastPaused=false,pauseArt=null,touchActive=false;
  const cooperative=room.rules.mode==='same-stage-coop';
  let terminal=null,viewerFrame=null,saveOnFinish=false,ending=null,replaySave=null;
  const replaySaveKeys=new Set(['KeyZ','KeyC','ControlLeft','Enter','Escape','KeyX','ArrowUp','ArrowDown','ArrowLeft','ArrowRight']);
  function closeReplaySave(){const old=replaySave;if(!old)return;replaySave=null;old.scope.abort();pauseMenu?.clearInput();onReplaySaveActive(false);}
  function startReplaySave(value,gameOver,postrun=false){
    if(replaySave||!value.replayBytes||typeof openReplaySave!=='function')return false;
    const owner={epoch:value.epoch,gameOver,postrun,value,scope:new AbortController(),menu:null};replaySave=owner;onReplaySaveActive(true);
    const signal=AbortSignal.any([owner.scope.signal,live]);clearInput();
    void openReplaySave(value.replayBytes,{gameOver,postrun,signal,sound:id=>sounds?.menuCue(id),
      onSaved(){owner.saved=true;}}).then(menu=>{
      if(replaySave===owner&&!signal.aborted)owner.menu=menu;
    }).catch(error=>{if(replaySave===owner&&!signal.aborted){
      closeReplaySave();onStatus({replaySaveError:String(error.message??error)});
      if(postrun)onLocalResult(value);
    }});
    return true;
  }
  function drawClearSave(epoch,now){
    const owner=replaySave;if(!owner?.postrun)return false;
    if(owner.epoch!==epoch){closeReplaySave();return false;}
    if(document.hidden)return true;
    const save=owner.menu?.frame(now)??{phase:0,slot:0,revision:0,records:[]};
    if(save.phase===5){closeReplaySave();onLocalResult({...owner.value,saved:owner.saved===true});return true;}
    view.displayReplaySave(save,pauseArt?.postrunFrame(save,now)??save.records);return true;
  }
  function replaySaveSelection(selection,epoch,now){
    if(replaySave&&replaySave.epoch!==epoch)closeReplaySave();
    if(!replaySave)return selection;
    const save=replaySave.menu?.frame(now)??{phase:0,revision:0,slot:0,records:[]};
    if(save.phase===5){closeReplaySave();return selection;}
    return {kind:replaySave.gameOver?'game-over':'pause',selection:'save',replaySave:save};
  }
  const pauseMenu=cooperative?createCoopPauseMenu(action=>{
    if(action==='pause'||action==='resume')match.togglePause();
    else if(action==='restart')match.requestRestart();
    else if(action==='end'||action==='save'){
      saveOnFinish=action==='save';if(!match.requestFinish())saveOnFinish=false;
    }else if(terminal&&action==='terminal-restart'&&player)match.requestRestart();
    else if(terminal&&action==='terminal-save')startReplaySave(terminal,true);
    else if(terminal&&action.startsWith('terminal-'))onNativeResult(action.slice(9),terminal);
  },id=>sounds?.menuCue(id),()=>{
    if(!player)return true;
    if(!room.restartVote)return false;
    link.requestRoomRestart();
    return true;
  }):null;
  function syncPlayerAudio(state){
    if(!cooperative||!sounds)return;
    const phase=state.history.end||audioEpoch!==null&&state.epoch!==audioEpoch?'stopped':
      state.phase==='paused'||state.phase==='voting'?'paused':'playing';
    sounds.setBattlePhase(phase);
  }
  function clearInput(){input?.clear();ending?.owner?.reset();cancelTouch();restartHeld=false;padBattle=0;}
  function adoptPlayerEpoch(state=match?.status()){
    if(!readyClock||!state?.startup.canStart||inputEpoch===state.epoch)return;
    // Ready and restart acknowledgements can commit between animation frames.
    // Retire old holds first, not the fresh inputs arriving after that commit.
    inputEpoch=state.epoch;readyClock.reset();clearInput();
  }
  function close(){
    if(closed)return;closed=true;signal.removeEventListener('abort',close);
    if(renderFrame!==null)cancelAnimationFrame(renderFrame);if(networkTask!==null)clearTimeout(networkTask);
    scope.abort();closeReplaySave();stopEnding();sounds?.close();pauseArt?.close();clearInput();
    try{link?.close();viewer?.close();}finally{try{match?.close();}finally{playback?.close();}}
  }
  function fail(error){
    if(closed||signal.aborted||errorAfterClose)return;
    errorAfterClose=true;
    try{close();}finally{onError(error);}
  }
  signal.throwIfAborted();signal.addEventListener('abort',close,{once:true});
  function draw(world,seat,confirmed,revision,menu,presentation){
    const rendered=world.display(seat,confirmed,revision,menu,presentation);
    if(rendered&&!shown)shown=present(true,path)===true;
    return rendered;
  }
  function stopEnding(){const old=ending;if(!old)return;ending=null;old.scope.abort();old.owner?.close();sounds?.finishEnding();}
  function clearSave(value){
    stopEnding();if(!startReplaySave(value,false,true))onLocalResult(value);
  }
  function sealed(value,scene){
    terminal=value.result==='team-over'?value:null;
    if(value.result!=='cleared'){onLocalResult(value);return;}
    if(!scene?.startEnding||!mainEndingStages.includes(scene.state().stageId)){clearSave(value);return;}
    const body={scope:new AbortController(),owner:null,value};ending=body;
    const endingSignal=AbortSignal.any([live,body.scope.signal]);
    void openEnding({scene,resources:soundResources,signal:endingSignal,view,sound:sounds,
      onComplete:()=>{if(ending===body&&!live.aborted)clearSave(value);}}).then(owner=>{
        if(ending===body&&!live.aborted)body.owner=owner;else owner.close();
      }).catch(error=>{if(!endingSignal.aborted){onStatus({endingError:String(error.message??error)});clearSave(value);}});
  }
  function drawEnding(now){
    if(!ending)return false;
    const body=ending;
    void body.owner?.advance(now,!document.hidden).catch(error=>{
      if(ending===body&&!live.aborted){onStatus({endingError:String(error.message??error)});clearSave(body.value);}
    });
    return true;
  }
  function requestFrame(frame){
    renderFrame=requestAnimationFrame(now=>{
      renderFrame=null;if(live.aborted)return;
      try{frame(now);if(!live.aborted)requestFrame(frame);}catch(error){fail(error);}
    });
  }
  function restart(){if(match?.status().startup.canStart)match.requestRestart();}
  function key(value){
    if(live.aborted)return false;
    if(replaySave)return (!replaySave.returning&&replaySave.menu?replaySave.menu.key(value):replaySaveKeys.has(value.code));
    if(ending){return ending.owner?.key(value)??true;}
    if(!player)return terminal&&viewerFrame?.world.outcome?.()==='team-over'?pauseMenu.key(value):false;
    adoptPlayerEpoch();
    if(pauseMenu&&match){const state=match.status();syncPlayerAudio(state);pauseMenu.sync(state);if(pauseMenu.key(value))return true;}
    if(value.code==='KeyR'){
      if(value.down&&!restartHeld&&!value.repeat)restart();restartHeld=value.down;return true;
    }
    return input.key(value.code,value.down,value.inputSource);
  }
  function cancelTouch(){
    input?.clearTouch();menuInputs.clearDirect();
  }
  function touchState(){
    const world=scenes.get(inputEpoch);
    if(cooperative)return world?.touchState?.(room.seat);
    // Legacy parallel matches have a key-only protocol.
    return {key:'parallel',kind:'game',instance:inputEpoch,x:0,y:51200,ready:true};
  }
  function directTouch({type,id,x,y}){
    if(live.aborted||!player)return;
    adoptPlayerEpoch();
    const point=gameTouchPoint(canvas,x*window.innerWidth,y*window.innerHeight);
    if(!point){cancelTouch();return;}
    touchActive=true;
    menuInputs.direct({type,id,...point},inMenu(),touchState());
  }
  const menuInputs=createManagedMenuInput(code=>{key({code,down:true});key({code,down:false});},touchOptions);
  const inMenu=()=>Boolean(replaySave||ending||pauseMenu?.status());
  function touchControls(value){
    if(live.aborted||!player)return;
    adoptPlayerEpoch();
    touchActive=true;
    menuInputs.touch(value,inMenu(),touchState());
  }
  function pollGamepad(){
    if(document.hidden||document.hasFocus?.()!==true){padBattle=0;return;}
    padBattle=menuInputs.gamepad(padCodes(window),inMenu());
  }
  function sample(){
    if(pauseMenu?.status())return 0;
    const physical=input.read()|(document.hasFocus?.()===true?padBattle:0);
    const state=touchActive&&!inMenu()?touchState():null;
    if(!state)return physical;
    const {held,motion}=menuInputs.sample(state,physical),keys=physical|(held&heldMask);
    if(!motion)return keys;
    if(cooperative)return {held:keys,motion};
    const scale=motion.mode===3?32767:1280;
    return keys|analogGamepadDirections((motion.x-state.x)/scale,(motion.y-(motion.mode===3?0:state.y))/scale);
  }
  function attachKeyboard(){
    const options={signal:live};
    function local(e,down){
      if(!e.isTrusted||down&&(e.altKey||e.metaKey||e.target!==canvas&&e.target!==document.body))return;
      if(player&&window.__eaglerKeyboardInputBridge?.event(e,down)||(!e.ctrlKey||Object.hasOwn(TH128_HELD,e.code))&&key({code:e.code,down,repeat:e.repeat}))e.preventDefault();
    }
    window.addEventListener('keydown',event=>local(event,true),options);
    window.addEventListener('keyup',event=>local(event,false),options);
    window.addEventListener('blur',()=>{if(input){input.focusLost();cancelTouch();}ending?.owner?.reset();replaySave?.menu?.clear();restartHeld=false;pauseMenu?.clearInput();},options);
    document.addEventListener('visibilitychange',()=>{if(document.hidden){resetDraw=true;readyClock?.reset();replaySave?.menu?.clear();clearInput();}},options);
  }

  async function startPlayer(){
    const publisher=room.seat===0;
    let presentedResult=null,offered=false,upload=null,observerFailed=false,capturedEpoch=room.rules.epoch-1;
    function reportArchive(){
      const receipt=match.replayReceipt();
      if(!receipt||receipt.epoch<=capturedEpoch)return;
      const archive=match.previousReplay();
      if(!archive)return;
      capturedEpoch=receipt.epoch;
      try{onReplay(archive);}catch{onStatus({replayUnavailable:true});}
    }
    function offer(){if(!offered){offered=true;match.announceStart();}}
    const createMatch=room.rules.mode==='same-stage-coop'?createCoopMatch:createPlayerMatch;
    match=await createMatch({rules:room.rules,localPlayer:room.seat,restartVote:room.restartVote,allowedMask:heldMask,signal:live,
      onConfirmed(rules,_row,effects){
        if(!sounds)return;
        if(audioEpoch!==rules.epoch){
          if(audioEpoch!==null)sounds.setBattlePhase('stopped');
          audioEpoch=rules.epoch;sounds.setBattlePhase('playing');
        }
        sounds.commit(effects?.sounds,effects);
        if(effects?.teamOver||effects?.cleared)sounds.setBattlePhase('stopped');
      },async openEngine(rules,ownerSignal){
        const owned=await view.openWorld(rules,ownerSignal,{limitPresentationTo60});scenes.set(rules.epoch,owned);
        return Object.freeze({...owned,close(){if(scenes.get(rules.epoch)===owned)scenes.delete(rules.epoch);owned.close();}});
      },send:packet=>link.send(packet)});
    live.throwIfAborted();
    link=await openPeer(room,async(message,from)=>{
      offer();await match.receive(message,from);
      if(!live.aborted){const state=match.status();syncPlayerAudio(state);adoptPlayerEpoch(state);reportArchive();}
    },live);
    if(live.aborted){link.close();live.throwIfAborted();}
    readyClock=createMatchClock({stepFrame:options=>match.tick(sample,options),liveCoop:cooperative,
      predictWhenDue:cooperative&&room.rules.rollbackWindow>0});attachKeyboard();

    async function publishSpectator(){
      if(!publisher||observerFailed||!match.status().startup.canStart)return;
      try{
        const current=match.spectatorSource();
        function drain(owner){
          if(owner.ended)return;
          const {nextFrame:through,end}=owner.source.status();
          if(through-owner.next>128)throw new Error('旁观发送队列已满');
          for(;owner.next<through;owner.next++)link.sendSpectator(owner.encoder.frame(owner.source.read(owner.next)));
          if(end){link.sendSpectator(owner.encoder.finish(end));owner.ended=true;}
        }
        if(upload?.source.header.rules.epoch!==current.header.rules.epoch){
          if(upload){drain(upload);if(!upload.ended)throw new Error('旧局没有已确认的旁观结束记录');}
          const encoder=await createTh128SpectatorEncoder(current.header,build);live.throwIfAborted();
          link.sendSpectator(encoder.announce());link.sendSpectator(encoder.open());upload={source:current,encoder,next:0,ended:false};
        }
        drain(upload);
      }catch(error){if(!live.aborted){observerFailed=true;onStatus({spectatorUnavailable:true});}}
    }
    let readyEpoch=null,deadline=performance.now()+25000;
    async function network(){
      try{
        const current=await link.pump();if(live.aborted)return;
        if(current.route!=='connecting'){
          if(path!==current.route){path=current.route;onStatus({netplayTransport:path});}
          offer();const state=match.flush();syncPlayerAudio(state);adoptPlayerEpoch(state);reportArchive();
          if(!document.hidden&&inputEpoch===state.epoch&&!state.history.end)readyClock.input();
          await publishSpectator();
        }
        const status=match.status();
        if(status.epoch!==readyEpoch){readyEpoch=status.epoch;deadline=performance.now()+25000;}
        if(!status.startup.canStart&&performance.now()>deadline)throw new Error('联机双方未在时限内就绪');
        if(!live.aborted)networkTask=setTimeout(network,8);
      }catch(error){
        // After a confirmed result, peers can independently return to their
        // rooms. A sealed tape is local and must survive the RTC lane closing.
        if(!closed&&cooperative){
          const state=match.status();
          if(state.result&&state.history.end&&match.replayReceipt()?.epoch===state.epoch)return;
        }
        fail(error);
      }
    }
    networkTask=setTimeout(network,0);
    requestFrame(now=>{
      const state=match.status();syncPlayerAudio(state);if(!state.startup.canStart)return;
      adoptPlayerEpoch(state);reportArchive();
      if(cooperative){
        const key=`${state.epoch}/${state.result??state.phase}`;
        if(key!==presentedResult){presentedResult=key;
          const replayBytes=state.result&&match.replayReceipt()?.epoch===state.epoch?match.previousReplay():null;
          const value={active:true,epoch:state.epoch,result:state.result,replayBytes};
          sealed(value,scenes.get(state.epoch));
          if(state.result==='left'&&saveOnFinish){saveOnFinish=false;startReplaySave(value,false);}
        }
        pauseMenu.sync(state);
        if(lastPaused!==(state.phase==='paused')){lastPaused=state.phase==='paused';input.clear();cancelTouch();readyClock.reset();}
      }
      pollGamepad();
      const active=!document.hidden&&!state.history.end&&['running','voting'].includes(state.phase);
      const stalled=readyClock.advance(now,active).stalled;
      // A foreground hitch does not end a held gesture; blur/visibility do.
      if(stalled&&!cooperative){input.presentationStall();cancelTouch();}
      // A restart promoted by a clock callback adopts its own scene before paint.
      const current=match.status();syncPlayerAudio(current);adoptPlayerEpoch(current);const world=scenes.get(current.epoch);
      if(drawEnding(now)||drawClearSave(current.epoch,now))return;
      if(world&&!document.hidden){
        pauseMenu?.sync(current);const selection=replaySaveSelection(pauseMenu?.status(),current.epoch,now);
        const art=pauseArt?.frame(selection,current.history.nextFrame,now);
        draw(world,room.seat,current.history.nextFrame,current.round.replayedFrames,art?{...art,...selection}:null,
          {now,alpha:readyClock.presentationPhase(),reset:resetDraw,playing:active&&!stalled&&!current.result&&current.phase!=='paused'});
        resetDraw=false;
      }
    });
  }

  async function startViewer(){
    const decoder=createTh128SpectatorDecoder({build,matchId:room.rules.matchId,expectedRules:room.rules});
    playback=createManagedSpectatorPlayback({run:room.run,signal:live,
      openWorld:(rules,owner)=>view.openWorld(rules,owner,{confirmedOnly:true,seatCues:false}),render:(scene,frame,epoch)=>{
        const previous=viewerFrame;
        const drawn=draw(scene,0,frame,epoch)||previous?.drawn&&previous.world===scene&&previous.frame===frame;
        viewerFrame={world:scene,frame,epoch,drawn};return Boolean(drawn);
      },
      onPlayedEnd:(track,end,scene,frame)=>{
        const replayBytes=track.replayBytes();onReplay(replayBytes);
        if(end!=='restart'&&cooperative){
          const result=scene.outcome?.()??(end==='completed'&&frame===TH128_COOP_FRAME_LIMIT?'time-limit':end);sounds?.setBattlePhase('stopped');
          const value={active:true,epoch:track.header.rules.epoch,result,replayBytes};
          sealed(value,scene);
        }
      },onState:spectatorPlayback=>onStatus({spectatorPlayback}),onError:fail});
    function addCheckpoint(){
      const track=decoder.retain();
      const selected=historyRules(track.header.rules),expected=historyWire(room.rules);
      const actual=historyWire(selected);
      if(JSON.stringify({...actual,epoch:expected.epoch})!==JSON.stringify(expected)||selected.rollbackWindow>2)
        throw new Error('旁观记录与房间规则不符');
      playback.enqueue(track,selected);
    }
    viewer=openTh128SpectatorRelay({url:room.relayUrl,players:room.rules.players,decoder,onError:fail,onPacket(kind){
      if(kind==='checkpoint')addCheckpoint();
      if(kind==='bootstrap'){const state=decoder.status();playback.bootstrap(state.epoch,state.nextFrame);}
    }});
    await viewer.ready;live.throwIfAborted();path='spectator-relay';onStatus({netplayTransport:'spectator'});
    window.addEventListener('keydown',event=>{
      const state=playback.status();
      if(shown&&state&&event.isTrusted&&event.code==='Space'&&!event.repeat){playback.command({run:state.run,action:state.paused?'play':'pause'});event.preventDefault();}
    },{signal:live});
    document.addEventListener('visibilitychange',()=>{if(document.hidden)playback.advance(performance.now(),false);},{signal:live});
    if(cooperative)attachKeyboard();
    requestFrame(now=>{
      pollGamepad();
      if(drawEnding(now)||drawClearSave(viewerFrame?.epoch,now))return;
      playback.advance(now,!document.hidden);
      if(!pauseArt||document.hidden)return;
      const snapshot=playback.status(),owner=viewerFrame;
      const final=terminal&&owner?.epoch===terminal.epoch&&snapshot?.ended&&!snapshot.seeking&&owner.world.outcome?.()==='team-over';
      pauseMenu.sync({phase:final?'ended':'waiting',result:final?'team-over':null,epoch:owner?.epoch,startup:{canStart:true}});
      const selection=replaySaveSelection(pauseMenu.status(),owner?.epoch,now),art=pauseArt.frame(selection,owner?.frame,now);
      if(art)draw(owner.world,0,owner.frame,owner.epoch,{...art,...selection});
    });
  }
  try{
    if(cooperative&&soundResources)sounds=await openCoopSound({resources:soundResources,signal:live,eventTargets:audioEventTargets,musicEnabled,stageEnabled:player,audioLevels});
    if(pauseMenu&&openPauseArt)pauseArt=await openPauseArt(live);if(player)await startPlayer();else await startViewer();
  }
  catch(error){close();throw error;}
  return Object.freeze({close,key,requestFinish:()=>!live.aborted&&player&&match?.requestFinish?.()===true,clearInput,directTouch,touchControls,touchCancel:cancelTouch,
    setAudioLevels:value=>sounds?.setAudioLevels(value),
    ...(playback?{spectatorPlayback(value){
      if(!shown)throw Object.assign(new Error('The initial TH128 spectator frame has not presented'),{errno:'invalid-state'});
      const result=playback.command(value);stopEnding();if(replaySave?.postrun)closeReplaySave();return result;
    }}:{})});
}
