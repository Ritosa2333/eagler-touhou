import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {encodeTh19Replay,th19StreamFrame} from '../../../ports/th19/web/sdl-runtime/th19-recording.mjs';

test('viewer uses existing replay commands, isolates game input, and preserves version rejection',async t=>{
 const build='a'.repeat(64),config={protocol:1,build,seed:1,difficulty:1,characters:[0,1],delay:0,rollback:true,rules:[0,1,1,4,4,1,1,0,0]};
 const input={keys:0,direct:0,x:0,y:0};
 const tape=encodeTh19Replay({kind:'versus',config,build,seed:1,frames:1,startedAt:0},th19StreamFrame(0,input,input,{played:true}));
 const nodes=new Map(),commands=[],handlers={};let iframe;
 const node=id=>{if(!nodes.has(id))nodes.set(id,{textContent:'',disabled:true,value:'1',append:f=>iframe=f});return nodes.get(id);};
 const location=new URL('http://127.0.0.1:1234/token/');
 const document={getElementById:node,createElement:()=>({contentWindow:{postMessage(m){commands.push(m);queueMicrotask(()=>handlers.message({origin:location.origin,source:iframe.contentWindow,data:{...m,ok:true,playback:{frame:0,total:1,paused:m.action==='pause'}}}));}}})};
 const window={addEventListener:(name,fn)=>handlers[name]=fn};
 Object.assign(globalThis,{window,document,location});
 t.after(()=>{delete globalThis.window;delete globalThis.document;delete globalThis.location;});
 t.mock.method(globalThis,'fetch',async()=>({ok:true,json:async()=>({build,hasReplay:true,config:{gameData:{source:'content/th19.dat'},music:{ogg:{base:'content/music/',files:[]}}}}),arrayBuffer:async()=>tape.buffer}));
 const viewer = new URL('../../../ports/th19/tools/replay/viewer.mjs',import.meta.url);
 const hooks=registerHooks({resolve(name,context,next){
  if(context.parentURL===viewer.href && name==='./runtime/th19-recording.mjs'){
   return {url:new URL('../../../ports/th19/web/sdl-runtime/th19-recording.mjs',import.meta.url).href,shortCircuit:true};
  }
  return next(name,context);
 }});
 try {await import(viewer);} finally {hooks.deregister();}
 const epoch=Number(new URL(iframe.src).searchParams.get('runtimeEpoch'));
 await handlers.message({origin:location.origin,source:iframe.contentWindow,data:{protocol:'eagler-touhou/1',game:'th19',epoch,event:'ready'}});
 assert.deepEqual(commands.map(c=>c.command),['configure','write','playback']);
 assert.equal(commands[0].options.replayViewer,true);
 assert.equal(commands[0].options.touchEnabled,false);
 assert.equal(commands[2].action,'open');
 assert.deepEqual(Uint8Array.from(commands[1].bytes),tape);
 assert.equal(node('play').disabled,false);
 await node('pause').onclick();assert.equal(commands.at(-1).action,'pause');
 await node('restart').onclick();assert.deepEqual(commands.slice(-2).map(c=>c.action),['seek','play']);
 const wrong=encodeTh19Replay({kind:'versus',config:{...config,build:'b'.repeat(64)},build:'b'.repeat(64),seed:1,frames:1,startedAt:0},th19StreamFrame(0,input,input,{played:true}));
 node('file').files=[{size:wrong.length,arrayBuffer:async()=>wrong.buffer}];
 const count=commands.length;await node('file').onchange();assert.equal(commands.length,count);assert.match(node('error').textContent,/版本不同/);
});
