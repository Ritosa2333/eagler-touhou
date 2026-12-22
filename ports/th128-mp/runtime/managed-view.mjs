import {createManagedStageText} from './managed-stage-text.mjs';
import {bindOriginalTransitionScene} from '../../th128/site/runtime/original-title-scenes.mjs';
import {cooperativeArt} from './coop-hud.mjs';
import {applyCirnoPalettes,chooseCirnoPalettes,cirnoPalettes,loadCirnoPalette} from './coop-cirno-palettes.mjs';
import {WebGlRenderer,StageBackground,parseStd} from '../../th128/site/runtime/renderer-owned-ending-v2.mjs';
import {WorldPresentationInterpolator} from '../../th128/site/runtime/timing.mjs';
import {safeAssetUrl} from '../../th128/site/inspector.mjs';
import {loadOriginalHelpPage,orderDrawLayers,originalHelpPagePins,OriginalPresentationFPS,originalFPSDraws} from '../../th128/site/runtime/draw.mjs';
import {installResourceFetchProvider} from '../../th128/site/resource-fetch.mjs';
import {createManagedTitlePresenter} from './managed-title-presenter.mjs';
import {openManagedRoomTitle} from './managed-stage-resources.mjs';
import {prepareA13Preview,prepareCoopStage} from './preview-world.mjs';

const json=async(owner,key)=>JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await owner.read(key)));

export function createManagedFps(){
  const meter=new OriginalPresentationFPS();let records=[];
  return Object.freeze({present(now,paused=false){
    if(paused)meter.reset();
    else {if(meter.last!==null&&now-meter.last>1000)meter.reset();
      const rate=meter.observe(now);if(rate!==null)records=originalFPSDraws(rate);}
    return records;
  }});
}

export function confirmedGameOver(pair,seat,confirmed){
  const terminal=pair.terminal?.(seat);
  return terminal?.reason==='game-over'&&terminal.frame<confirmed?terminal:null;
}

export function managedSceneStep(pair,background,{confirmedOnly=false,players=2}={}){
  if(!confirmedOnly)return row=>pair.step(row);
  return row=>{
    if(row?.frame!==background.frame||row.inputs?.length!==players||row.inputs.some(input=>input?.predicted!==false))
      throw new Error('Replay rendering requires contiguous confirmed inputs');
    const effect=pair.step(row);background.tick();return effect;
  };
}

