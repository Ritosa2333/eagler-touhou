#!/usr/bin/env node
import {spawnSync} from 'node:child_process';
import {resolve} from 'node:path';
import {acceptFileSuite, captures, compareFileSuite, corpus, here, options} from './inputs.mjs';
import {frameAt} from './observation.mjs';
import {attribute} from './attribute.mjs';

const args = options();
if (args.negative === '1') {
  const run = spawnSync(process.execPath, ['--test', resolve(here, 'attribute.test.mjs')], {stdio: 'inherit'});
  process.exit(run.status ?? 1);
}
const captureRoot = resolve(args.output || captures);
const goldenRoot = resolve(here, 'golden');
const lane = args.suite || (args.physics === '1' ? 'long' : 'quick');
const ids = lane === 'all' ? Object.values(corpus.suites).flat() : corpus.suites[lane];
if (!Array.isArray(ids) || !ids.length) throw Error('Unknown or empty suite: ' + lane);
// --physics 1 judges frame lockstep instead of digest equality: the port may
// drift in the last bits of a float, but the simulation has to stay in step.
if (args.physics === '1') {
  const {comparePhysics} = await import('./compare-physics.mjs');
  let failed = false;
  for (const id of ids) {
    const report = await comparePhysics(
      resolve(captureRoot, `${id}.original.raw.jsonl`),
      resolve(captureRoot, `${id}.candidate.raw.jsonl`));
    const drift = report.maxDelta ? report.maxDelta.delta.toExponential(2) : '0';
    const structural = report.structuralDifference
      ? `desync@${report.structuralDifference.frame}:${report.structuralDifference.reason}`
      : 'lockstep';
    console.log(`${id}: ${report.status} frames=${report.frames} ${structural} firstDrift@${report.firstFloatDrift?.frame ?? '-'} maxDrift=${drift}px`);
    if (report.structuralDifference) console.log('  desync ' + JSON.stringify(report.structuralDifference));
    if (report.firstToleranceExceeded) console.log('  drift ' + JSON.stringify(report.firstToleranceExceeded));
    if (report.status !== 'PASS') failed = true;
  }
  process.exit(failed ? 1 : 0);
}
if (args.accept === '1') {
  const manifest = await acceptFileSuite({corpus, captureRoot, goldenRoot});
  console.log(JSON.stringify({accepted: Object.keys(manifest.assets)}, null, 2));
  process.exit(0);
}
const result = await compareFileSuite({
  corpus,
  captureRoot,
  goldenRoot: args.golden === '1' ? goldenRoot : undefined,
  lane,
  report: resolve(captureRoot, 'report.json'),
});
for (const item of result.results) {
  const id = item.id;
  const raw = side => item.status === 'DIVERGED'
    ? frameAt(resolve(captureRoot, id + '.' + side + '.raw.jsonl'), item.comparedTicks)
    : undefined;
  const judged = attribute(item, args.golden === '1' ? undefined : await raw('original'), await raw('candidate'));
  item.attributionHint = judged.attributionHint;
  item.fieldDiff = judged.fieldDiff;
  console.log(`${id}: ${item.status} ${item.attributionHint || ''} ${item.reason || ''} ticks=${item.comparedTicks ?? 0}`);
  if (item.fieldDiff) console.log('  field ' + JSON.stringify(item.fieldDiff));
}
console.log(result.status);
process.exit(result.status === 'PASS' ? 0 : 1);
