import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {NormalPostrunController} from '../../site/runtime/native-normal-postrun.mjs';
const home=path.dirname(fileURLToPath(import.meta.url));
const root=path.resolve(home,'../..');
const source=fs.readFileSync(path.join(root,'site/play.mjs'),'utf8').replaceAll('\r\n','\n');
const {FrameStepper,WorldPresentationInterpolator,renderInterpolationPhase}=await import(pathToFileURL(path.join(root,'site/runtime/timing.mjs')).href);
function span(start,end){const first=source.indexOf(start);assert(first>=0,start);const last=source.indexOf(end,first);assert(last>first,end);return source.slice(first,last);}
const audioSource=span('function ordinaryWorldAudioState(){','function closeOrdinaryWorldAudio(){');
function audioHarness({entry=0,configured=true,begun=false,resources=true,owned=false,lightweight=true}={}){
  const calls={world:0,message:0,identity:0};
  const snapshot={normalTerminal:{configured:true,begun}};
  const module={UTF8ToString:v=>v,_th128_world_state(){calls.world++;return JSON.stringify(snapshot);}};
  if(lightweight)module._th128_world_message_state=()=>{calls.message++;return JSON.stringify({configured,entry,active:true});};
  const state={worldMode:true,module,replayPlayback:null,ordinaryWorldAudio:owned?{}:null,ordinaryWorldAudioLoading:null,
    endingResources:resources?{readAudioIdentity(value){calls.identity++;assert.deepEqual(value,snapshot);return {generation:9,frame:42};},createAudio(){}}:null};
  const read=new Function('state',audioSource+';return ordinaryWorldAudioState;')(state);
  return {state,calls,read};
}
test('ordinary battle audio does not serialize the World before the ending message entry',()=>{
  const h=audioHarness();assert.equal(h.read(),null);assert.equal(h.calls.world,0);
});
test('a terminal-stage battle also uses the small live message probe',()=>{
  const h=audioHarness({resources:true});h.state.worldSnapshot={normalTerminal:{begun:true}};
  assert.equal(h.read(),null);assert.equal(h.calls.world,0);assert.equal(h.calls.message,1);
});
test('unconfigured messages cannot begin an ordinary terminal owner',()=>{
  const h=audioHarness({configured:false});assert.equal(h.read(),null);assert.equal(h.calls.world,0);
});
test('entry one still checks the current World when the terminal is not begun',()=>{
  const h=audioHarness({entry:1});assert.equal(h.read(),null);assert.equal(h.calls.world,1);assert.equal(h.calls.identity,0);
});
test('begun terminal retains exact current identity validation',()=>{
  const h=audioHarness({entry:1,begun:true});assert.deepEqual(h.read(),{generation:9,frame:42});assert.equal(h.calls.world,1);assert.equal(h.calls.identity,1);
});
test('an existing terminal owner cannot be bypassed by a changed message entry',()=>{
  const h=audioHarness({entry:0,begun:true,owned:true});assert.deepEqual(h.read(),{generation:9,frame:42});assert.equal(h.calls.world,1);
});
test('missing strict ending resources still fail after native terminal entry',()=>{
  const h=audioHarness({entry:1,begun:true,resources:false});assert.throws(h.read,/strict audio consumer/);assert.equal(h.calls.world,1);
});
test('old runtimes without a small message export retain full validation',()=>{
  const h=audioHarness({lightweight:false,begun:true});assert.deepEqual(h.read(),{generation:9,frame:42});assert.equal(h.calls.world,1);
});
test('non-World and replay audio scopes do not inspect ordinary state',()=>{
  const h=audioHarness();h.state.worldMode=false;assert.equal(h.read(),null);h.state.worldMode=true;h.state.replayPlayback={};assert.equal(h.read(),null);assert.equal(h.calls.world,0);
});
test('native score menus present once per logic frame and redraw for a replacement renderer',()=>{
  const canvas={dataset:{}};
  let frame=1,decoded=0,drawn=0;
  const module={_th128_frame:()=>frame,_th128_draw_count:()=>1,_th128_draw_ptr:()=>0,
    _th128_draw_stride:()=>0,HEAPU8:new Uint8Array()};
  const renderer={render(){drawn++;}};
  const state={module,renderer};
  const code=span('function draw(interpolation=1){','function stopAudio(');
  const draw=new Function('state','find','decodeDrawBuffer','coreError','nativeMenuSnapshot',
    'syncOriginalFPSPresentation',code+'return draw;')(state,()=>canvas,()=>{decoded++;return [{}];},
    ()=>'',()=>({page:7}),()=>{});
  draw();draw();draw();
  assert.deepEqual([decoded,drawn],[1,1]);
  frame++;draw();draw();
  assert.deepEqual([decoded,drawn],[2,2]);
  assert.equal(JSON.parse(canvas.dataset.nativeMenuPresentation).frame,frame);
  state.renderer={...renderer};draw();
  assert.deepEqual([decoded,drawn],[3,3]);
  state.endingHost={redraw(){assert.fail('Ending step owns native rendering');}};
  draw();
  assert.deepEqual([decoded,drawn],[3,3]);
});
const hfrSource=span('// BEGIN HIGH_FRAMERATE_PRESENTATION','// END HIGH_FRAMERATE_PRESENTATION');
const presentSource=span('async function present(timestamp){','\nrequestAnimationFrame(present);');
function presentationHarness({endWithPostrun=false,handoffAt=0}={}){
 const calls={states:0,draws:0,captures:0,samples:0,ticks:0,presentations:[],inputs:[]};
 const state={worldMode:true,shotMode:true,active:true,paused:false,handoff:false,endingHost:null,endingLoading:false,normalPostrun:null,
  stageSelection:{stage:{id:1}},background:{tick(){},geometry:()=>[]},frame:0,autoFlow:handoffAt>0,extraPresentation:null};
 state.module={UTF8ToString:v=>v,
  _th128_world_stage_transition_requested:()=>Number(handoffAt>0&&state.frame>=handoffAt),
  _th128_world_state(){calls.states++;return JSON.stringify({frame:state.frame,playerState:1,flow:{currentId:1,worldGeneration:7}});},
  _th128_world_bullet_draws(){calls.draws++;return JSON.stringify([{id:4000000,drawPass:'player',x:state.frame*2,y:400,bank:1,entry:0,sprite:0}]);},
  _th128_world_bullet_draw_error:()=>''};
 class CountedHistory extends WorldPresentationInterpolator{
  capture(snapshot){calls.captures++;return super.capture(snapshot);}
  sample(alpha){calls.samples++;return super.sample(alpha);}
 }
 const menu={pauseOpen:false,fault:false},clock=new FrameStepper(),fps={reset(){},observe(){}};
 const drawSource='function draw(alpha){if(state.normalPostrun){state.normalPostrun.redraw();return false;}const raw=worldPresentationForDraw(),view=highFramerateWorldView(raw.world,raw.records,alpha);calls.presentations.push({frame:raw.world.frame,x:view.records[0].x,interpolated:view.interpolated});return true;}return {present,setHighFramerateMode};';
 const construct=new Function('state','menu','document','WorldPresentationInterpolator','clock','originalMenuClock','originalPresentationFPS',
 'renderInterpolationPhase','stageIntroDrawFailure','advance','advanceNormalPostrun','advanceOriginalEnding','maybeAutoHandoff',
 'syncGameplayFrameUI','requestAnimationFrame','performance','pause','status','error','calls','pollLocalBindings','practiceMenu','thpracToolsPanel','pollStageGamepad','renderThpracUi',
 'const sharedReplay=null;\n'+hfrSource+'\n'+presentSource+'\n'+drawSource);
 const tick=async()=>{calls.inputs.push(state.frame);calls.ticks++;state.frame++;};
 const ending=async()=>{state.endingHost=null;state.normalPostrun={redraw(){calls.presentations.push('postrun');}};
  state.module._th128_world_bullet_draw_error=()=> 'geometry526 requires a loaded, non-reentrant text host';};
 const h=construct(state,menu,{hidden:false},CountedHistory,clock,new FrameStepper(),fps,renderInterpolationPhase,()=>'',tick,tick,endWithPostrun?ending:tick,()=>{},()=>{},()=>{},performance,()=>{state.paused=true;},()=>{},e=>{throw e;},calls,()=>{},null,null,()=>{},()=>{});
 return {calls,state,...h};
}
test('foreground stalls in stages 2 and 3 do not open Escape or skip simulation frames',async()=>{
 const h=presentationHarness();await h.present(0);
 for(const stage of [2,3]){
  h.state.stageSelection.stage.id=stage;
  await h.present(stage*1000);
  assert.equal(h.state.paused,false);
  await h.present(stage*1000+17);
 }
 assert.deepEqual(h.calls.inputs,[0,1]);
});
for(const high of [false,true])test(`consecutive foreground stalls keep live input responsive without a catch-up burst (high=${high})`,async()=>{
 const h=presentationHarness();h.setHighFramerateMode(high);await h.present(0);
 for(const now of [300,600,900,1200])await h.present(now);
 assert.deepEqual(h.calls.inputs,[0,1,2]);
 assert.equal(h.state.paused,false);
 await h.present(1217);assert.equal(h.calls.ticks,4);
 h.state.paused=true;await h.present(1517);await h.present(1817);assert.equal(h.calls.ticks,4);
 h.state.paused=false;await h.present(2117);assert.equal(h.calls.ticks,4);
});
test('repeated long frames do not build an unbounded fast-forward queue',async()=>{
 const h=presentationHarness();await h.present(0);
 for(let i=1;i<=12;i++)await h.present(i*150);
 const before=h.calls.ticks;
 for(let i=1;i<=12;i++)await h.present(1800+i*1000/60);
 assert.ok(h.calls.ticks-before<=16,`recovery ran ${h.calls.ticks-before} ticks in 12 displays`);
});
test('four catch-up logic ticks export only the final display and keep all four inputs',async()=>{
 const h=presentationHarness();h.setHighFramerateMode(true);await h.present(0);
 for(const k of ['states','draws','captures','samples'])h.calls[k]=0;h.calls.presentations=[];
 await h.present(1000/15);
 assert.equal(h.calls.ticks,4);assert.deepEqual(h.calls.inputs,[0,1,2,3]);
 assert.deepEqual(h.calls.presentations,[{frame:4,x:8,interpolated:false}]);
 assert.equal(h.calls.states,1);assert.equal(h.calls.draws,1);assert.equal(h.calls.captures,0);assert.equal(h.calls.samples,0);
});
test('a native stage handoff stops catch-up before ticking the old stage again',async()=>{
 const h=presentationHarness({handoffAt:2});await h.present(0);
 await h.present(1000/15);
 assert.deepEqual(h.calls.inputs,[0,1]);
 assert.equal(h.calls.presentations.at(-1).frame,2);
});
test('high-refresh interpolation resumes after catch-up without stale frame history',async()=>{
 const h=presentationHarness();h.setHighFramerateMode(true);await h.present(0);await h.present(1000/15);
 await h.present(1000/15+1000/60);await h.present(1000/15+2000/60);await h.present(1000/15+2500/60);
 assert.equal(h.calls.ticks,6);
 const last=h.calls.presentations.at(-1);assert.equal(last.frame,6);assert.equal(last.interpolated,true);assert(Math.abs(last.x-11)<1e-6);
});
test('60 Hz fixed mode keeps its original tick and presentation counts',async()=>{
 const h=presentationHarness();await h.present(0);
 for(let tick=1;tick<=60;tick++)await h.present(tick*1000/60);
 assert.equal(h.calls.ticks,60);assert.equal(h.calls.presentations.length,60);assert.equal(h.calls.captures,0);assert.equal(h.calls.states,60);
});
test('live direct touch draws ahead of the old player frame without advancing World or changing playback',async()=>{
 const h=presentationHarness();let reads=0;
 h.state.webInput={syncContext(){},previewDirectMotion:phase=>{++reads;return {x:4*phase,y:0,generation:7};}};
 h.setHighFramerateMode(true);await h.present(0);await h.present(1000/60);await h.present(1000/40);
 assert.equal(h.calls.ticks,1);assert.equal(Math.round(h.calls.presentations.at(-1).x*1000),4000);
 const prior=reads;h.state.replayPlayback={};await h.present(1000/36);
 assert.equal(reads,prior);assert(h.calls.presentations.at(-1).x<2,'Replay uses normal display interpolation');
});
test('high refresh never exports battle draws in the same tick that Ending retires the World for name registration',async()=>{
 const h=presentationHarness({endWithPostrun:true});h.setHighFramerateMode(true);await h.present(0);
 const previousDraws=h.calls.draws;h.state.endingHost={};
 await h.present(1000/60);
 assert.equal(h.calls.draws,previousDraws);assert.equal(h.calls.presentations.at(-1),'postrun');
 await h.present(2000/60);
 assert.equal(h.calls.draws,previousDraws);assert.equal(h.calls.presentations.at(-1),'postrun');
});