// Presentation is not a rollback owner. Only switch textures and STD once the first
// successor row is confirmed, even if the simulation has already predicted it.
export function createCoopStageScreen({id,background,signal,open}){
 let current=id,start=0,bg=background,previousFog=null,pending=null,closed=false,failed=null;
 const life=new AbortController(),live=AbortSignal.any([life.signal,signal]);
 function at(state,confirmed){live.throwIfAborted();if(closed||failed)throw failed??Error('Stage presentation is closed');
  const target=Math.max(0,Math.min(state.stageFrame,confirmed-state.stageStart));
  if(state.stageId!==current||target<bg.frame||pending){
   if(confirmed<=state.stageStart)return null;
   if(!pending||pending.id!==state.stageId){pending?.controller.abort();const controller=new AbortController(),task={id:state.stageId,controller};pending=task;
    Promise.resolve(open(task.id,AbortSignal.any([live,controller.signal]))).then(next=>{if(pending===task&&!live.aborted){
      if(state.stageStart>start&&bg.camera){
        while(bg.frame<state.stageStart-start)bg.tick();
        const [b,g,r]=bg.camera.cameraView().fog;previousFog=[r,g,b];
      }else if(state.stageStart<start)previousFog=null;
      bg=next;current=task.id;start=state.stageStart;pending=null;
    }},e=>{if(pending===task&&!live.aborted){failed=e;pending=null;}});}
   return null;
  }
  while(bg.frame<target)bg.tick();return bg;
 }
 return Object.freeze({at,previousFog:()=>previousFog,close(){closed=true;life.abort();pending?.controller.abort();pending=null;bg=null;}});
}
// This is a per-browser draw policy, not a room/simulation rule. A deadline
// advances on the 60 Hz time grid without ever queuing old presentations.
const displayStep=1000/60, displayTolerance=.2;
export function createManagedBattlePresentation(limitTo60=true){
  const high=limitTo60===false,history=high?new WorldPresentationInterpolator():null;
  let deadline=null,previous=null;
  function reset(){deadline=previous=null;history?.reset();}
  function allow(now){return high||deadline===null||now+displayTolerance>=deadline||deadline-now>250;}
  function painted(now){
    if(high)return;
    if(deadline===null||Math.abs(now-deadline)>250)deadline=now+displayStep;
    else deadline+=displayStep*(1+Math.max(0,Math.floor((now+displayTolerance-deadline)/displayStep)));
  }
  function capture(key,records){
    if(!history)return;
    if(previous&&previous.stage===key.stage&&previous.revision===key.revision&&previous.frame===key.frame
      &&previous.background===key.background&&previous.backgroundFrame===key.backgroundFrame)return;
    if(previous&&(previous.stage!==key.stage||previous.revision!==key.revision||key.frame!==previous.frame+1
      ||previous.background!==key.background))history.reset();
    const data=typeof records==='function'?records():{records};if(!data)return;
    // Records/meshes are fresh presentation-owned values; no World state is retained.
    history.captureOwned({generation:1,stage:key.stage,frame:key.frame,...data});previous=key;
  }
  return Object.freeze({high,allow,painted,capture,sample:alpha=>previous?history.sampleForDraw(alpha):null,reset});
}

// One renderer owns each bank number. Loading a replacement stage deletes
// unused texture entries before decoding the new ones, so the previous
// scene must stop drawing before a new match or replay acquires the banks.
export function createManagedBattleBanks(signal){
  let owner=null,controller=null;
  function retire(){owner=null;controller?.abort();controller=null;}
  function claim(runSignal){
    signal.throwIfAborted();runSignal.throwIfAborted();retire();controller=new AbortController();
    owner={signal:AbortSignal.any([signal,runSignal,controller.signal]),loaded:false};return owner;
  }
  function ready(value){value.signal.throwIfAborted();if(owner!==value)throw Error('Battle renderer owner changed');value.loaded=true;}
  return Object.freeze({claim,ready,retire,canDraw:value=>owner===value&&value.loaded&&!value.signal.aborted,
    release:value=>{if(owner===value)retire();}});
}

