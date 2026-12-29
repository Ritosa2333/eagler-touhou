import test from 'node:test';
import assert from 'node:assert/strict';
import {bootPlay} from '../play.mjs';

for(const withTitleMix of [false,true])test(`the original title source survives the complete Demo round trip (${withTitleMix?'native title mix':'direct title mix'})`,async()=>{
  const calls={started:0,stopped:0,closed:0,fxDisposed:0,titleDisposed:0,booted:0};
  const node=(level=1)=>({gain:{value:level},targets:new Set(),connect(to){this.targets.add(to);},disconnect(to){if(to)this.targets.delete(to);else this.targets.clear();}});
  const gain=node(.8),bgm=node(.72),source=node();
  source.start=()=>calls.started++;source.stop=()=>calls.stopped++;
  source.connect(withTitleMix?bgm:gain);
  const audio={state:'running',createGain:()=>node(),close:async()=>{calls.closed++;}};
  const playback={cancel(){}};
  const titleAudio=withTitleMix?{bgmGain:bgm,dispose(){calls.titleDisposed++;}}:null;
  const run={playback},initial={audio,gain,source,titleAudio,titleDemoRun:run,replayPlayback:playback,pressed:new Set(),
    module:{_th128_boot_title(){calls.booted++;return 1;}},worldMode:false};
  const fx=class {constructor(context,output){assert.equal(context,audio);assert.equal(output,gain);}async load(){}dispose(){calls.fxDisposed++;}};
  const nop=()=>{};
  const api=await bootPlay({worldMode:false,
    expose:['prepareGameSounds','installPreparedStageAudio','leaveTitleDemo','stopAudio'],
    globals:{globalThis:{AudioContext:class {}},AudioContext:class {constructor(){assert.fail('Demo replaced the active audio context');}}},
    modules:{'./runtime/sound.mjs':{GameSoundQueue:fx,StageMusic:class {constructor(){assert.fail('Demo requested a stage track');}}}},
    replace:{readJson:async()=>({}),startTitleSource:()=>assert.fail('Title source was restarted'),
      recordOwnedHeardTrack:()=>assert.fail('Demo changed heard tracks'),recordOwnedMainSession:nop,
      enterTitleMenu:nop,beginOriginalSceneLoading:()=>null,error:assert.fail}});
  const state=Object.assign(api.state,initial);
  const pending=await api.prepareGameSounds('/original/',new AbortController().signal,['th128_01.wav']);
  api.stopAudio({keepTitleMusic:true}); // retire the Title controller at the World mutation fence
  api.installPreparedStageAudio(pending);state.worldMode=true;
  assert.equal(state.source,source);assert.equal(state.audio,audio);assert.equal(state.stageMusic,null);
  const bus=[...source.targets][0];assert.equal(bus.gain.value,withTitleMix?.18:.25);assert.equal(gain.gain.value,.8);
  api.leaveTitleDemo(run);
  assert.equal(state.source,source);assert.equal(state.audio,audio);assert.equal(state.titleAudio,titleAudio);
  assert.deepEqual([...source.targets],[withTitleMix?bgm:gain]);assert.equal(bgm.gain.value,.72);
  assert.deepEqual(calls,{started:0,stopped:0,closed:0,fxDisposed:1,titleDisposed:0,booted:1});
  api.stopAudio();assert.equal(calls.stopped,1);assert.equal(calls.closed,1);
});