test('postrun catch-up submits the newest score frame once and restores it after resume',async()=>{
 const generation=7,rendered=[],inputs=[];
 const module={UTF8ToString:value=>value};
 for(const name of ['asset','begin','media_ack','replay_observe','replay_size','replay_data','replay_ack','main_prepare','main_size','main_data','main_ack','main_commit'])
  module['_th128_world_normal_postrun_'+name]=()=>1;
 module._th128_world_normal_postrun_input=(_generation,serial)=>{inputs.push(serial);return 1;};
 module._th128_world_normal_postrun_media=()=>JSON.stringify({epoch:generation,commands:[],serial:0});
 module._th128_world_normal_postrun_state=()=>JSON.stringify({generation,provenance:'sealed-ordinary-ending16-return',current:4,pending:4,mode:3,normalClear:false,present:true,menu:{phase:14,nameGlyphRendererBound:true}});
 module._th128_world_normal_postrun_present=()=>JSON.stringify({generation,serial:inputs.at(-1),draws:[{layer:2,id:inputs.at(-1)}]});
 const controller=new NormalPostrunController({module,generation,renderer:{render:draws=>rendered.push(draws[0].id)},
  assets:[0,24,25,11],readAsset(){},loadBank(){},music:{switchTo(){},context:{state:'suspended',async resume(){this.state='running';}}},
  soundQueue:{consumeNativeRequest(){},flush(){}},receipts:{commit(){}},profileConsumer:{async commit(){}},
  replayConsumer:{async bind(){},async commit(){}},isCurrent:()=>true});
 controller.phase='active';
 for(let tick=0;tick<4;tick++)await controller.step();
 assert.deepEqual(inputs,[1,2,3,4]);
 assert.deepEqual(rendered,[]);
 assert.equal(controller.redraw(),true);
 assert.equal(controller.redraw(),false);
 assert.deepEqual(rendered,[4]);
 await controller.pause();await controller.resume();
 assert.equal(controller.redraw(),true);
 assert.deepEqual(rendered,[4,4]);
});
