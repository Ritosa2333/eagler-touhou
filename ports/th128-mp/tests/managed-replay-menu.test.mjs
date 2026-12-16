import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createMultiplayerRules} from '../../th128/site/runtime/multiplayer-rules.mjs';
import {createConfirmedHistory} from '../runtime/confirmed-history.mjs';
import {makeTh128ReplayFile} from '../runtime/replay-file.mjs';
import {createManagedTh128Replay} from '../runtime/managed-replay-menu.mjs';

const build={coreSHA256:'a'.repeat(64),resourceSHA256:'b'.repeat(64)};
async function recording(epoch,identity=build){
  const rules=createMultiplayerRules({schema:'th128-multiplayer-rules/1',mode:'parallel-stage',matchId:'managed-reader',epoch,
    route:'A1-3',seed:34772,inputDelay:0,rollbackWindow:2,...identity});
  const history=await createConfirmedHistory({rules,allowedMask:763});
  for(let frame=0;frame<8;frame++)history.append({frame,inputs:[0,1].map(player=>({player,held:0,pressed:0,released:0,predicted:false}))});
  history.seal('restart');return makeTh128ReplayFile(history.replayBytes(),identity);
}
function fixture(extra={}){
  const life=new AbortController(),draws=[],states=[],worlds=[];
  let scheduled=null,time=0;
  const clock={raf(fn){scheduled=fn;return 1;},cancel(){scheduled=null;},
    defer(fn){scheduled=fn;return 1;},cancelDeferred(){scheduled=null;},now:()=>time,hidden:()=>false};
  function world(rules){const value={rules,closes:0,inputs:[]};worlds.push(value);
    value.engine={step(row){value.inputs.push(row);},close(){value.closes++;}};return value;}
  const player=createManagedTh128Replay({build,signal:life.signal,openWorld:world,
    render(scene,seat,frame){draws.push({epoch:scene.rules.epoch,seat,frame});},
    readFile:({file})=>file,onState:value=>states.push(value),onError:error=>{throw error;},clock,...extra});
  return {life,player,draws,states,worlds,world,frame(ms){time=ms;const callback=scheduled;scheduled=null;callback(time);}};
}
const open=(f,file)=>f.player.command({action:'open',path:'replay/'+file.name,file});

test('shared transport opens a confirmed tape, changes seat, seeks and retires its World',async()=>{
  const f=fixture(),file=await recording(1);
  assert.throws(()=>open(f,file),/not ready/);
  f.player.start();
  await open(f,file);
  assert.equal(f.states.at(-1).paused,false);
  assert.notEqual(f.states.at(-1).rateControl,false);
  assert.equal(f.states.at(-1).path,'replay/'+file.name);
  f.frame(0);f.frame(50);
  await f.player.command({action:'pause'});
  assert.equal(f.states.at(-1).frame,3);
  await f.player.command({action:'rate',value:2});
  assert.equal(f.states.at(-1).rate,2);
  const foreign=await recording(2,{...build,resourceSHA256:'c'.repeat(64)});
  await assert.rejects(open(f,foreign),/build/);
  assert.equal(f.states.at(-1).frame,3);
  await f.player.command({action:'perspective',value:1});
  await f.player.command({action:'seek',value:6});
  f.frame(60);
  assert.deepEqual(f.draws.at(-1),{epoch:1,seat:1,frame:6});
  assert.equal(f.states.at(-1).paused,true);
  await f.player.command({action:'seek',value:1});
  f.frame(70);
  assert.deepEqual(f.draws.at(-1),{epoch:1,seat:1,frame:1});
  f.player.close();
  assert.ok(f.worlds.every(value=>value.closes===1));
  assert.equal(f.states.at(-1),null);
  f.life.abort();
});

test('retiring a viewer cancels both pending reads and unpresented World candidates',async()=>{
  let releaseRead,releaseWorld,started;
  const ready=new Promise(resolve=>{started=resolve;});
  const f=fixture({
    readFile:({file})=>new Promise(resolve=>{releaseRead=()=>resolve(file);}),
    openWorld:rules=>new Promise(resolve=>{releaseWorld=()=>resolve(f.world(rules));started();}),
  });
  const file=await recording(1);
  f.player.start();
  const first=open(f,file);f.player.close();releaseRead();
  await assert.rejects(first,{name:'AbortError'});
  assert.equal(f.worlds.length,0);
  f.player.start(true);
  const second=open(f,file);releaseRead();await ready;
  f.player.close();releaseWorld();
  await assert.rejects(second,{name:'AbortError'});
  assert.equal(f.worlds[0].closes,1);
  assert.equal(f.draws.length,0);
  f.life.abort();
});
