import {application} from '../helpers/application.mjs';
import {entry, loadGame} from '../port.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const {TitleScenes} = await loadGame('src/title-scenes.mjs');

test('pause Save Replay seals the run and goes directly to the pause-context save page',()=>{
 const model=new TitleScenes();model.enter('pause-confirm',0,{readyAt:0});
 let sealed=0,cleared=0;
 model.finish=()=>assert.fail('Save Replay must not enter death/score/continue results');
 const context={session:{recorder:{finishStage:()=>sealed++}},pendingResult:null,
  resultData:()=>({mode:'start',clear:false,canSaveReplay:true}),recordClear(){},stopEffects(){},saveProfile(){},
  profile:{data:{lastName:'PLAYER'}},model,clearKeys:()=>cleared++};
 application(entry,context).run('completeRun(false,{saveOnly:true});');
 assert.equal(sealed,1);assert.equal(cleared,1);assert.equal(model.state.scene,'replay-save');
 assert.equal(model.state.nameContext,'pause');assert.equal(model.state.name,'PLAYER');
});
