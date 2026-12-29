import assert from 'node:assert/strict';
import {playSpell} from '../../../gameplay/th128/spell-world.mjs';
import {orderDrawLayers} from '../../../../ports/th128/site/runtime/draw.mjs';

function profileFor(mask){
 const b=Buffer.alloc(52232),routeBytes=1644,stats=routeBytes*8,clear=stats+1068;
 for(let i=0;i<8;++i){b.writeUInt32LE(0x00035243,i*routeBytes);b.writeUInt32LE(routeBytes,i*routeBytes+8);}
 b.writeUInt32LE(0x00025453,stats);b.writeUInt32LE(1068,stats+8);b.writeUInt32LE(0x00014443,clear);b.writeUInt32LE(38012,clear+8);
 for(let id=0;id<250;++id){const row=clear+12+id*152;b.writeUInt32LE(id,row+144);b.writeUInt32LE(id<240?id%4:4,row+148);}
 const card=clear+12+70*152;b.writeUInt32LE(mask&1?2:0,card+132);b.writeUInt32LE(mask&2?3:0,card+128);b.writeUInt32LE(mask&4?4:0,card+136);return b;
}

await playSpell(async ({configure, tick, memory, need, native}) => {
  for (let mask = 0; mask < 8; mask++) {
    configure({name: 'st_a1_1.ecl'});
    memory(profileFor(mask), (p, n) => need(native._th128_world_records_restore(p, n), 'restore profile'));
    need(native._th128_world_replay_begin(34772, 0), 'begin recording');
    let state, hud;
    for (let frame = 1; frame <= 150; frame++) {
      state = await tick(0, 0, 0, frame / 60);
      if (![2, 60, 90, 120, 150].includes(frame)) continue;
      const draws = JSON.parse(native.UTF8ToString(native._th128_world_bullet_draws()));
      assert.equal(native.UTF8ToString(native._th128_world_bullet_draw_error()), '');
      const ordered = orderDrawLayers(draws, {world: true});
      assert.equal(ordered.length, draws.length);
      hud = draws.filter(x => (x.bank === 11 && x.sprite >= 306 && x.sprite <= 311)
        || x.drawPass === 'original-spell-bonus');
    }
    assert(state.spell.active);
    assert.equal(state.spell.id, 70);
    assert.equal(state.spell.bonus, 100000);
    const labels = hud.filter(x => x.sprite === 306);
    const medals = hud.filter(x => x.script >= 4 && x.script <= 6);
    const bonus = hud.filter(x => x.drawPass === 'original-spell-bonus');
    assert.equal(labels.length, 1);
    assert.deepEqual(medals.map(x => x.sprite), [mask & 1 ? 309 : 308, mask & 2 ? 310 : 308, mask & 4 ? 311 : 308]);
    assert.deepEqual(medals.map(x => [x.x, x.y]), [[464, 57], [476, 57], [488, 57]]);
    assert.deepEqual(bonus.map(x => x.sprite), [228, 227, 227, 227, 227, 227]);
    assert.deepEqual(bonus.map(x => [x.x, x.y]), Array.from({length: 6}, (_, i) => [379 + 7 * i, 61]));
    assert(bonus.every(x => x.width === 8 && x.height === 10 && (x.flags2 & 4) && x.color === labels[0].color));
    assert.equal(state.normalRecord.started, true);
    assert.equal(state.normalRecord.frames, 150);
    assert.equal(state.normalRecord.tainted, false);
    assert.equal(state.debug.runTainted, false);
    assert.equal(state.debug.infiniteRespawn, false);
    assert.deepEqual(state.flow.gameRandom, {seed: 34772, calls: 0});
  }
});