export async function createManagedView({canvas,textCanvas,resources,factory,coopFactory,signal,onError=()=>{}}){
  installResourceFetchProvider(resources);
  const renderer=new WebGlRenderer(canvas),stageText=createManagedStageText({canvas:textCanvas,signal}),none=()=>{};
  const battleBanks=createManagedBattleBanks(signal);
  let title=null,stage=null,closed=false;
  let titlePresenter=null,helpTexture=null,helpPending=null,helpError=null;
  const check=()=>{signal.throwIfAborted();if(closed||renderer.gl.isContextLost())throw new Error('画面已经失去所有权');};
  const loadedPalettes=new Map();
  function preparePalette(id){
    if(!loadedPalettes.has(id))loadedPalettes.set(id,loadCirnoPalette(renderer,cirnoPalettes[id-1],signal).catch(error=>{loadedPalettes.delete(id);throw error;}));
    return loadedPalettes.get(id);
  }
  const loadedBanks=new Map();async function loadBanks(rows,owner=signal){
    for(const [bank,asset] of rows){
      owner.throwIfAborted();if(loadedBanks.get(bank)===asset)continue;loadedBanks.delete(bank);const metadata=await json(resources,`anim_${asset}`);check();owner.throwIfAborted();
      await renderer.loadBank(bank,metadata,resources.base,{signal:owner});check();owner.throwIfAborted();loadedBanks.set(bank,asset);
    }
  }
  function close(){
    if(closed)return;closed=true;signal.removeEventListener('abort',close);battleBanks.retire();
    titlePresenter?.close();stageText.close();helpPending?.scope.abort();
    try{title?.close();}finally{renderer.dispose();}
  }
  signal.addEventListener('abort',close,{once:true});
  try{
    check();renderer.setResolution(1280,960);
    title=await openManagedRoomTitle({resources,factory,onFactory:none,onTitleTick:none,signal});
    check();if(resources.build?.gameplay!=='same-stage-coop')stage=await prepareA13Preview({resources,factory,onFactory:none,onWorldStart:none,onTick:none,signal});
    // Verify both sets before reporting ready, so launch does not start a
    // player transport while a peer is still waiting for its graphics.
    if(stage)await loadBanks(stage.banks);await loadBanks(title.banks);
  }catch(error){close();throw error;}

  titlePresenter=createManagedTitlePresenter({title,visible:()=>!document.hidden,requestFrame:callback=>requestAnimationFrame(callback),
    cancelFrame:id=>cancelAnimationFrame(id),prepare:owner=>loadBanks(title.banks,owner),onError,draw(){
      check();const records=title.draws();if(!records.length)return false;
      renderer.render(records,{nativeMenu:true});stageText.hide();check();
      canvas.dataset.scene='title';canvas.dataset.frame=String(title.ticks());delete canvas.dataset.gameOver;delete canvas.dataset.resultMenu;delete canvas.dataset.helpPage;delete canvas.dataset.sharedPause;delete canvas.dataset.pauseMenu;delete canvas.dataset.pauseConfirm;delete canvas.dataset.replaySave;delete canvas.dataset.replaySaveSlot;return true;
    }});
  document.addEventListener('visibilitychange',titlePresenter.resetClock,{signal});
  function presentTitle(presentationSignal=signal,options){check();battleBanks.retire();return titlePresenter.present(presentationSignal,options);}
  function stopTitle(){titlePresenter.stop();}
  function helpPage(topic,owner){
    if(helpError)throw helpError;
    if(helpTexture===topic)return true;
    if(helpPending?.topic!==topic){
      helpPending?.scope.abort();
      const request={topic,scope:new AbortController()};helpPending=request;
      const pin=originalHelpPagePins.zh[topic];
      loadOriginalHelpPage(renderer,{...pin,url:safeAssetUrl(resources.base,pin.file)},
        {signal:AbortSignal.any([owner,request.scope.signal]),isCurrent:()=>helpPending===request&&!closed}).then(()=>{
        if(helpPending===request){helpTexture=topic;helpPending=null;}
      }).catch(error=>{if(helpPending===request){helpPending=null;if(!request.scope.signal.aborted&&!owner.aborted)helpError=error;}});
    }
    return false;
  }
  async function openWorld(rules,runSignal,{confirmedOnly=false,seatCues=true,limitPresentationTo60=true}={}){
    check();runSignal.throwIfAborted();stopTitle();const cooperative=rules.mode==='same-stage-coop';
    if(cooperative!==(resources.build?.gameplay==='same-stage-coop'))throw Error('Room mode does not match the loaded battle program');
    const prepared=cooperative?await prepareCoopStage({rules,resources,factory:coopFactory,backgroundFactory:factory,onFactory:none,onWorldStart:none,onTick:none,signal:runSignal}):stage;
    const palettes=cooperative?chooseCirnoPalettes(rules):null;
    const bankOwner=battleBanks.claim(runSignal),assetSignal=bankOwner.signal;
    let pair;
    try{
      if(cooperative){await Promise.all([loadBanks([...prepared.banks,[46,'help']],assetSignal),stageText.prepare(),...palettes.filter(Boolean).map(preparePalette)]);assetSignal.throwIfAborted();}
      pair=cooperative?await prepared.openCoopStage(rules,runSignal,{chapterPlayback:confirmedOnly}):await prepared.openPair(rules,runSignal);
    }catch(error){battleBanks.release(bankOwner);throw error;}
    let background,stageScreen=null,loadingModule=null,loading=null,lastTag='',lastAlpha=null;const fps=createManagedFps(),presentation=createManagedBattlePresentation(limitPresentationTo60);
    try{
      const initial=cooperative?await prepared.openBackground(rules.stageId,assetSignal):await prepared.openBackground();assetSignal.throwIfAborted();check();background=new StageBackground(parseStd(initial.std),initial.module);
      if(cooperative&&rules.stageId!==16)loadingModule=await prepared.openTransition(assetSignal);
      if(cooperative)stageScreen=createCoopStageScreen({id:rules.stageId,background,signal:assetSignal,async open(id,owner){
        await loadBanks(prepared.banksFor(id),owner);const next=await prepared.openBackground(id,owner);owner.throwIfAborted();check();return new StageBackground(parseStd(next.std),next.module);
      }});
      battleBanks.ready(bankOwner);
    }catch(error){battleBanks.release(bankOwner);pair.close();throw error;}
    function display(seat,confirmed,revision,pause=null,paint=null){
      if(!battleBanks.canDraw(bankOwner))return false;
      check();runSignal.throwIfAborted();
      const terminal=pair.terminal?.(seat);
      if(terminal&&terminal.frame>=confirmed)return false;
      const state=pair.state(seat);
      const helpReady=pause?.help?.page?helpPage(pause.help.topic,assetSignal):false;
      if(!pause?.help?.page&&helpPending){helpPending.scope.abort();helpPending=null;}
      const next=`${seat}/${state.frame}/${confirmed}/${revision}/${pause?.revision??0}/${helpReady}`;
      const presenting=Boolean(paint?.playing&&!pause&&!confirmedOnly);
      if(!presenting||paint.reset){presentation.reset();lastAlpha=null;}
      if(presenting&&!presentation.allow(paint.now))return false;
      const interpolate=presenting&&presentation.high;
      if((!interpolate||lastAlpha===paint.alpha)&&lastTag===next&&canvas.dataset.scene==='match'&&canvas.dataset.epoch===String(rules.epoch))return false;
      if(cooperative){const active=stageScreen.at(state,confirmed);if(!active)return false;background=active;}else{
        if(confirmedOnly&&background.frame!==confirmed)throw new Error('Replay draw must match the stepped confirmed background');
        while(background.frame<confirmed)background.tick();}
      let personal,drawBackground=background,pose;
      const drawRecords=()=>{
        const native=pair.draws(seat);if(!native.length)return null;
        return cooperative?applyCirnoPalettes(cooperativeArt(native,state,seatCues?seat:null),palettes):native;
      };
      if(interpolate){
        presentation.capture({frame:state.frame,stage:cooperative?state.stageId:rules.stageId??3,revision,
          background,backgroundFrame:background.frame},()=>{
          const records=drawRecords();return records?{records,background:background.geometry()}:null;
        });
        pose=presentation.sample(paint.alpha);if(!pose||pose.frame!==state.frame)return false;
        personal=pose.records;drawBackground={geometry:()=>pose.background};
      }else{personal=drawRecords();if(!personal)return false;}
      if(cooperative){
        const incoming=state.stageFrame<=10&&state.carryTicks>0;
        const age=incoming?state.carryTicks:state.transitionTicks;
        if(incoming&&stageScreen.previousFog())drawBackground={geometry:()=>[],clearRgb:stageScreen.previousFog()};
        if(loadingModule&&age>0){
          const start=state.frame-age;
          if(!loading||loading.start!==start||loading.age>age)loading={start,age:0,scene:bindOriginalTransitionScene(loadingModule,384,392)};
          while(loading.age<age){loading.scene.step();++loading.age;}
          personal=personal.concat(loading.scene.draws());
        }else loading=null;
      }
      const fpsRecords=fps.present(performance.now(),Boolean(pause)||Boolean(pair.outcome?.()));
      const draws=orderDrawLayers(fpsRecords.length?[...personal,...fpsRecords]:personal,{world:true});
      const textState=cooperative?pair.presentation():state;
      renderer.render(draws,{world:true,background:drawBackground,shake:textState.screenShake});
      if(presenting)presentation.painted(paint.now);
      if(paint&&canvas.dataset.presentationMode!==(presentation.high?'high-refresh':'locked-60'))
        canvas.dataset.presentationMode=presentation.high?'high-refresh':'locked-60';
      if(cooperative&&!pause)stageText.paint(textState);else stageText.hide();
      if(pause){
        renderer.renderOriginalPauseFrame(pause.help?.page&&!helpReady?pause.originalRecords.filter(r=>r.bank!==46):pause.originalRecords,pause.snapshot);
        if(pause.kind==='game-over'){delete canvas.dataset.sharedPause;canvas.dataset.resultMenu='team-over';}
        else{canvas.dataset.sharedPause='true';delete canvas.dataset.resultMenu;}
        canvas.dataset.pauseMenu=pause.selection;canvas.dataset.helpPage=pause.help?.page?String(pause.help.topic):'';canvas.dataset.pauseConfirm=pause.confirm?(pause.yes?'yes':'no'):'';
      }else{delete canvas.dataset.sharedPause;delete canvas.dataset.resultMenu;delete canvas.dataset.helpPage;delete canvas.dataset.pauseMenu;delete canvas.dataset.pauseConfirm;}
      if(pause?.replaySave){canvas.dataset.replaySave=String(pause.replaySave.phase);canvas.dataset.replaySaveSlot=String(pause.replaySave.slot);}
      else{delete canvas.dataset.replaySave;delete canvas.dataset.replaySaveSlot;}
      if(cooperative)canvas.dataset.stage=String(state.stageId);check();
      lastTag=next;lastAlpha=interpolate?paint.alpha:null;canvas.dataset.scene='match';canvas.dataset.epoch=String(rules.epoch);canvas.dataset.frame=String(state.frame);
      const confirmedTerminal=confirmedGameOver(pair,seat,confirmed);
      if(confirmedTerminal)canvas.dataset.gameOver=String(seat+1);else delete canvas.dataset.gameOver;
      return true;
    }
    const timeline=cooperative?{frame:0,tick(){this.frame++;}}:background;
    return Object.freeze({...pair,display,step:managedSceneStep(pair,timeline,{confirmedOnly,players:rules.players}),
      ...(pair.restoreReplayChapter?{
        restoreReplayChapter(target){
          const frame=pair.restoreReplayChapter(target);
          if(frame!==null){timeline.frame=frame;lastTag='';}
          return frame;
        },
      }:{}),
      close(){battleBanks.release(bankOwner);stageScreen?.close();pair.close();}});
  }
  function displayReplaySave(save,records){
    check();stageText.hide();renderer.render(records,{nativeMenu:true});
    canvas.dataset.scene='replay-save';canvas.dataset.replaySave=String(save.phase);canvas.dataset.replaySaveSlot=String(save.slot);
    delete canvas.dataset.resultMenu;delete canvas.dataset.sharedPause;delete canvas.dataset.endingFrame;
  }
  function displayEnding(pixels,state){
    check();stageText.hide();renderer.renderEndingPixels(pixels,'th128-owned-ending-mp');
    canvas.dataset.scene='ending';canvas.dataset.endingFrame=String(state.endingTicks);
    delete canvas.dataset.sharedPause;delete canvas.dataset.resultMenu;
  }
  return Object.freeze({presentTitle,stopTitle,openWorld,displayEnding,displayReplaySave,close});
}
