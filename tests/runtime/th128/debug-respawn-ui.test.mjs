import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../../../ports/th128');
const site=process.env.TH128_DEBUG_STAGE_SITE?path.resolve(process.env.TH128_DEBUG_STAGE_SITE):path.join(root,'site');
import {bootPlay} from './play.mjs';
const html=fs.readFileSync(path.join(site,'play.html'),'utf8');

const names=['debugRespawnSupported','syncDebugRespawnControl','syncDebugRespawnUI','refreshDebugRespawnUIFromWorld','setDebugInfiniteRespawn','applyDebugInfiniteRespawn'];
async function setup({supported=true,result=1,requested=false}={}){
  const calls=[],saved=[],statuses=[];
  const api=await bootPlay({worldMode:false,expose:names,
    replace:{status:message=>statuses.push(message),savePreference:(...values)=>saved.push(values),
      resetHighFrameratePresentation(){api.state.presentationReset=true;}}});
  const {state}=api;
  state.debugInfiniteRespawnRequested=requested;
  const [checkbox,note,indicator]=['#debug-infinite-respawn','#debug-respawn-note','#debug-respawn-indicator']
    .map(id=>api.document.querySelector(id));
  const module={
    _th128_world_set_debug_infinite_respawn(value){calls.push(value);return result;},
    _th128_world_error(){return 'native failure';},
    _th128_world_state(){return JSON.stringify({debug:{infiniteRespawn:requested,runTainted:false}});},
    UTF8ToString(value){return value;},
  };
  state.module=supported?module:null;
  return {checkbox,note,indicator,calls,saved,statuses,state,module,api};
}

test('HTML defaults: checkbox unchecked/disabled and indicator hidden',async()=>{
  assert.match(html,/id="debug-infinite-respawn"[^>]*type="checkbox"[^>]*disabled/);
  assert.doesNotMatch(html,/id="debug-infinite-respawn"[^>]*checked/);
  assert.match(html,/id="debug-respawn-indicator"[^>]*hidden/);
  assert.match(html,/开发调试：无限复活（非正常通关）/);
  assert.match(html,/等待新 core：无限复活 API 尚未可用/);
});

test('old core keeps the checkbox disabled and never calls a setter',async()=>{
  const run=await setup({supported:false});
  run.api.syncDebugRespawnControl();
  assert.equal(run.checkbox.disabled,true);
  assert.equal(run.checkbox.checked,false);
  assert.match(run.note.textContent,/等待新 core/);
  assert.equal(run.api.debugRespawnSupported(),false);
  assert.equal(run.api.setDebugInfiniteRespawn(true),false);
  assert.deepEqual(run.calls,[]);
  assert.equal(run.checkbox.checked,false);
});

test('supported native toggles call the real setter and persist only success',async()=>{
  const run=await setup();
  run.api.syncDebugRespawnControl();
  assert.equal(run.checkbox.disabled,false);
  assert.equal(run.api.setDebugInfiniteRespawn(true),true);
  assert.equal(run.state.presentationReset,true);
  assert.deepEqual(run.calls,[1]);
  assert.equal(run.state.debugInfiniteRespawnRequested,true);
  assert.equal(run.checkbox.checked,true);
  assert.deepEqual(run.saved,[['debugInfiniteRespawn','true']]);
  assert.equal(run.api.setDebugInfiniteRespawn(false),true);
  assert.deepEqual(run.calls,[1,0]);
  assert.equal(run.state.debugInfiniteRespawnRequested,false);
  assert.equal(run.checkbox.checked,false);
  assert.deepEqual(run.saved,[['debugInfiniteRespawn','true'],['debugInfiniteRespawn','false']]);

  const restored=await setup({requested:true});
  restored.api.syncDebugRespawnControl();
  assert.equal(restored.checkbox.checked,true);
});

test('failed toggle reverts checkbox and reports the native error',async()=>{
  const run=await setup({result:0,requested:true});
  run.checkbox.checked=true;
  run.api.syncDebugRespawnControl();
  assert.equal(run.api.setDebugInfiniteRespawn(false),false);
  assert.deepEqual(run.calls,[0]);
  assert.equal(run.checkbox.checked,true);
  assert.equal(run.state.debugInfiniteRespawnRequested,true);
  assert.deepEqual(run.saved,[]);
  assert.match(run.statuses.at(-1),/失败.*native failure/);
});

test('apply is one call per new world and rejects failure without a fake success',async()=>{
  const run=await setup({requested:true});
  run.api.applyDebugInfiniteRespawn(run.module);
  run.api.applyDebugInfiniteRespawn(run.module);
  assert.deepEqual(run.calls,[1,1]);

  const failed=await setup({requested:true,result:0});
  assert.throws(()=>failed.api.applyDebugInfiniteRespawn(failed.module),/配置失败.*native failure/);
  assert.equal(failed.state.debugInfiniteRespawnRequested,false);
  assert.equal(failed.checkbox.checked,false);
  assert.deepEqual(failed.calls,[1]);
  assert.deepEqual(failed.saved,[['debugInfiniteRespawn','false']]);

});

test('indicator follows native debug flags, including taint after the switch is off',async()=>{
  const run=await setup();
  run.state.worldMode=true;
  run.api.syncDebugRespawnUI({debug:{infiniteRespawn:true,runTainted:true}});
  assert.equal(run.indicator.hidden,false);
  assert.equal(run.indicator.textContent,'调试：无限复活');
  run.api.syncDebugRespawnUI({debug:{infiniteRespawn:false,runTainted:true}});
  assert.equal(run.indicator.hidden,false);
  assert.equal(run.indicator.textContent,'本局使用过调试复活');
  run.api.syncDebugRespawnUI({debug:{infiniteRespawn:false,runTainted:false}});
  assert.equal(run.indicator.hidden,true);
  run.api.syncDebugRespawnUI({debug:{infiniteRespawn:true,runTainted:true}});
  run.state.worldMode=false;
  run.api.syncDebugRespawnUI({debug:{infiniteRespawn:true,runTainted:true}});
  assert.equal(run.indicator.hidden,true);
});
