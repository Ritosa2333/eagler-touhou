import assert from 'node:assert/strict';
import {test} from 'node:test';
import * as run from '../../../../ports/th128-mp/runtime/managed-run.mjs';
import * as view from '../../../../ports/th128-mp/runtime/managed-view.mjs';

test('one controller edge per native menu key, no held confirmation on entering a menu',()=>{
 const events=[],owner=run.createManagedMenuInput(code=>events.push(code));
 owner.gamepad(['KeyZ','Escape'],false);assert.deepEqual(events,['Escape']);
 owner.gamepad(['KeyZ','Escape'],true);assert.deepEqual(events,['Escape']);
 owner.gamepad([],true);owner.gamepad(['ArrowDown','KeyZ'],true);owner.gamepad(['ArrowDown','KeyZ'],true);
 assert.deepEqual(events,['Escape','ArrowDown','KeyZ']);
 owner.gamepad([],true);owner.gamepad(['KeyX'],true);assert.equal(events.at(-1),'KeyX');
});
test('touch pause, joystick, both fire-toggle edges and cancel reach the menu',()=>{
 const events=[],owner=run.createManagedMenuInput(code=>events.push(code));
 const base={escapeSerial:0,bombSerial:0,joystickX:0,joystickY:0,fireEnabled:false};
 owner.touch({...base,escapeSerial:1},false);
 const menu={...base,escapeSerial:1,joystickY:25000};
 owner.touch(menu,true);owner.touch(menu,true);
 owner.touch({...menu,fireEnabled:true},true);owner.touch({...menu,fireEnabled:false},true);
 owner.touch({...menu,bombSerial:1},true);
 assert.deepEqual(events,['Escape','ArrowDown','KeyZ','KeyZ','KeyX']);
});
test('starting a new bank load retires the old scene before its textures can change',()=>{
 const global=new AbortController(),oldMatch=new AbortController(),newMatch=new AbortController();
 const owner=view.createManagedBattleBanks(global.signal);
 const old=owner.claim(oldMatch.signal);assert.equal(owner.canDraw(old),false);owner.ready(old);assert.equal(owner.canDraw(old),true);
 const next=owner.claim(newMatch.signal);
 assert.ok(old.signal.aborted);assert.ok(!oldMatch.signal.aborted,'the old simulation is not aborted by a render lease');
 assert.equal(owner.canDraw(old),false);assert.equal(owner.canDraw(next),false);
 assert.throws(()=>owner.ready(old));owner.ready(next);assert.equal(owner.canDraw(next),true);
 owner.retire();assert.equal(owner.canDraw(next),false);assert.ok(next.signal.aborted);
});
test('direct touch swipes, taps and two-finger cancel also work without a joystick',()=>{
 const events=[],owner=run.createManagedMenuInput(code=>events.push(code));
 const contact=(type,id,x,y,menu=true)=>owner.direct({type,id,x,y},menu);
 assert.equal(contact('down',1,.5,.5,false),false);
 assert.equal(contact('down',1,.5,.5),true);
 contact('move',1,.5,.61);contact('up',1,.5,.61);
 contact('down',2,.6,.3);contact('up',2,.6,.3);
 contact('down',3,.6,.3);contact('down',4,.7,.4);contact('up',3,.6,.3);contact('up',4,.7,.4);
 contact('down',5,.6,.3);contact('cancel',5,.6,.3);
 assert.deepEqual(events,['ArrowDown','KeyZ','KeyX']);
});

test('cancelled menu touches release directions and fire but do not replay consumed serials',()=>{
 const sent=[],owner=run.createManagedMenuInput(code=>sent.push(code));
 const value={joystickX:0,joystickY:25000,fireEnabled:true,bombSerial:0,escapeSerial:1};
 owner.touch(value,false);
 owner.direct({type:'down',id:3,x:.1,y:.5},true);
 owner.clearDirect();
 owner.direct({type:'up',id:3,x:.1,y:.5},true);
 owner.touch(value,true);
 assert.deepEqual(sent,['Escape','ArrowDown','KeyZ']);
});
