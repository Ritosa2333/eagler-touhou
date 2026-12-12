import {test} from 'node:test';
import assert from 'node:assert/strict';
import {audioSource as fixed} from '../../ports/th02/scripts/pmd-source.mjs';
import {audioSource as chained} from '../../ports/th04/scripts/pmd-source.mjs';
import {extractOriginalEffectBank, extractOriginalPmd, pmdHeaderHash} from '../families/pc98/pmd-archives.mjs';
import {OriginalSfx} from '../families/pc98/original-sfx.mjs';

function archive(encrypted) {
  const data = new Uint8Array(128);
  const table = new Uint8Array(64);
  const dir = new DataView(table.buffer);
  const tracks = [['TITLE.M', [1,2,3]], ['TEST.EFC', [4,5,6]]];
  for (const [index, [name, bytes]] of tracks.entries()) {
    const pos = index*32, offset = 96 + 8*index;
    dir.setUint16(pos, 1, true);
    table[pos+2] = 0x12;
    table.set([...name].map(c => c.charCodeAt(0) ^ (encrypted ? 0 : 255)), pos+3);
    if (encrypted) {
      dir.setUint16(pos+16, bytes.length, true);
      dir.setUint16(pos+18, bytes.length, true);
      dir.setUint32(pos+20, offset, true);
    } else {
      dir.setUint32(pos+16, bytes.length, true);
      dir.setUint32(pos+20, bytes.length, true);
      dir.setUint32(pos+24, offset, true);
    }
    data.set(bytes.map(byte => byte ^ 0x12), offset);
  }
  if (encrypted) {
    data[0] = table.length;
    let key = data[6] = 71;
    for (const [i, value] of table.entries()) {
      data[16+i] = value ^ key;
      key = (key-value)&255;
    }
  } else data.set(table);
  return data;
}

for (const [source, folder, encrypted] of [[fixed,'HUMAROKU',false], [chained,'GENSO',true]]) {
  test(folder+' uses the same disk source for music and effects', () => {
    const files = new Set();
    const disk = {find(path){files.add(path); return path;}, read(){return archive(encrypted);}};
    const track = Uint8Array.of(1,2,3);
    assert.deepEqual(extractOriginalPmd(source,disk).get(pmdHeaderHash(track)), {name:'title.m', bytes:track});
    assert.deepEqual(extractOriginalEffectBank(source,disk), {name:'test.efc',bytes:Uint8Array.of(4,5,6)});
    assert.equal(files.size, encrypted ? 2 : 1);
    assert.ok([...files].every(name=>name.startsWith(folder+'/')));
    assert.equal(source.driver, folder+'/PMD.COM');
    const events = [], clock = {currentTime:0};
    const player = new OriginalSfx(clock,{port:{}},{postMessage:e=>events.push(e.id)},source.effectInterval);
    player.play(1);
    clock.currentTime = 0.05;
    player.play(1);
    player.play(2);
    clock.currentTime = 0.13;
    player.play(1);
    assert.deepEqual(events,encrypted ? [1,1,2,1] : [1,2,1]);
  });
}

test('a new disk supplies its own directory reader', () => {
  const source = { *entries(){yield ['mock.efc',Uint8Array.of(9)];} };
  assert.deepEqual(extractOriginalEffectBank(source,{}).bytes,Uint8Array.of(9));
  assert.equal(extractOriginalPmd(source,{}).size,0);
});
