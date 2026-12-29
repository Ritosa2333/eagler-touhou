import assert from 'node:assert/strict';
import test from 'node:test';
import {launchWorld} from '../../input/th128/world-launch.mjs';
import {bootPlay} from '../../runtime/th128/play.mjs';

const {incomingCarryRoute,canRestoreCarryScalars}=await bootPlay({expose:['incomingCarryRoute','canRestoreCarryScalars']});
const ordinaryStages=[1,2,4,6,7,9,11,12,14];
const terminalStages=[3,5,8,10,13,15];

test('terminal gate is exact, token/capability-gated, and separate from ordinary transitions',()=>{
  for(const stage of terminalStages){
    assert.equal(incomingCarryRoute(stage,9,{terminalCarry:true}),'terminal');
    assert.equal(incomingCarryRoute(stage,0,{terminalCarry:true}),null);
    assert.equal(incomingCarryRoute(stage,9,{terminalCarry:false}),null);
    assert.equal(incomingCarryRoute(stage,9,{}),null);
    assert.equal(canRestoreCarryScalars('terminal',false),true);
    assert.equal(canRestoreCarryScalars('terminal',true),true);
  }
  for(const stage of ordinaryStages){
    assert.equal(incomingCarryRoute(stage,9,{terminalCarry:true}),'ordinary');
    assert.equal(incomingCarryRoute(stage,9,{}),'ordinary');
    assert.equal(canRestoreCarryScalars('ordinary',true),true);
    assert.equal(canRestoreCarryScalars('ordinary',false),false);
  }
  for(const stage of [0,16])assert.equal(incomingCarryRoute(stage,9,{terminalCarry:true}),null);
  assert.equal(canRestoreCarryScalars(null,true),false);
});

const carrySteps = [
  'bind_stage_carry_target', 'restore_stage_carry_random', 'enable_stage_transition',
  'restore_stage_carry', 'acknowledge_stage_transition',
];
for (const target of [2, 3]) {
  for (const failure of [...carrySteps, null]) {
    const outcome = failure ? 'keeps the token when ' + failure + ' fails' : 'clears the token after native acknowledgement';
    test('stage ' + target + ' ' + outcome, async () => {
      const calls = [];
      let launch;
      const run = await launchWorld({
        carryToken: 9,
        beforeLaunch({module, selection, state}) {
          launch = selection;
          if (target === 3) {
            Object.assign(selection.stage, {id: 3, ecl: 'st_a1_3.ecl', message: 'st_a1_3.msg'});
            const capabilities = JSON.parse(module._th128_world_flow_capabilities());
            module._th128_world_flow_capabilities = () => JSON.stringify({...capabilities, terminalCarry: true});
          }
          for (const step of carrySteps) {
            module['_th128_world_' + step] = (...args) => {
              const value = step === 'enable_stage_transition' ? args[2] : args[0];
              calls.push([step, value, state.pendingCarryToken]);
              return step === failure ? 0 : 1;
            };
          }
        },
      });
      if (failure) await assert.rejects(run.finished, /token was retained/);
      else await run.finished;
      const expected = failure ? carrySteps.slice(0, carrySteps.indexOf(failure) + 1) : carrySteps;
      assert.deepEqual(calls, expected.map(step => [step, step === 'enable_stage_transition' ? target : 9, 9]));
      assert.equal(run.state.pendingCarryToken, failure ? 9 : 0);
      assert.equal(launch.carryToken, failure ? 9 : undefined);
    });
  }
}
