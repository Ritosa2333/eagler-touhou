import assert from 'node:assert/strict';
import test from 'node:test';
import {openProfile, type6, type30} from './bullet-profiles.mjs';

for (const record of [type6, type30]) {
  test(`type${record.type} is submitted exactly once and freed even on native rejection`, async () => {
    for (const accept of [true, false]) {
      const run = await openProfile(record, {}, accept);
      if (accept) await run.finished;
      else await assert.rejects(run.finished, /reject/i);
      assert.equal(run.uploads.length, 1);
      assert.equal(run.uploads[0].bytes, record.hex);
      assert.ok(run.freed.includes(run.uploads[0].pointer));
    }
  });
  test(`type${record.type} rejects corrupt provenance, metadata and bytes before native upload`, async () => {
    const variants = record.type === 6 ? [
      {type:7},
      {schema:'other'},
      {sourceExeSha256:'wrong'},
      {sourceAddress:'0x004b2b90'},
      {bytes:287},
      {sha256:'0'.repeat(64)},
      {script:42},
      {secondaryScript:1},
      {hitboxSize:4.001},
      {auxiliarySize:15},
      {appearance:2},
      {selector:8},
      {freezePolicy:1},
      {opaque114:31},
      {identitySpriteRemap:true},
      {supportedTypes:[6,7]},
      {colorRemaps:record.colorRemaps.map((row,index)=>index===0?[96,323,336,338]:row)},
      {cancellationScripts:[...record.cancellationScripts.slice(0,15),368]},
      {callback:'wrong callback'},
      {perColor:[]},
      {callbackExtra:()=>{}},
    ] : [
      {secondaryScript:0}, {supportedTypes:[30,31]}, {cancellationScripts:[373]},
      {colorRemaps:record.colorRemaps.slice(1)}, {identitySpriteRemap:false},
    ];
    variants.push({hex:Buffer.alloc(288,7).toString('hex')});
    for (const changes of variants) {
      const run = await openProfile(record, changes);
      await assert.rejects(run.finished, new RegExp('type' + record.type, 'i'), Object.keys(changes)[0]);
      assert.deepEqual(run.uploads, []);
    }
  });
}
