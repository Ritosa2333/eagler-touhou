import test from 'node:test';
import assert from 'node:assert/strict';
import {createNativeMatch} from '../web/native-match.mjs';
import {createVersusPause} from '../web/native-versus-pause.mjs';
import {createRollbackMatch} from '../web/native-match-rollback.mjs';
import {packTouch} from '../web/touch-input.js';
import {createSelectionInputGate} from '../web/native-selection-input-gate.mjs';
import {roomDisplayLanguage} from '../../../common/contracts/th03/story-languages.mjs';
import {createConfirmedDriver,createConfirmedReplica} from '../web/native-confirmed-driver.mjs';
import {createRoomDirections,createRoomSelectionInput,versusSystemInput} from '../web/native-versus-input.mjs';

test('unpainted room selection cannot buffer confirmation from either seat',()=>{
 const p1=createRoomSelectionInput(),p2=createRoomSelectionInput();
 for(const button of [512,16,32,256]){
  const dismissed=p1(button,12,false);
  assert.equal(dismissed,256);
  assert.equal(versusSystemInput(12,[0,dismissed],[0,0]),0x2000);
  assert.equal(p1(0,12,false),0);
  assert.equal(p1(button,12,false),256,'repeated taps still only dismiss the result');
  assert.equal(p1(button,3,false),0);
  assert.equal(p1(button|2,3,true),2,'held confirmation does not block navigation');
  assert.equal(p2(button,3,true),button===256?512:button,'the other seat can select independently');
  p1(0,3,true);
  assert.equal(p1(button,3,true),button===256?512:button,'a new press after paint can confirm');
 }
});

test('only shared versus intermissions accept either seat in the native system word',()=>{
 for(const scene of [11,12]){
  for(const seat of [0,1]){
   const inputs=[0,0],lanes=[0,0];inputs[seat]=256;lanes[seat]=32;
   assert.equal(versusSystemInput(scene,inputs,lanes),0x2020);
  }
  assert.equal(versusSystemInput(scene,[0,128],[0,0]),0x1000);
  assert.equal(versusSystemInput(scene,[0,256],[0,32],false),0,'legacy replays retain the P1-only timing');
 }
 for(const scene of [3,9,10]){
  assert.equal(versusSystemInput(scene,[0,256],[0,32]),0,'P2 does not send unrelated system commands');
  assert.equal(versusSystemInput(scene,[128,0],[0,0]),scene===9?0:0x1000);
 }
});

test('new room replay driver repeats P2 intermission input without changing old recordings',()=>{
 const calls=[];
 const engine={
  _th03_classic_scene:()=>11,_th03_classic_surrender_allowed:()=>0,
  _th03_classic_touch(){},_th03_classic_assist_pair(){},
  _th03_classic_step_pair(...args){calls.push(args);return 0;},
 };
 createConfirmedDriver(engine,{sharedIntermission:true}).step([0,256]);
 createConfirmedDriver(engine,{sharedIntermission:false}).step([0,256]);
 assert.deepEqual(calls,[[0,0,0x2000,0],[0,0,0,0]]);
});

test('spectator uses normalized confirmed inputs independently of the room autofire clock',()=>{
 const calls=[];
 const replica=createConfirmedReplica({
  _th03_classic_scene:()=>9,_th03_classic_surrender_allowed:()=>1,
  _th03_classic_surrender:(...args)=>calls.push(['surrender',...args]),
  _th03_classic_touch:(...args)=>calls.push(['touch',...args]),
  _th03_classic_assist_pair:(...args)=>calls.push(['focus',...args]),
  _th03_classic_charge_enable:value=>calls.push(['charge',value]),
  _th03_classic_step_pair:(...args)=>{calls.push(['step',...args]);return 0;},
 });
 replica.step({inputs:[512,0],native:[0,32,0,0],appliedInputs:[512,0]});
 assert.deepEqual(calls.at(-1),['step',0,32,0,0],'accepted native lanes take precedence over raw autofire input');
 const before=calls.length;replica.step({inputs:[128,0],native:null});
 assert.equal(calls.length,before,'a confirmed pause tick does not advance the native game');
 replica.step({inputs:[0,0],native:[0,0,0,0],appliedInputs:[0,0],surrender:[1,true]});
 assert.ok(calls.some(row=>row[0]==='surrender'&&row[1]===1&&row[2]===true));
 assert.equal(replica.frame,3);
 assert.throws(()=>replica.step({inputs:[0,0],native:[64,0,0,0],appliedInputs:[0,0]}),/原生确认输入/);
});

