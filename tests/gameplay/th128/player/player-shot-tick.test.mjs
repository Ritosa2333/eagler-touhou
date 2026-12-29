import {compileWasm, research, root, runWasm, ubsan, warnings, readReport} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';

const digest = value => createHash('sha256').update(value).digest('hex');

function evidence() {
  const raw = fs.readFileSync(path.join(root, 'local/research/player-shot-tick-fixtures.json'));

  const report = JSON.parse(raw.toString('utf8'));
  assert.equal(report.schema, 'th128-original-byte-player-shot-tick-fixtures/1');
  assert.equal(report.executable.sha256, 'ba515750ece845b56640fe440592fc39ebb7bdd1ed87c541b67a19b148e767d4');
  assert.equal(report.executable.sha256After, report.executable.sha256);
  assert.equal(report.executable.unchanged, true);
  assert.equal(report.nativeCpuTrace, false);
  assert.equal(report.windowsGameProcessLaunched, false);
  assert.equal(report.resource.sha256, 'aed90a45b565510e97cc7d9ab4846d8c93914e57faafe9339e9ab03d47b1511b');
  for (const chunk of Object.values(report.code)) {
    const bytes = Buffer.from(chunk.bytes, 'hex');
    assert.equal(bytes.length, Number.parseInt(chunk.endExclusive) - Number.parseInt(chunk.start));
    assert.equal(digest(bytes), chunk.sha256);
  }
  for (const constant of Object.values(report.constants))
    assert.equal(digest(Buffer.from(constant.bytes, 'hex')), constant.sha256);
  assert.equal(digest(fs.readFileSync(path.join(research,'player_shot_tick_probe.py'))), report.generatorSha256);
  for (const [name, hash] of Object.entries(report.engineSha256))
    assert.equal(digest(fs.readFileSync(path.join(research, name))), hash);
  return report;
}

test('ordinary native pass really returns on misses; callbacks and motion remain mandatory', () => {
  const report = evidence();
  assert.equal(report.caseCount, 59);
  for (const sample of report.returnedPasses) {
    assert.equal(sample.stop.reason, 'returned');
    assert.equal(sample.stackDelta, 8);
    assert.ok(sample.traceSummary.visits['0x00472905']);
  }
  const [callback, motion] = report.requiredPrefixes;
  assert.deepEqual(callback.stop, {reason: 'unsupported_call', address: '0x0043f7ae', target: 'eax'});
  assert.equal(callback.callbackTarget, 0x720000);
  assert.equal(motion.stop.target, '0x0046c1f0');
  for (const sample of report.integratorCases) {
    assert.equal(sample.stop.reason, 'returned');
    assert.ok(sample.traceSummary.visits['0x0048fe30']);
  }
  for (const sample of [...report.integratorCases, ...report.axisBoundsCases, ...report.movementCases]) {
    assert.equal(sample.cpuEnvironment.mxcsr, 0x1f80);
    assert.ok(sample.instructionsExecuted < sample.instructionBudget);
  }
});

test('bounded ordinary-shot state and required metadata match original-byte WASM and UBSan goldens',
  () => {
    const report = evidence();
    const input = [], expected = [];
    const velocity = image => {
      const bytes = Buffer.from(image, 'hex');
      return [0x20, 0x24, 0x28].map(offset => bytes.readUInt32LE(offset));
    };
    for (const sample of report.movementCases) {
      input.push(['M', sample.before, ...velocity(sample.next)].join(' '));
      expected.push(sample.next);
    }
    for (const sample of report.returnedPasses) {
      input.push(['R', sample.before, ...velocity(sample.next)].join(' '));
      expected.push(sample.next);
    }
    for (const sample of report.integratorCases) {
      input.push(['I', sample.before, ...velocity(sample.before)].join(' '));
      expected.push(sample.next);
    }
    for (const sample of report.ageCases) {
      input.push(`A ${sample.before}`);
      expected.push(sample.next);
    }
    for (const sample of report.boundsCases) {
      input.push(['B', sample.age, ...sample.cornerBits.flat()].join(' '));
      expected.push(String(Number(sample.survivor)));
    }
    for (const sample of report.axisBoundsCases) {
      input.push(['X', ...sample.positionBits, ...sample.spriteBits, ...sample.scaleBits, sample.flags].join(' '));
      expected.push(sample.cornerBits.flat().join(' '));
    }
    const edges=readReport('shot-bounds-edge-fixtures.json');
    for (const sample of [...report.rotatedBoundsCases,...edges.cases]) {
      assert.equal(sample.stop.reason, 'returned');
      assert.equal(sample.basisEvidence.stop.reason, 'returned');
      input.push(['Y', ...sample.positionBits, ...sample.spriteBits, ...sample.scaleBits, sample.flags,
        ...sample.basisEvidence.cosineSineBits].join(' '));
      expected.push(sample.cornerBits.flat().join(' '));
    }
    for (const sample of report.requiredPrefixes) {
      input.push(['P', sample.before, sample.callbackTarget].join(' '));
      expected.push([Number.parseInt(sample.stop.address), sample.callbackTarget || 0x46c1f0, sample.next].join(' '));
    }
    for (const sample of report.syncCases) {
      input.push(`S ${sample.before}`);
      expected.push(sample.animationPositionBits.join(' '));
    }

    for (const sanitized of [false, true]) {
      const output = compileWasm([path.join(import.meta.dirname, 'player-shot-tick.cpp'), 'src/game/PlayerShotTickRules.cpp'], [...warnings, '-fno-exceptions', ...(sanitized ? ubsan : [])]);
      const run = runWasm(output, [], input.join('\n') + '\n');

      const actual = run.trim().split(/\r?\n/);
      assert.equal(actual.length, expected.length);
      actual.forEach((line, index) => assert.equal(line, expected[index], `native tick vector ${index}`));
    }
  });
