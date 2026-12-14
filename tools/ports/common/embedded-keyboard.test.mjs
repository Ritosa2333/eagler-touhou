import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const identity={protocol:'eagler-touhou/1',epoch:7,origin:'https://launcher.invalid'};
test('embedded TH06 and TH07 bridges accept IME directions and preserve editor ownership',()=>{
 for(const game of ['th06','th07']){
  const html=readFileSync(new URL('../../../ports/'+game+'/resources/shell.html',import.meta.url),'utf8');
  const start=html.indexOf('      // BEGIN SHARED BROWSER KEYBOARD OWNERS'),end=html.indexOf('      // END SHARED BROWSER KEYBOARD OWNERS',start);
  assert.ok(start>=0&&end>start);
  const create=runInNewContext(html.slice(start,end)+'\ncreateKeyboardInputBridge;'),target={},events=[];
  target.__eaglerKeyboardMapping={schema:'eagler-touhou/keyboard-input/1',...identity,game,supports:()=>true,
   map:(raw,down)=>[{code:raw.code,key:raw.key,keyCode:229,location:0,down}],clear:()=>[]};
  const bridge=create({target,...identity,game,ready:()=>true,dispatch:(e,down)=>events.push([e.code,down]),reset:()=>{}});
  const raw={code:'ArrowUp',key:'ArrowUp',keyCode:229,isComposing:true};
  assert.equal(bridge.event(raw,true),true);assert.equal(bridge.keyDown('ArrowUp'),true);
  assert.equal(bridge.event({...raw,target:{closest:()=>({})}},true),false);
  assert.equal(bridge.event(raw,false),true);assert.equal(bridge.keyDown('ArrowUp'),false);
  assert.deepEqual(events,[['ArrowUp',true],['ArrowUp',false]]);
 }
});
