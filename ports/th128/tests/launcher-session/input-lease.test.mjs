import test from 'node:test';
import assert from 'node:assert/strict';
import {mountLauncherSession} from '../../site/runtime/launcher-session.mjs';
import {mountWebInput} from '../../site/runtime/web-input.mjs';
import {environment} from '../web-input/surface.mjs';
import {fakeWindow,envelope,flush} from './environment.mjs';

test('same-origin input delivers a mapped physical key and clears it on blur',async()=>{
 const env=fakeWindow({referrer:'https://game.example/launcher'}),calls=[];
 let holding=false;
 const session=mountLauncherSession({window:env.win,hooks:{configure(){},launch(){},keyboard:value=>calls.push(value),exit(){}}});
 const send=(...args)=>env.send(envelope(...args),{origin:env.win.location.origin});
 const context={protocol:'eagler-touhou/1',game:'th128',epoch:41,origin:env.win.location.origin,target:env.win,launched:true,spectator:false};
 const bridge=env.win.__eaglerKeyboardInputBridge;
 const transition=down=>({code:'ArrowLeft',key:'ArrowLeft',keyCode:37,location:0,down});
 env.win.__eaglerKeyboardMapping={...context,schema:bridge.schema,supports:()=>true,
  clear(){if(!holding)return [];holding=false;return [transition(false)];},
  map(event,down){if(event.code!=='KeyA')return null;holding=down;return [transition(down)];}};
 session.markReady();send('configure','cfg',{music:'none'});await flush();send('launch','run');await flush();
 try{
  assert.equal(bridge.submit(envelope('keyboard',null,{code:'KeyA',down:true,inputSource:'physical',key:'a',keyCode:65})),true);
  assert.deepEqual(calls.map(({code,down})=>[code,down]),[['ArrowLeft',true]]);
  env.win.dispatchEvent({type:'blur'});
  assert.deepEqual(calls.slice(1).map(({code,down})=>[code,down]),[['ArrowLeft',false]]);
 }finally{await session.dispose();}
 assert.equal(env.win.__eaglerKeyboardInputBridge,undefined);
});
test('a parent keyboard lease clears without releasing a physical game key',async()=>{
 const env=environment(),bridge=fakeWindow(),held=new Set(),owner=Symbol('launcher');let input;
 env.window.addEventListener('keydown',event=>{if(input.acceptKeyDown(event))held.add(event.code);});
 env.window.addEventListener('keyup',event=>{if(input.acceptKeyUp(event))held.delete(event.code);});
 input=mountWebInput({...env});
 const session=mountLauncherSession({window:bridge.win,document:bridge.win.document,location:bridge.win.location,hooks:{
  configure:async()=>{},launch:async()=>{},keyboard({down,code}){const keys=new Set(input.readKeySource(owner));if(down)keys.add(code);else keys.delete(code);input.setKeySource(owner,[...keys]);},
  keyboardClear(){input.clearKeySource(owner);},exit(){input.clearKeySource(owner);}
 }});
 session.markReady();bridge.send(envelope('configure','cfg',{music:'ogg'}));await flush();bridge.send(envelope('launch','launch'));await flush();
 env.key('keydown','KeyZ');bridge.send(envelope('keyboard','down',{down:true,code:'KeyZ'}));await flush();bridge.send(envelope('keyboard-clear','clear'));await flush();
 assert(held.has('KeyZ'));env.key('keyup','KeyZ');assert.equal(held.size,0);await session.dispose();input.dispose();
});
test('the Launcher forwards left Ctrl but not right Ctrl through the web input owner',async()=>{
 const env=environment(),bridge=fakeWindow(),held=new Set(),owner=Symbol('launcher');
 const input=mountWebInput({...env});
 env.window.addEventListener('keydown',event=>{if(input.acceptKeyDown(event))held.add(event.code);});
 env.window.addEventListener('keyup',event=>{if(input.acceptKeyUp(event))held.delete(event.code);});
 const session=mountLauncherSession({window:bridge.win,hooks:{configure(){},launch(){},keyboard({down,code}){
  input.setKeySource(owner,down?[code]:[]);
 },keyboardClear(){input.clearKeySource(owner);},exit(){input.clearKeySource(owner);}}});
 session.markReady();bridge.send(envelope('configure','cfg',{music:'ogg'}));await flush();bridge.send(envelope('launch','launch'));await flush();
 try{
  bridge.send(envelope('keyboard','left-down',{down:true,code:'ControlLeft'}));await flush();assert.deepEqual([...held],['ControlLeft']);
  bridge.send(envelope('keyboard','left-up',{down:false,code:'ControlLeft'}));await flush();assert.deepEqual([...held],[]);
  bridge.send(envelope('keyboard','right-down',{down:true,code:'ControlRight'}));await flush();assert.deepEqual([...held],[]);
 }finally{await session.dispose();input.dispose();}
});
test('parent exit cancels its own key without cancelling an independent touch pointer',async()=>{
 const env=environment(),bridge=fakeWindow(),held=new Set(),owner=Symbol('launcher');let input;
 env.window.addEventListener('keydown',event=>{if(input.acceptKeyDown(event))held.add(event.code);});
 env.window.addEventListener('keyup',event=>{if(input.acceptKeyUp(event))held.delete(event.code);});
 input=mountWebInput({...env});
 const session=mountLauncherSession({window:bridge.win,document:bridge.win.document,location:bridge.win.location,hooks:{
  configure:async()=>{},launch:async()=>{},keyboard({down,code}){input.setKeySource(owner,down?[code]:[]);},
  keyboardClear(){input.clearKeySource(owner);},exit(){input.clearKeySource(owner);}
 }});
 session.markReady();bridge.send(envelope('configure','cfg',{music:'ogg'}));await flush();bridge.send(envelope('launch','launch'));await flush();
 const button=env.find(input.layer,'data-web-action','freeze');env.emit(button,'pointerdown',1);
 bridge.send(envelope('keyboard','down',{down:true,code:'KeyX'}));await flush();bridge.send(envelope('exit','exit'));await flush();assert(held.has('KeyX'));
 env.emit(button,'pointerup',1);assert.equal(held.size,0);input.dispose();
});
