import {compileWasm, root, runWasm, ubsan, warnings} from '../wasm.mjs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const reportPath = path.join(root, 'local/research/player-native-fixtures.json');
const reportSha256 = 'e815449988882ca870c78bc93a50facbc6559a9b4f7cd81300de70a0c27d902e';
const outputs = new Map();
function buildFixture(sanitized = false) {
  if (outputs.has(sanitized)) return outputs.get(sanitized);

  const options = sanitized ? ubsan : [];
  const output = compileWasm([path.join(import.meta.dirname, 'player-rules.cpp'), 'src/game/PlayerRules.cpp'], [...warnings, '-sSINGLE_FILE=1', '-sASSERTIONS=1', ...options]);

  outputs.set(sanitized, output);
  return output;
}

function readReport() {
  const binary = fs.readFileSync(reportPath);
  assert.equal(createHash('sha256').update(binary).digest('hex'), reportSha256);
  const report = JSON.parse(binary.toString('utf8'));
  assert.equal(report.schema, 'th128-player-native-fixtures/1');
  assert.equal(report.exeSha256, 'ba515750ece845b56640fe440592fc39ebb7bdd1ed87c541b67a19b148e767d4');
  assert.equal(report.shotSha256, 'aed90a45b565510e97cc7d9ab4846d8c93914e57faafe9339e9ab03d47b1511b');
  assert.equal(report.windowsGameProcessLaunched, false);
  assert.equal(report.caseCount, 677);
  assert.deepEqual(report.nativeRawSpeeds, [576, 256, 407, 181]);
  assert.equal(report.shotLayout.relocation.unknownBytesUnchanged, true);
  for (const chunk of report.nativeCode) {
    const bytes = Buffer.from(chunk.bytes, 'hex');
    assert.equal(bytes.length, chunk.endExclusive - chunk.start);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), chunk.sha256);
  }
  return report;
}

function vectors(report) {
  const result = [];
  const add = (operation, inputs, expected) => result.push({line: [operation, ...inputs].join(' '), expected});
  for (const sample of report.cases.directionFocus) {
    const context = sample.context;
    add('focus', [sample.holding, Number(context.managerPresent), Number(context.managerActive),
      context.counterF98, context.holdCount43914], [sample.result.direction, Number(sample.result.focused)]);
  }
  for (const sample of report.cases.velocity) {
    add('velocity', [sample.direction, Number(sample.focused)], sample.result);
  }
  for (const sample of report.cases.position) {
    add('position', [...sample.start, ...sample.delta], [...sample.result.raw, ...sample.result.pixels]);
  }
  for (const sample of report.cases.shotStart) {
    add('start', [sample.holding, sample.pressed, sample.current], [Number(sample.result === 'start')]);
  }
  for (const sample of report.cases.shotCycle) {
    add('cycle', [sample.holding, sample.pressed, sample.current], sample.result.counts);
  }
  for (const sample of report.cases.recordSchedule) {
    add('record', [sample.period, sample.phase, sample.count], [Number(sample.result)]);
  }
  return result;
}

test('player proof pins original instruction bytes and the actual shot resource', () => {
  assert.equal(vectors(readReport()).length, 677);
});

for (const sanitized of [false, true]) {
  test(`pure C++ player rules match 677 original-byte vectors${sanitized ? ' under UBSan' : ''}`,
    () => {
      const cases = vectors(readReport());
      const run = runWasm(buildFixture(sanitized), [], cases.map(sample => sample.line).join('\n') + '\n');

      const lines = run.trim().split(/\r?\n/);
      assert.equal(lines.shift(), 'player fixed edges passed');
      assert.equal(lines.length, cases.length);
      lines.forEach((line, index) => {
        assert.deepEqual(line.split(' ').map(Number), cases[index].expected, cases[index].line);
      });

    });
}
