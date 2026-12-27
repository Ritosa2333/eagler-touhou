import {test} from 'vitest';
import assert from 'node:assert/strict';
import {createDecisionStore} from '../../app/models/decisions.ts';
import {createGameUpdatePrompt} from '../../app/models/game-update-prompt.ts';

const flush = async () => {for(let i=0;i<20;i++)await Promise.resolve();};
function fixture() {
  const decisions=createDecisionStore(), restarts=[], errors=[];
  let context={product:'th06',gameVersion:'original',epoch:1}, availability='ready';
  const prompt=createGameUpdatePrompt({decisions,translate:key=>key,current:()=>context,availability:()=>availability,
    restart:async value=>{restarts.push(value);},onError:error=>errors.push(error)});
  return {decisions,prompt,restarts,errors,get context(){return context;},set context(value){context=value;},
    set availability(value){availability=value;}};
}
test('completed code and DATA downloads share one two-choice prompt, with next launch preserving the current game',async()=>{
  const f=fixture();f.prompt.ready(f.context);f.prompt.ready(f.context);await flush();
  const request=f.decisions.getSnapshot();
  assert.equal(request.confirmText,'update.restartNow');assert.equal(request.cancelText,'update.nextLaunch');
  assert.equal(request.secondaryText,undefined);
  f.decisions.resolve('cancel');await flush();f.prompt.ready(f.context);await flush();
  assert.deepEqual(f.restarts,[]);assert.equal(f.decisions.getSnapshot(),null);f.prompt.dispose();
});
test('immediate restart belongs only to the exact product, version and epoch that displayed the update',async()=>{
  for(const changed of [null,{product:'th07'},{gameVersion:'beauty'},{epoch:2}]){
    const f=fixture();f.prompt.ready(f.context);await flush();
    if(changed)f.context={...f.context,...changed};
    f.decisions.resolve('confirm');await flush();
    assert.equal(f.restarts.length,changed?0:1);f.prompt.dispose();
  }
});
test('updates wait for existing decisions and game operations, then remain available',async()=>{
  const f=fixture(),other=f.decisions.askDecision({message:'existing'});
  f.prompt.ready(f.context);await flush();assert.equal(f.decisions.getSnapshot().message,'existing');
  f.availability='busy';f.decisions.resolve('cancel');await other;await flush();assert.equal(f.decisions.getSnapshot(),null);
  f.availability='ready';f.prompt.flush();await flush();assert.equal(f.decisions.getSnapshot().title,'update.readyTitle');
  f.decisions.resolve('confirm');await flush();assert.equal(f.restarts.length,1);f.prompt.dispose();
});
test('late downloads and disposed prompts never restart a replacement game',async()=>{
  const f=fixture(),old=f.context;f.context={...old,epoch:2};f.prompt.ready(old);await flush();
  assert.equal(f.decisions.getSnapshot(),null);
  f.prompt.ready(f.context);await flush();f.prompt.dispose();assert.equal(f.decisions.getSnapshot(),null);f.decisions.resolve('confirm');await flush();
  assert.deepEqual(f.restarts,[]);
});
test('an update popup closes when its game exits without dismissing another decision',async()=>{
  const f=fixture();f.prompt.ready(f.context);await flush();assert.ok(f.decisions.getSnapshot());
  f.context=null;f.prompt.flush();await flush();assert.equal(f.decisions.getSnapshot(),null);
  assert.deepEqual(f.restarts,[]);f.prompt.dispose();
});
test('saving on Back takes priority, and staying in the same game restores the unanswered update', async () => {
  const f = fixture();
  f.prompt.ready(f.context);
  await flush();
  assert.equal(f.decisions.getSnapshot()?.title, 'update.readyTitle');

  f.availability = 'saving';
  f.prompt.flush();
  await flush();
  const save = f.decisions.askDecision({message: 'save failed'});
  assert.equal(f.decisions.getSnapshot()?.message, 'save failed');
  f.prompt.ready(f.context);
  await flush();
  f.decisions.resolve('cancel');
  assert.equal(await save, 'cancel');
  await flush();
  assert.equal(f.decisions.getSnapshot(), null);

  f.availability = 'ready';
  f.prompt.flush();
  await flush();
  assert.equal(f.decisions.getSnapshot()?.title, 'update.readyTitle');
  f.decisions.resolve('confirm');
  await flush();
  assert.deepEqual(f.restarts, [f.context]);
  f.prompt.dispose();
});

test('a completed exit drops the old update and a delayed download cannot replace the new one', async () => {
  const f = fixture(), old = f.context;
  f.prompt.ready(old);
  await flush();
  f.availability = 'saving';
  f.prompt.flush();
  await flush();
  assert.equal(f.decisions.getSnapshot(), null);
  const save = f.decisions.askDecision({message:'save failed'});
  f.context = null;
  f.prompt.flush();
  await flush();
  assert.equal(f.decisions.getSnapshot()?.message, 'save failed');
  f.decisions.resolve('secondary');
  assert.equal(await save, 'secondary');

  f.availability = 'ready';
  f.context = {...old, epoch: 2};
  f.prompt.ready(f.context);
  f.prompt.ready(old);
  await flush();
  assert.equal(f.decisions.getSnapshot()?.title, 'update.readyTitle');
  f.decisions.resolve('confirm');
  await flush();
  assert.deepEqual(f.restarts, [f.context]);
  f.prompt.dispose();
});
