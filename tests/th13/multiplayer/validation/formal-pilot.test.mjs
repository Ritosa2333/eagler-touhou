import test from 'node:test';
import assert from 'node:assert/strict';
import {decide} from './pilot-case.mjs';

test('outside dialogue the serialized pilot holds ordinary fire through all 60 frames', async () => {
  const candidate = await decide({ empty:true, until:61});
  assert.equal(candidate.frames.length,60);
  assert.ok(candidate.frames.every(x => (x.mask & 1) === 1));
  assert.equal(candidate.keys.filter(([scan,down]) => scan===44 && down===0).length,0);
});

test('dialogue alone releases and presses both fire and fast-forward', async () => {
  const {frames, keys} = await decide({empty:true, dialogue:true, until:61});
  for (const {clock, mask} of frames) assert.equal(mask & 513, clock >= 10 && clock < 60 ? 513 : 0);
  for (const scan of [44, 29]) assert.deepEqual(keys.filter(edge => edge[0] === scan), [[scan, 1], [scan, 0]]);
});

for (const [label, options, key] of [
  ['title', {runMode:0}, 44],
  ['non-game destination', {runMode:2}, 44],
  ['pause', {pause:{screen:1,phase:0,cursor:0}}, 44],
  ['end menu', {pause:{screen:4,phase:6,cursor:0}}, 208],
  ['replay save menu', {pause:{screen:5,phase:17,cursor:0}}, 44],
]) test(label + ' starts idle and sends discrete key presses', async () => {
  const {initial, keys} = await decide({...options, until:61});
  assert.deepEqual(initial, {mask:0, keys:[]});
  assert.deepEqual(keys, key === 208
    ? [[key, 1], [key, 0], [key, 1], [key, 0], [key, 1]]
    : [[key, 1], [key, 0]]);
});

for (const [label, title, saved, expected] of [
  ['ResultName with empty name', {has_title:true,title_screen:14,title_substate:2}, false, 1],
  ['ResultName with negative rank', {has_title:true,title_screen:14,title_substate:2,rank:-1}, false, 1],
  ['replay slot before save', {has_title:true,title_screen:15,title_substate:2}, false, 1],
  ['replay name before save', {has_title:true,title_screen:15,title_substate:3}, false, 1],
  ['replay name after save', {has_title:true,title_screen:15,title_substate:3}, true, 1],
  ['replay slot after save', {has_title:true,title_screen:15,title_substate:2}, true, 2],
  ['Ending even if an old save exists', {has_title:false}, true, 1],
]) test(`terminal input: ${label}`, async () => {
  const result=await decide({runMode:2,title,saved,until:65});
  const press = expected === 2 ? 45 : 44;
  const other = expected === 2 ? 44 : 45;
  assert.ok(result.keys.some(([scan,down]) => scan===press && down===1));
  assert.ok(result.keys.some(([scan,down]) => scan===press && down===0));
  assert.ok(!result.keys.some(([scan,down]) => scan===other && down===1));
});