test('English pause labels preserve the second seat layout, selection and actions',()=>{
 const menu=createVersusPause(),backgrounds=[],labels=[];
 menu.advance([0,128],9,true);
 menu.advance([0,2],9,true);
 const state=menu.capture();
 const context={save(){},restore(){},
  fillRect(...args){backgrounds.push([this.fillStyle,...args]);},
  fillText(...args){labels.push([this.fillStyle,...args]);},
 };
 menu.draw(context,'en');
 assert.deepEqual(backgrounds,[['#5555ff',336,100,288,40],['#fff',336,146,288,40],['#5555ff',336,192,288,40]]);
 assert.deepEqual(labels,[['#fff','Resume',480,120],['#000','Forfeit Round',480,166],['#fff','Forfeit Match',480,212]]);
 assert.deepEqual(menu.capture(),state);
 assert.deepEqual(menu.advance([0,512],9,true),{paused:false,resumed:true,seat:1,result:2});
});

test('Traditional Chinese pause uses the same three actions and row geometry',()=>{
 const menu=createVersusPause(),labels=[];
 menu.advance([128,0],9,true);
 menu.draw({save(){},restore(){},fillRect(){},fillText:(...row)=>labels.push(row)},'zh-TW');
 assert.deepEqual(labels,[['繼續遊戲',160,120],['放棄本回合',160,166],['放棄整場對局',160,212]]);
 assert.deepEqual(menu.state,{owner:0,choice:0,allowed:true});
});

test('Room presentation resolves all four game languages without changing defaults',()=>{
 assert.equal(roomDisplayLanguage('lang_zh-hans').native,3);
 assert.equal(roomDisplayLanguage('lang_zh-hant','en').native,4);
 assert.equal(roomDisplayLanguage('lang_en').native,2);
 assert.equal(roomDisplayLanguage(undefined,'en').native,2);
 assert.equal(roomDisplayLanguage('ja','en').native,1);
 assert.equal(roomDisplayLanguage('ja').native,1);
});

test('Simplified Chinese and Japanese pause keep their original labels and use one font',()=>{
 const menu=createVersusPause();menu.advance([128,0],9,true);
 const render=locale=>{
  const rows=[];
  const context={save(){},restore(){},fillRect(){},fillText(...row){rows.push([this.font,...row]);}};
  menu.draw(context,locale);
  return rows;
 };
 for(const [locale,labels] of [['zh-CN',['继续','本局认输','背水阵']],['ja',['再開','ラウンド降参','背水の陣']]]){
  assert.deepEqual(render(locale),labels.map((text,row)=>['20px TH03Runtime',text,160,120+row*46]));
 }
});

test('paired frames preserve both inputs, focus and charge',()=>{
 const channels=[{},{}], pending=[[],[]], calls=[[],[]], errors=[];
 channels.forEach((channel,i)=>channel.send=value=>pending[1-i].push(value));
 const peers=channels.map((channel,seat)=>createNativeMatch({seat,channel,sample:()=>seat?32|64|8:512|4,engine:{
  _th03_classic_assist_pair:(...args)=>calls[seat].push(['focus',...args]),
  _th03_classic_step_pair:(...args)=>{calls[seat].push(['step',...args]);return 0;},
 },onError:e=>errors.push(e)}));
 for(let i=0;i<20;i++){
  peers[0].tick();peers[1].tick();
  while(pending[0].length)channels[0].onmessage({data:pending[0].shift()});
  while(pending[1].length)channels[1].onmessage({data:pending[1].shift()});
 }
 assert.deepEqual(calls[0],calls[1]);assert.deepEqual(calls[0][0],['focus',false,true]);
 assert.deepEqual(calls[0][1],['step',36,40,36,2]);assert.equal(errors.length,0);
});

