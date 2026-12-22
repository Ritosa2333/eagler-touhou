import assert from 'node:assert/strict';
import {test} from 'node:test';
import {originalResultModel,originalResultPacket,originalResultPage} from '../../site/runtime/sound.mjs';
import {CD,profileFixture} from './score-fixture.mjs';

test('Result restores mixed legacy spell names and localizes known cards by number',()=>{
  const profile=profileFixture(),view=new DataView(profile.buffer);
  const spell=(index,hex)=>{
    const offset=CD+12+index*152;
    profile.set(Buffer.from(hex,'hex'),offset);
    view.setUint32(offset+128,2,true);
    view.setUint32(offset+140,3,true);
  };
  spell(0,'8c8e95848175838b8369836583428362834e838c834383938176');
  spell(4,'d4c2b7fba1b8bfe1d4c2a1b9');
  const original=profile.slice();
  const base=originalResultModel(profile);
  const page={route:0,rank:0,page:1};
  const [japanese,chinese,unknown]=originalResultPage(base,page).rows;
  assert.equal(japanese.name,'月符「ルナティックレイン」');
  assert.equal(chinese.name,'月符「酷月」');
  assert.deepEqual(japanese.counters,[0,2,3]);
  assert.match(japanese.text,/0\/\s*2\/\s*3$/);
  assert.equal(unknown.known,false);

  const localized=originalResultModel(profile,{0:'月符「狂雨」',8:'未遇到的符卡'});
  const rows=originalResultPage(localized,page).rows;
  assert.equal(rows[0].name,'月符「狂雨」');
  assert.equal(rows[1].name,chinese.name);
  assert.equal(rows[2].known,false);
  assert.doesNotMatch(rows[2].text,/未遇到的符卡/);
  assert.deepEqual(originalResultPacket(localized),originalResultPacket(base));
  assert.deepEqual(profile,original);
});
