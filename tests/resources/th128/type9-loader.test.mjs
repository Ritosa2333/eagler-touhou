import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {openProfile} from './bullet-profiles.mjs';
import {bootPlay} from '../../runtime/th128/play.mjs';

const helper = await bootPlay({expose: ['preparedType9Profile', 'type9ProfileBytesFromRecord', 'loadType9ProfileForWorld']});
const record = helper.preparedType9Profile();

test('the shipped type9 profile retains the original address, identity and payload', () => {
  const {hex, ...metadata} = record;
  assert.deepEqual(metadata, {
    schema: 'th128-original-typed-bullet-profile/1', type: 9,
    sourceExeSha256: 'ba515750ece845b56640fe440592fc39ebb7bdd1ed87c541b67a19b148e767d4',
    sourceAddress: '0x004b2ef0', bytes: 288,
    sha256: '6597ee65d7f9d92a503164ea438f0e1b61e133f1e647a6da6be2c55bfcb2cf81',
  });
  assert.equal(createHash('sha256').update(Buffer.from(hex, 'hex')).digest('hex'), record.sha256);
});

test('original type9 bytes retain all 16 colours and ANM 44', async () => {
  const bytes = await helper.type9ProfileBytesFromRecord(record);
  assert.equal(Buffer.from(bytes).toString('hex'), record.hex);
  const words = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  assert.equal(words.getInt32(0, true), 44);
  for (let i = 0; i < 16; ++i) assert.equal(words.getInt32(4 + i * 16, true), 160 + i);
  assert.equal(words.getFloat32(260, true), 2.4000000953674316);
  assert.equal(words.getFloat32(264, true), 16);
  assert.equal(words.getInt32(280, true), 0);
});

test('malformed type9 provenance and payload reject before native allocation', async () => {
  for (const patch of [
    {type:8}, {sourceAddress:'0x004b3b50'}, {bytes:284}, {sha256:'0'.repeat(64)},
    {hex:record.hex.slice(2)}, {hex:'00'+record.hex.slice(2)},
  ]) {
    await assert.rejects(helper.type9ProfileBytesFromRecord({...record, ...patch}));
  }
});

test('World submits and frees its built-in type9 profile and propagates native rejection', async () => {
  for (const accept of [true, false]) {
    const run = await openProfile(record, {hex:'invalid external data'}, accept);
    if (accept) await run.finished;
    else await assert.rejects(run.finished, /reject/i);
    assert.deepEqual(run.uploads.map(upload => upload.bytes), [record.hex]);
    assert.ok(run.freed.includes(run.uploads[0].pointer));
  }
});

test('an unsupported core never reads or allocates the profile', async () => {
  assert.equal(await helper.loadType9ProfileForWorld({
    supports: () => false, module: {},
    readProfile: () => assert.fail('unexpected read'),
    memory: () => assert.fail('unexpected allocation'),
  }), false);
});