test('a held result-screen input must be released before it can select a character',()=>{
 const gate=createSelectionInputGate();
 assert.deepEqual(gate.apply(9,[32|4,0]),[36,0]);
 assert.deepEqual(gate.apply(3,[32|4,8]),[0,0]);
 assert.deepEqual(gate.apply(3,[0,0]),[0,0]);
 assert.deepEqual(gate.apply(3,[32,0]),[32,0]);
});

test('rollback restores the character-selection input release boundary',()=>{
 const gate=createSelectionInputGate();
 gate.apply(9,[32,0]);gate.apply(3,[32,0]);
 const snapshot=gate.capture();
 assert.deepEqual(gate.apply(3,[32,0]),[0,0]);
 gate.restore(snapshot);
 assert.deepEqual(gate.apply(3,[32,0]),[0,0]);
 assert.deepEqual(gate.apply(3,[0,0]),[0,0]);
 assert.deepEqual(gate.apply(3,[32,0]),[32,0]);
});

test('multiplayer driver drops held blackout controls until the player releases them',()=>{
 const pending=[[],[]],channels=[{},{}],steps=[[],[]];let scenes=[9,9],inputs=[4,0];
 channels.forEach((channel,i)=>channel.send=value=>pending[1-i].push(value));
 const peers=channels.map((channel,seat)=>createNativeMatch({seat,channel,sample:()=>inputs[seat],engine:{
  _th03_classic_scene:()=>scenes[seat],_th03_classic_assist_pair(){},
  _th03_classic_step_pair(a,b){steps[seat].push([a,b]);return 0;},
 }}));
 const frame=()=>{peers.forEach(peer=>peer.tick());for(let seat=0;seat<2;seat++)while(pending[seat].length)channels[seat].onmessage({data:pending[seat].shift()});};
 frame();scenes=[3,3];frame();
 assert.ok(steps.every(seat=>seat.at(-1)[0]===0),'held direction is masked at character selection');
 inputs=[0,0];frame();inputs=[4,0];frame();
 assert.ok(steps.every(seat=>seat.at(-1)[0]===4),'a fresh direction is accepted after release');
});
for(const [mode,factory] of [['lockstep',createNativeMatch],['rollback',createRollbackMatch]]) {
 test(mode+' enables rapid fire by default and only the opting-out seat loses it',()=>{
  const channels=[{},{}],pending=[[],[]],shots=[[],[]],errors=[];
  channels.forEach((channel,i)=>channel.send=value=>pending[1-i].push(value));
  const peers=channels.map((channel,seat)=>factory({seat,channel,sample:()=>512,
   options:seat?{rapid:false}:{},onError:error=>errors.push(error),engine:{
    HEAPU8:new Uint8Array(16),HEAP32:new Int32Array(4),
    _th03_classic_scene:()=>9,_th03_classic_surrender_allowed:()=>0,_th03_classic_paused:()=>0,_th03_classic_capture:()=>0,_th03_classic_assist_pair(){},
    _th03_classic_touch(){},_th03_classic_defer_audio(){},_th03_classic_speculative(){},
    _th03_semantic_replay_samples:()=>0,_th03_classic_audio_commands:()=>0,_th03_classic_audio_command_count:()=>0,
    _th03_classic_audio_commit:()=>0,_th03_classic_audio:()=>0,_th03_classic_audio_frames:()=>0,
    _th03_classic_step_pair(a,b){shots[seat].push([Boolean(a&32),Boolean(b&32)]);return 0;},
   }}));
  for(let frame=0;frame<25;frame++){
   peers.forEach(peer=>peer.tick());
   for(let seat=0;seat<2;seat++)while(pending[seat].length)channels[seat].onmessage({data:pending[seat].shift()});
  }
  assert.deepEqual(errors,[]);
  for(const game of shots) {
   assert.ok(game.length>=12);
   assert.ok(game.every(row=>row[1]));
   assert.ok(game.some(row=>row[0])&&game.some(row=>!row[0]));
  }
 });
}
test('different rendered pixels do not disconnect matching gameplay state',()=>{
 const channels=[{},{}],pending=[[],[]],errors=[];
 channels.forEach((channel,i)=>channel.send=value=>pending[1-i].push(value));
 const peers=channels.map((channel,seat)=>createNativeMatch({seat,channel,sample:()=>0,onError:error=>errors.push(error),engine:{
  HEAPU8:new Uint8Array([seat]),_th03_classic_pixels:()=>0,_th03_classic_scene:()=>9,
  _th03_semantic_state_hash:()=>123,_th03_classic_assist_pair(){},_th03_classic_step_pair:()=>0,
 }}));
 for(let frame=0;frame<125;frame++){peers.forEach(peer=>peer.tick());for(let seat=0;seat<2;seat++)while(pending[seat].length)channels[seat].onmessage({data:pending[seat].shift()});}
 assert.deepEqual(errors,[]);assert.ok(peers.every(peer=>peer.running));
});
test('wait for remote input without consuming new local key pulses',()=>{
 let sampled=0,time=0,error;
 const channel={send(){}};
 const match=createNativeMatch({seat:0,channel,sample:()=>{sampled++;return 0;},now:()=>time,
  engine:{_th03_classic_assist_pair(){},_th03_classic_step_pair(){return 0;}},onError:e=>error=e});
 match.tick();match.tick();assert.equal(sampled,1);
 time=10001;match.tick();assert.equal(match.running,true);assert.equal(sampled,1);
 channel.onmessage({data:JSON.stringify({type:'native-input',frame:0,input:0})});
 assert.equal(match.frame,1);
 time+=10001;match.tick();assert.match(error.message,/超时/);assert.equal(match.running,false);
});
test('only the pausing player controls the menu and can surrender',()=>{
 const pending=[[],[]],channels=[{},{}], calls=[[],[]], engines=[0,1].map(seat=>({
  _th03_classic_assist_pair(){},_th03_classic_scene(){return 9;},_th03_classic_surrender_allowed(){return 1;},
  _th03_classic_surrender(...args){calls[seat].push(['surrender',...args]);},
  _th03_classic_step_pair(...args){calls[seat].push(['step',...args]);return 0;}}));
 channels.forEach((channel,i)=>channel.send=value=>pending[1-i].push(value));
 let input=[0,128];const peers=channels.map((channel,seat)=>createNativeMatch({seat,channel,engine:engines[seat],sample:()=>input[seat]}));
 function frame(){peers.forEach(p=>p.tick());for(let i=0;i<2;i++)while(pending[i].length)channels[i].onmessage({data:pending[i].shift()});}
 frame();assert.equal(peers[0].pause.state.owner,1);input=[0,0];frame();input=[2,0];frame();assert.equal(peers[0].pause.state.choice,0);
 input=[0,2];frame();assert.equal(peers[0].pause.state.choice,1);input=[0,0];frame();input=[0,512];frame();
 assert.equal(peers[0].pause.state.owner,null);assert.deepEqual(calls[0],calls[1]);assert.deepEqual(calls[0][0],['surrender',1,false]);
});
test('holding Escape after resuming cannot open the native menu',()=>{
 const channels=[{},{}],pending=[[],[]],systems=[[],[]];let input=[128,0];
 channels.forEach((ch,i)=>ch.send=value=>pending[1-i].push(value));
 const peers=channels.map((channel,seat)=>createNativeMatch({seat,channel,sample:()=>input[seat],engine:{_th03_classic_scene:()=>9,_th03_classic_surrender_allowed:()=>1,_th03_classic_assist_pair(){},_th03_classic_step_pair(_a,_b,system){systems[seat].push(system);return 0;}}}));
 function frame(){peers.forEach(p=>p.tick());for(let i=0;i<2;i++)while(pending[i].length)channels[i].onmessage({data:pending[i].shift()});}
 frame();input=[0,0];frame();input=[128,0];frame();frame();frame();
 assert.equal(peers[0].pause.state.owner,null);assert.ok(systems[0].length>=2);assert.ok(systems.flat().every(system=>!(system&0x1000)));
});
test('selection advances as soon as a delayed remote input arrives',()=>{
 const queues=[[],[]],channels=[{},{}],engines=[0,1].map(()=>({HEAPU8:new Uint8Array(16),HEAP32:new Int32Array(4),FS:{readdir:()=>['.','..']},
  _th03_classic_scene:()=>3,_th03_classic_surrender_allowed:()=>0,_th03_classic_paused:()=>0,_th03_classic_touch(){},_th03_classic_assist_pair(){},_th03_classic_step_pair:()=>0,_th03_classic_audio:()=>0,_th03_classic_audio_frames:()=>0,_th03_classic_defer_audio(){},_th03_classic_speculative(){},_th03_semantic_replay_samples:()=>0,_th03_classic_audio_commands:()=>0,_th03_classic_audio_command_count:()=>0,_th03_classic_audio_commit:()=>0}));
 channels.forEach((ch,i)=>ch.send=value=>queues[1-i].push(value));
 const peers=channels.map((channel,seat)=>createRollbackMatch({seat,channel,engine:engines[seat],sample:()=>0}));
 peers.forEach(peer=>peer.tick());assert.deepEqual(peers.map(peer=>peer.frame),[0,0]);
 channels.forEach((channel,i)=>channel.onmessage({data:queues[i].shift()}));
 assert.deepEqual(peers.map(peer=>peer.frame),[1,1]);
});
test('selection continues at tick rate after a three-frame network delay',()=>{
 const queues=[[],[]],channels=[{},{}],errors=[];let clock=0;
 const engines=[0,1].map(()=>({HEAPU8:new Uint8Array(16),HEAP32:new Int32Array(4),_th03_classic_scene:()=>3,_th03_classic_surrender_allowed:()=>0,_th03_classic_paused:()=>0,_th03_classic_touch(){},_th03_classic_assist_pair(){},_th03_classic_step_pair:()=>0,_th03_classic_audio:()=>0,_th03_classic_audio_frames:()=>0,_th03_classic_defer_audio(){},_th03_classic_speculative(){},_th03_semantic_replay_samples:()=>0,_th03_classic_audio_commands:()=>0,_th03_classic_audio_command_count:()=>0,_th03_classic_audio_commit:()=>0}));
 channels.forEach((ch,i)=>ch.send=data=>queues[1-i].push({data,due:clock+3}));
 const peers=channels.map((channel,seat)=>createRollbackMatch({seat,channel,engine:engines[seat],sample:()=>0,onError:e=>errors.push(e),now:()=>clock*17}));
 for(clock=0;clock<180;clock++){peers.forEach(p=>p.tick());for(let seat=0;seat<2;seat++)while(queues[seat].length&&queues[seat][0].due<=clock)channels[seat].onmessage({data:queues[seat].shift().data});}
 assert.deepEqual(errors,[]);assert.ok(peers.every(p=>p.frame>=175),`frames: ${peers.map(p=>p.frame)}`);
});

