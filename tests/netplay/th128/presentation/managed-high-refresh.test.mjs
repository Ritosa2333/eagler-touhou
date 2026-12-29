import assert from 'node:assert/strict';
import {test} from 'node:test';
import * as view from '../../../../ports/th128-mp/runtime/managed-view.mjs';
import {createMatchClock} from '../../../../ports/th128-mp/runtime/match-clock.mjs';
const step=1000/60,unit={id:4000000,drawPass:'player',x:0,y:20,layer:12};
const scene=(frame,revision=0,stage=3,background=0)=>({frame,revision,stage,background});
const paint=(owner,stamp,frame,x,revision=0,stage=3,alpha=.5,background=0)=>{
 const t=scene(frame,revision,stage,background);
 owner.capture(t,[{...unit,x}]);return owner.sample(alpha).records[0].x;
};
test('each player chooses its own presentation rate on a 180 Hz display',()=>{
 const low=view.createManagedBattlePresentation(true),high=view.createManagedBattlePresentation(false);
 let limited=0,full=0,logical=0;const clock=createMatchClock({stepFrame:()=>{logical++;return {advanced:true};}});
 for(let i=0;i<180;i++){
  const now=i*1000/180;clock.advance(now,true);
  if(low.allow(now)){limited++;low.painted(now);}
  if(high.allow(now)){full++;high.painted(now);}
 }
 assert.equal(limited,60);assert.equal(full,180);assert.equal(logical,59);
 assert.equal(view.createManagedBattlePresentation().high,false,'missing configuration is locked');
});
test('interpolates only consecutive draws; rollback, pause, stage and background epoch changes snap',()=>{
 const v=view.createManagedBattlePresentation(false);
 assert.equal(paint(v,0,0,0),0);assert.equal(paint(v,1,1,6),3);
 assert.equal(v.sample(.75).records[0].x,4.5);
 assert.equal(paint(v,2,1,50,1),50,'rollback at same frame invalidates the older state');
 assert.equal(paint(v,3,2,56,1),53);
 assert.equal(paint(v,4,4,68,1),68,'missed simulation step is not synthesized');
 assert.equal(paint(v,5,5,74,1,4),74,'do not cross a stage boundary');
 v.reset();assert.equal(paint(v,6,6,80,1,4),80,'resume starts from the live frame');
 assert.equal(paint(v,7,6,81,1,4,.5,1),81,'same frame with new background needs a new snapshot');
});
test('match display phase is read-only and waits at the current pose when inputs are late',()=>{
 let ready=false,ticks=0;
 const c=createMatchClock({stepFrame:()=>{if(ready)ticks++;return {advanced:ready,reason:'waiting-input'};}});
 c.advance(0,true);c.advance(step/3,true);assert.ok(Math.abs(c.presentationPhase()-1/3)<1e-9);
 c.advance(step,true);assert.equal(c.presentationPhase(),1);assert.equal(ticks,0);
 ready=true;c.input();assert.equal(c.presentationPhase(),0);assert.equal(ticks,1);
 c.reset();assert.equal(c.presentationPhase(),1);
});
