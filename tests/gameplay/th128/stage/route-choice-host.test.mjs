import {assets, compileWasm, rawFiles, runWasm, ubsan, warnings, readReport} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const front = path.join(assets(),'raw/front.anm');
const fixture = readReport('route-choice-fixtures.json');
const sha256 = value => crypto.createHash('sha256').update(value).digest('hex');

test('actual front169 route choice Scene, input, wait, IRQ and lifecycle', () => {
  assert.ok(fs.existsSync(front), `read-only front.anm missing: ${front}`);
  assert.equal(fixture.schema, 'th128-route-choice-fixtures/1');
  assert.equal(fixture.executable.sha256,
    'ba515750ece845b56640fe440592fc39ebb7bdd1ed87c541b67a19b148e767d4');
  assert.equal(fixture.front.sha256, sha256(fs.readFileSync(front)));
  assert.deepEqual(fixture.spawnCommands.map(item => item.raw),
    ['a6000000', 'a7000000', 'a8000000']);
  assert.deepEqual(fixture.choiceJumpTable.targets,
    ['0x004232d0', '0x00423557', '0x00423557', '0x00423648']);
  for (const index of ['166', '167', '168', '169'])
    assert.ok(fixture.scripts[index].commands.length > 0, `fixture script ${index}`);
  assert.deepEqual(fixture.stageSprites, {
    '1': {167: 0x70, 168: 0x71},
    '6': {167: 0x6f, 168: 0x71},
    '11': {167: 0x6f, 168: 0x70},
  });
  const emulated = fixture.emulations;
  assert.equal(emulated.intro.fields.state.after, 1);
  assert.equal(emulated.intro.fields.choice.after, 2);
  assert.equal(emulated.intro.fields.base.after, 3);
  assert.equal(emulated.selectUp.fields.choice.after, 0);
  assert.equal(emulated.selectUp.registerEbx, 7);
  assert.equal(emulated.selectDown.fields.choice.after, 1);
  assert.equal(emulated.selectDown.registerEbx, 8);
  assert.equal(emulated.selectBoth.fields.choice.after, 1);
  assert.equal(emulated.selectBoth.registerEbx, 8);
  assert.equal(emulated.selectNone.fields.choice.after, 2);
  assert.equal(emulated.selectLocked.fields.choice.after, 0);
  assert.equal(emulated.selectRepeat.stop.address, '0x0042366d');
  assert.equal(emulated.selectRepeat.registerEbx, 0);
  assert.equal(emulated.confirmUp.registerEbx, 9);
  assert.equal(emulated.confirmDown.registerEbx, 10);
  assert.equal(emulated.confirmLocked.registerEbx, 10);
  assert.equal(emulated.selectCommit.fields.frame.after, 0);
  assert.equal(emulated.confirmCommit.fields.state.after, 3);
  assert.equal(emulated.confirmCommit.fields.frame.after, 0);
  assert.equal(emulated.cleanupDecision.registerEbx, 1);
  assert.equal(emulated.cleanupLocked.stop.address, '0x0042366d');
  assert.equal(emulated.cleanupCommit.fields.handle.after, 0);
  assert.deepEqual(emulated.msg30AnmCall.argumentsAtCall.slice(1), [0xa9, 0x17, 0]);
  assert.equal(emulated.msg30Fields[0].fields.choice.after, 0);
  assert.equal(emulated.msg30Fields[2].fields.choice.after, -6);
  assert.equal(fixture.nativeCpuTrace, false);
  assert.equal(fixture.windowsGameProcessLaunched, false);
  const output = compileWasm([path.join(import.meta.dirname, 'route-choice-host.cpp'), 'src/game/RouteChoiceHost.cpp', 'src/animation/AnmLogic.cpp', 'src/animation/AnmScene.cpp'], [...warnings, '-fexceptions', ...ubsan, ...rawFiles]);
  const run = runWasm(output, [front]);
  assert.match(run, /actual front169\/166\/167\/168 route choice lifecycle passed/);
});