test('selection accepts the valid input backlog after asymmetric delivery',()=>{
 const queues=[[],[]],channels=[{},{}],errors=[],tasks=[];
 const makeEngine=()=>({HEAPU8:new Uint8Array(16),HEAP32:new Int32Array(4),
  _th03_classic_scene:()=>3,_th03_classic_surrender_allowed:()=>0,_th03_classic_paused:()=>0,
  _th03_classic_touch(){},_th03_classic_assist_pair(){},_th03_classic_step_pair:()=>0,
  _th03_classic_audio:()=>0,_th03_classic_audio_frames:()=>0,_th03_classic_defer_audio(){},
  _th03_classic_speculative(){},_th03_semantic_replay_samples:()=>0,_th03_classic_audio_commands:()=>0,
  _th03_classic_audio_command_count:()=>0,_th03_classic_audio_commit:()=>0});
 channels.forEach((channel,seat)=>channel.send=text=>queues[seat^1].push(text));
 const frames=[[],[]];
 const matches=channels.map((channel,seat)=>createRollbackMatch({seat,channel,engine:makeEngine(),
  sample:()=>seat,schedule:callback=>tasks.push(callback),now:()=>0,
  onConfirmedInput:(frame,pair)=>frames[seat].push([frame,pair]),onError:error=>errors.push(error)}));
 for(let i=0;i<24;i++)matches[0].tick();
 channels[1].oninputbatch(queues[1].splice(0));
 for(let i=0;i<48;i++)matches[1].tick();
 assert.equal(matches[0].frame,0);assert.equal(matches[1].confirmed,24);
 assert.equal(JSON.parse(queues[0].at(-1)).frame,47);
 channels[0].oninputbatch(queues[0].splice(0));
 assert.equal(matches[0].confirmed,4,'a single packet cannot drain the complete backlog');
 while(tasks.length)tasks.shift()();
 assert.deepEqual(errors,[]);
 assert.equal(matches[0].confirmed,24);assert.deepEqual(frames[0],frames[1]);
});
test('stall buffers separate taps while chords, holds and focus loss stay immediate',()=>{
 const input=createRoomDirections();
 const press=(...states)=>states.forEach(bits=>input.change(bits));
 const read=()=>input.sample();
 press(4,0,8,0,8,0);
 assert.deepEqual([read(),read(),read(),read()],[4,8,8,0]);
 press(1,9);
 assert.deepEqual([read(),read()],[9,9]);
 press(1,0);
 assert.equal(read(),0);
 press(1,0,2,0,4,0,8,0);
 assert.deepEqual([read(),read(),read(),read()],[2,4,8,0]);
 press(4,0);input.clear();
 assert.equal(read(),0);
});

