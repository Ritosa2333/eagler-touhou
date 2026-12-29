import test from 'node:test';
import assert from 'node:assert/strict';
import {bootPlay} from '../../runtime/th128/play.mjs';
import {OriginalMainMenuController} from '../../../ports/th128/site/runtime/sound.mjs';

for(const code of ['ArrowDown','KeyZ','Enter','KeyX','ShiftLeft']){
  test(`released postrun ${code} cannot remain held after Main adoption`,async()=>{
    const {state,suppressedKeys,key,receipts}=await bootPlay({expose:['suppressedKeys']});
    const released=[],nativeInputs=[];
    key('keydown',code);
    key('keydown','ArrowLeft');
    receipts.length=0;
    state.normalPostrun={input:{up:value=>released.push(value)}};
    suppressedKeys.add(code);suppressedKeys.add('ArrowLeft');
    key('keyup',code);
    assert.deepEqual(receipts,[]);
    assert.deepEqual(released,[code]);assert.deepEqual([...state.pressed],['ArrowLeft']);
    assert.deepEqual([...suppressedKeys],['ArrowLeft']);
    const module={UTF8ToString:value=>value,_th128_title_menu_state:()=>JSON.stringify({ready:1,transitioning:0,page:0}),
      _th128_tick:()=>1,_th128_title_main_input:(held,pressed)=>{nativeInputs.push({held,pressed});return 1;}};
    const main=new OriginalMainMenuController({module,prepare:async()=>{},consumeSound:async()=>{},consumeMusic:async()=>{},syncText:async()=>{}});
    state.normalPostrun=null;main.adoptHeld(state.pressed);await main.step();
    assert.deepEqual(nativeInputs,[{held:0x40,pressed:0}]);main.dispose();
  });
}
