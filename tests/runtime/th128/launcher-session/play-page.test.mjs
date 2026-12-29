import test from 'node:test';
import assert from 'node:assert/strict';
import {createPageLaunchContext} from '../../../../ports/th128/site/runtime/page-launch-context.mjs';
import {bootPlay} from '../play.mjs';

async function bind(config={},worldMode=true){
 const notices=[],c=createPageLaunchContext({config,onPresented:value=>notices.push(value)});
 const counts={audio:0,ending:0,renderer:0};
 const api=await bootPlay({worldMode,launcherContext:c,expose:['finishLauncherStartup','noteLauncherPresentation','draw','highFramerateEnabled'],
  replace:{stopAudio:()=>counts.audio++,cancelOriginalEnding:()=>counts.ending++}});
 api.state.loading=4;
 api.state.renderer={dispose(){counts.renderer++;}};
 api.state.controller=new AbortController();
 return {c,api,counts,notices};
}
test('the real bound page input hook uses source ownership while physical Z stays held',async()=>{
 const b=await bind(),e=b.api;b.api.finishLauncherStartup();const runtime=await b.c.waitRuntime();
 e.key('keydown','KeyZ');runtime.keyboard({down:true,code:'KeyZ'});runtime.clearInput();assert(e.state.pressed.has('KeyZ'));
 e.key('keyup','KeyZ');assert.deepEqual(e.receipts,[[1,1,0],[0,0,1]]);e.input.dispose();
});
test('runtime readiness fails when loadVariant did not adopt an active native module',async()=>{
 const b=await bind(),e=b.api;e.state.active=false;b.api.finishLauncherStartup();await assert.rejects(b.c.waitRuntime(),/ready|startup|title/i);e.input.dispose();
});
test('actual page cleanup cancels loading and input and disposes renderer and audio',async()=>{
 const b=await bind(),e=b.api;b.api.finishLauncherStartup();b.c.abort();
 assert.equal(e.state.loading,5);assert.equal(e.state.active,false);assert.equal(e.state.launcherExited,true);assert.equal(e.state.controller.signal.aborted,true);
 assert.equal(b.counts.renderer,1);assert.equal(b.counts.audio,1);assert.equal(b.counts.ending,1);b.c.abort();assert.equal(b.counts.renderer,1);
});
test('configuration reaches the real presentation cadence and touch visibility hooks',async()=>{
 const b=await bind({options:{limitPresentationTo60:true,touchEnabled:false}}),e=b.api;
 assert.equal(e.highFramerateEnabled,false);assert.equal(e.input.layer,null);e.input.dispose();
 const free=await bind({options:{limitPresentationTo60:false,touchEnabled:true}});
 assert.equal(free.api.highFramerateEnabled,true);assert.equal(free.api.input.layer,null);free.api.input.dispose();
});
test('first-frame follows a changed actual render serial, never startup completion alone',async()=>{
 const b=await bind(),e=b.api;b.api.finishLauncherStartup();assert.deepEqual(b.notices,[]);
 e.state.presentationSerial=4;b.api.noteLauncherPresentation(4);assert.deepEqual(b.notices,[]);
 e.state.presentationSerial=5;b.api.noteLauncherPresentation(4);assert.deepEqual(b.notices,[true]);e.input.dispose();
});
test('a completed exit prevents later physical input from reaching the old runtime',async()=>{
 const b=await bind(),e=b.api;b.api.finishLauncherStartup();b.c.abort();const calls=e.receipts.length;e.key('keydown','KeyZ');e.key('keyup','KeyZ');
 assert.equal(e.state.pressed.size,0);assert.equal(e.receipts.length,calls);
});

test('real title draw issues a render serial for nonempty records while preserving the original FPS return value',async()=>{
 const b=await bind({},false),e=b.api;b.api.finishLauncherStartup();let count=0;const draws=[];
 Object.assign(e.state.module,{_th128_error:()=>"",_th128_title_menu_state:()=>JSON.stringify({page:0,selection:0,ready:1,transitioning:0}),HEAPU8:new Uint8Array(160),_th128_draw_count:()=>count,_th128_draw_ptr:()=>0,_th128_draw_stride:()=>160,_th128_frame:()=>1});
 e.state.renderer.render=records=>draws.push(records.length);
 const draw=e.draw;
 assert.equal(draw(),false);b.api.noteLauncherPresentation(0);assert.deepEqual(b.notices,[]);
 count=1;assert.equal(draw(),false);b.api.noteLauncherPresentation(0);assert.deepEqual(b.notices,[true]);assert.deepEqual(draws,[0,1]);e.input.dispose();
});