test('a short X during Warning survives rewind and reaches both lanes once on the first playable frame',()=>{
 const packets=[],tape=[],tasks=[],slots=[];
 let tick=0,batching=false;
 const engine={HEAPU8:new Uint8Array(16),_th03_classic_scene:()=>9,_th03_classic_surrender_allowed:()=>1,
  _th03_classic_paused:()=>0,_th03_classic_reads_controls:()=>tick>=2,
  _th03_classic_capture:slot=>{slots[slot]=tick;return 1;},_th03_classic_restore:slot=>{tick=slots[slot];return 1;},
  _th03_classic_defer_audio(){},_th03_classic_touch(){},_th03_classic_assist_pair(){},_th03_classic_speculative(){},
  _th03_classic_step_pair:()=>{tick++;return 0;},_th03_classic_boundary:()=>0,_th03_semantic_replay_samples:()=>tick,
  _th03_classic_audio_commands:()=>0,_th03_classic_audio_command_count:()=>0};
 const channel={send:text=>packets.push([JSON.parse(text).input,batching]),
  batchInputs(run){batching=true;try{return run();}finally{batching=false;}}};
 const local=[16,0,4,8];
 const match=createRollbackMatch({seat:0,channel,engine,now:()=>0,schedule:fn=>tasks.push(fn),
  sample:()=>local.shift(),confirmedAudio:{push(){}},onError:error=>{throw error;},
  onConfirmedInput:(_,inputs,meta)=>tape.push(meta.native.slice(0,2))});
 for(let i=0;i<4;i++)match.tick();
 assert.deepEqual(packets,[[16,false],[0,true],[4,true],[8,true]],'X is sent before the simulation batch');
 channel.oninputbatch([0,16,8,0].map((input,frame)=>JSON.stringify({type:'native-rollback-input',frame,input})));
 while(tasks.length)tasks.shift()();
 assert.equal(match.rollbacks,1);
 assert.deepEqual(tape,[[0,0],[0,0],[20,24],[8,0]]);
});

