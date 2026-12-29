import test from 'node:test';
import assert from 'node:assert/strict';
import {decide} from './pilot-case.mjs';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';

const assets = process.env.TH13_NATIVE_ASSET_ROOT || resolve(import.meta.dirname, '../../../../../artifacts/reference/raw');
const marisa = await readFile(resolve(assets, 'pl01a.sht'));
const reimu = await readFile(resolve(assets, 'pl00a.sht'));

test('role SHT estimate reaches the pilot decision through serialized installation', async () => {
  const {state, keys} = await decide({bytes: marisa});
  assert.equal(state.movementPrediction.mode, 'normal-sht-estimate');
  assert.equal(state.movementPrediction.sha,
    '083c815505f09bfc5cd26daa3caaa35a568d3d2f67f182aa076c08c48597fed3');
  assert.equal(state.mask, 129);
  assert.equal(state.direction, 7);
  const selected = state.movementPrediction;
  assert.equal(state.direction, (selected.dx + 1) * 3 + selected.dy + 1);
  assert.equal(Boolean(state.mask & 8), selected.shift);
  assert.ok(selected.unknown.includes('active-bomb'));
  assert.ok(keys.some(([scan, down]) => scan === 205 && down === 1));
});

test('wrong role asset uses the prior movement estimate', async () => {
  const {state} = await decide({bytes: reimu});
  assert.equal(state.movementPrediction.mode, 'fallback');
  assert.equal(state.movementPrediction.reason, 'sht-role-sha-mismatch');
  assert.equal(state.mask, 25);
  assert.equal(state.direction, 3);
});

test('known Trance retains fallback and exposes its limit', async () => {
  const {state} = await decide({bytes: marisa, trance: true});
  assert.equal(state.movementPrediction.mode, 'fallback');
  assert.equal(state.movementPrediction.reason, 'known-special-or-invalid-observation');
});

test('malformed SHT never enables the new estimate', async () => {
  const bytes = Buffer.from(marisa);
  bytes.writeFloatLE(NaN, 16);
  const {state} = await decide({bytes});
  assert.equal(state.movementPrediction.mode, 'fallback');
  assert.equal(state.movementPrediction.reason, 'sht-read:sht-speed-invalid');
});