test('disabled focus sends no input change while preserving packed touch movement',()=>{
 const motion={active:true,begin:true,unlimited:true,x:-37,y:19};
 for(const focus of [false,true]){
  const sent=[];
  const engine={_th03_classic_scene:()=>9,_th03_classic_surrender_allowed:()=>1,_th03_classic_paused:()=>0,
   _th03_classic_defer_audio(){},_th03_classic_capture:()=>0};
  const match=createRollbackMatch({seat:0,channel:{send:text=>sent.push(JSON.parse(text).input)},engine,
   options:{focus},sample:()=>packTouch(512|64|4,motion)});
  match.tick();
  assert.deepEqual(sent,[packTouch(512|4|(focus?64:0),motion)]);
 }
});

test('battle stalls do not queue a long history of stale local controls',()=>{
 const sent=[];let sampled=0;
 const engine={_th03_classic_scene:()=>9,_th03_classic_surrender_allowed:()=>1,_th03_classic_paused:()=>0,
  _th03_classic_defer_audio(){},_th03_classic_capture:()=>0};
 const match=createRollbackMatch({seat:0,channel:{send:value=>sent.push(JSON.parse(value))},engine,sample:()=>++sampled,now:()=>0});
 for(let i=0;i<40;i++)match.tick();
 assert.equal(match.frame,0);assert.equal(sampled,1);
 assert.deepEqual(sent.filter(m=>m.type==='native-rollback-input').map(m=>m.frame),[0]);
});

test('the prediction cap leaves the next local input unsampled until play resumes',()=>{
 const sent=[],applied=[];let samples=0,input=0;
 const engine={HEAPU8:new Uint8Array(16),HEAP32:new Int32Array(4),_th03_classic_scene:()=>9,_th03_classic_surrender_allowed:()=>1,
  _th03_classic_paused:()=>0,_th03_classic_defer_audio(){},_th03_classic_capture:()=>1,
  _th03_classic_touch(){},_th03_classic_assist_pair(){},_th03_classic_speculative(){},
  _th03_classic_step_pair:a=>{applied.push(a);return 0;},_th03_classic_boundary:()=>0,
  _th03_classic_audio_commands:()=>0,_th03_classic_audio_command_count:()=>0,
  _th03_classic_audio_commit:()=>0,_th03_classic_audio:()=>0,_th03_classic_audio_frames:()=>0,
  _th03_semantic_replay_samples:()=>0};
 const channel={send:text=>sent.push(JSON.parse(text))};
 const match=createRollbackMatch({seat:0,channel,engine,now:()=>0,sample:()=>{samples++;return input;}});
 const cap=match.predictionLimit;
 for(let i=0;i<cap+5;i++)match.tick();
 assert.equal(match.frame,cap);
 assert.equal(match.pacing.paintStall,'prediction-window');
 assert.equal(samples,cap);
 assert.equal(sent.length,cap);
 input=8;
 channel.onmessage({data:JSON.stringify({type:'native-rollback-input',frame:0,input:0})});
 match.tick();
 assert.equal(match.frame,cap+1);
 assert.equal(samples,cap+1);
 assert.equal(applied.at(-1),8);
 assert.deepEqual(sent.at(-1),{type:'native-rollback-input',frame:cap,input:8});
});

for(const surrender of [0,1])test(`a scheduled correction preserves the paint tick (surrender=${surrender})`,()=>{
 const events=[],confirmed=[],presentations=[];
 const peerFrames=[];
 let clock=0,stepTime=0,historical=0;
 const engine={HEAPU8:new Uint8Array(16),HEAP32:new Int32Array(4),_th03_classic_scene:()=>9,
  _th03_classic_peer_frame(frame,cursor){peerFrames.push([frame,cursor]);},
  _th03_classic_surrender_allowed:()=>surrender,_th03_classic_paused:()=>0,_th03_classic_defer_audio(){},
  _th03_classic_capture:()=>1,_th03_classic_restore(){events.push('restore');return 1;},
  _th03_classic_touch(){},_th03_classic_assist_pair(){},_th03_classic_speculative(_speculative,replaying){historical=replaying;},
  _th03_classic_boundary:()=>0,_th03_classic_step_pair:()=>{presentations.push(historical);clock+=stepTime;return 0;},_th03_classic_audio_commands:()=>0,
  _th03_classic_audio_command_count:()=>0,_th03_classic_audio_commit:()=>0,_th03_classic_audio:()=>0,
  _th03_classic_audio_frames:()=>0,_th03_semantic_replay_samples:()=>0};
 const channel={send:text=>events.push(JSON.parse(text).frame)};
 let input=0;
 const tasks=[];
 const match=createRollbackMatch({seat:0,channel,engine,sample:()=>input,now:()=>clock,schedule:callback=>tasks.push(callback),
  onConfirmedInput:(frame,pair)=>confirmed.push([frame,pair])});
 for(let i=0;i<8;i++)match.tick();
 for(const [frame,value] of [[2,8],[0,4],[1,4]])channel.onmessage({data:JSON.stringify({type:'native-rollback-input',frame,input:value})});
 assert.equal(match.frame,8);assert.equal(match.rollbacks,0);assert.deepEqual(confirmed,[]);
 assert.equal(tasks.length,1,'incoming corrections coalesce into one recovery task');
 input=2;match.tick();
 assert.deepEqual(events,[0,1,2,3,4,5,6,7,8]);
 assert.equal(match.frame,9,'the new game frame is available before recovery starts');
 assert.equal(match.recovering,false);
 assert.deepEqual(confirmed,[],'the pending correction blocks publication of stale confirmed state');
 assert.deepEqual(presentations.splice(0),Array(9).fill(0),'forward prediction keeps the live display clock');
 tasks.shift()();
 assert.equal(events.at(-1),'restore');
 assert.equal(match.frame,4);assert.equal(match.rollbacks,1);assert.equal(match.recovering,true);
 assert.equal(tasks.length,1);
 assert.deepEqual(confirmed,[[0,[0,4]],[1,[0,4]],[2,[0,8]]]);
 // An earlier correction received between slices is replayed before
 // publishing anything past it; the fresh physical input is not sampled again.
 channel.onmessage({data:JSON.stringify({type:'native-rollback-input',frame:3,input:4})});
 channel.oninputbatch(Array.from({length:5},(_,i)=>JSON.stringify({type:'native-rollback-input',frame:i+4,input:4})));
 assert.equal(tasks.length,1);
 stepTime=3;
 tasks.shift()();
 assert.equal(match.frame,5,'slow native steps yield after reaching the wall-time budget');
 assert.equal(match.recovering,true);
 assert.equal(match.rollbacks,2);
 tasks.shift()();
 assert.equal(match.frame,7);assert.equal(match.recovering,true);
 tasks.shift()();
 assert.equal(match.frame,9);assert.equal(match.recovering,false);assert.equal(tasks.length,0);
 assert.deepEqual(confirmed.at(-1),[8,[2,4]]);
 assert.ok(presentations.length&&presentations.every(replaying=>replaying===1),'all recovery slices use the historical display clock');
 assert.equal(events.filter(value=>value===8).length,1);
 assert.ok(peerFrames.every(([,cursor])=>cursor===-1),'recovery cannot advance the visible opponent cursor');
 peerFrames.length=0;stepTime=0;
 for(let i=0;i<5;i++)match.tick();
 assert.deepEqual(peerFrames,[[9,40],[10,48],[11,56],[12,64],[13,64]],'the display never reads an unconfirmed pose');
 // A slow paint yields, but a fast one can finish the remaining five ticks.
 for(let i=0;i<6;i++)match.tick();
 channel.onmessage({data:JSON.stringify({type:'native-rollback-input',frame:9,input:8})});
 tasks.shift()();
 assert.equal(match.pacing.recoveryFrames,7);
 stepTime=3;match.tick();
 assert.equal(match.pacing.recoveryFrames,5,'paint still respects the recovery time budget');
 stepTime=0.5;match.tick();
 assert.equal(match.frame,21,'finish recovery and present the queued live tick');
 assert.equal(events.filter(value=>value===20).length,1,'sample the queued input only once');
});
