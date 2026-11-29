#!/usr/bin/env node
// Frame-lockstep comparison of two replays: the port may differ in the last
// bits of a float, but the simulation has to stay in step.
//
// The trace digests are all-or-nothing, so this reads the raw captures. x/y/hp/
// rate are float bit patterns; everything else is an integer, an enum or a name.
// Structure --?clocks, input, stage, entity counts and types in order, player and
// economy integers, boss timing --?must match exactly. Float fields may drift
// within a tolerance; the report keeps the first drift, the worst drift and the
// first structural difference, so a run that stays in step can be told apart
// from one that desynchronises even if neither matches bit for bit.
//
// The RNG category is not compared: the retail lane records the draws it made,
// while the browser lane replays the same tape without advancing the same
// generator, so its counters are instrumentation, not state.
import {createReadStream} from 'node:fs';
import {createInterface} from 'node:readline';

const FLOAT_FIELDS = new Set(['x', 'y', 'hp', 'rate']);
const SKIPPED_CATEGORIES = new Set(['rng']);
// Diagnostic-only fields: they explain a frozen boss, but captures from older
// observers do not carry them, and they are not gameplay state.
const SKIPPED_FIELDS = new Set(['enabled', 'hpEnabled', 'story', 'v', 'd', 'dd', 'sx', 'sy', 'id', 'er', 'rg', 'wy', 'rr', 'ed', 'rd', 'rrd', 'rx', 'ry', 'roundProbe']);
const VIEW = new DataView(new ArrayBuffer(4));
const asFloat = bits => { VIEW.setInt32(0, bits | 0); return VIEW.getFloat32(0); };

export async function comparePhysics(originalPath, candidatePath, options = {}) {
  const report = {
    schema: 'eagler/replay-physics-compare/v1',
    frames: 0,
    relTolerance: options.relTolerance ?? 0,
    absTolerance: options.absTolerance ?? 0.5,
    firstFloatDrift: null,
    firstToleranceExceeded: null,
    worstDrift: null,
    maxDelta: null,
    driftWindows: [],
    structuralDifference: null,
    status: 'PASS',
  };
  const left = reader(originalPath);
  const right = reader(candidatePath);
  try {
    for (;;) {
      const a = await left.next();
      const b = await right.next();
      if (a.done && b.done) break;
      if (a.done !== b.done) {
        report.structuralDifference ??= {frame: report.frames, reason: 'frame-count', side: a.done ? 'original' : 'candidate'};
        break;
      }
      const structural = compareFrame(a.value, b.value, report);
      report.frames++;
      if (structural) { report.structuralDifference = {frame: report.frames - 1, ...structural}; break; }
    }
  } finally {
    left.close();
    right.close();
  }
  if (report.structuralDifference || report.firstToleranceExceeded) report.status = 'FAIL';
  return report;
}

function compareFrame(a, b, report) {
  const frame = report.frames;
  for (const key of ['stageName', 'stageId', 'appliedInput']) {
    if (a[key] !== b[key]) return {reason: 'frame-scalar', field: key, original: a[key], candidate: b[key]};
  }
  const clocksA = a.clocks || {}, clocksB = b.clocks || {};
  for (const key of ['timeMain', 'timeTotal', 'stageId', 'difficulty', 'stageName']) {
    if (clocksA[key] !== clocksB[key]) return {reason: 'clock', field: key, original: clocksA[key], candidate: clocksB[key]};
  }
  for (const category of ['player', 'economy', 'boss']) {
    const diff = compareValue(a.categories?.[category], b.categories?.[category], category, report, frame);
    if (diff) return {reason: 'category', category, ...diff};
  }
  const entitiesA = a.categories?.entities || {};
  const entitiesB = b.categories?.entities || {};
  for (const list of new Set([...Object.keys(entitiesA), ...Object.keys(entitiesB)])) {
    if (SKIPPED_CATEGORIES.has(list)) continue;
    const la = entitiesA[list] || [], lb = entitiesB[list] || [];
    if (la.length !== lb.length) return {reason: 'entity-count', list, original: la.length, candidate: lb.length};
    for (let i = 0; i < la.length; i++) {
      const diff = compareValue(la[i], lb[i], `entities.${list}[${i}]`, report, frame);
      if (diff) return {reason: 'entity', list, index: i, ...diff};
    }
  }
  return null;
}

function compareValue(a, b, path, report, frame) {
  if (a === b) return null;
  if (SKIPPED_FIELDS.has(lastSegment(path))) return null;
  if (typeof a === 'number' && typeof b === 'number' && FLOAT_FIELDS.has(lastSegment(path))) {
    const left = asFloat(a), right = asFloat(b);
    if (!Number.isFinite(left) || !Number.isFinite(right)) {
      return a === b ? null : {path, original: left, candidate: right};
    }
    const delta = Math.abs(left - right);
    const scale = Math.max(Math.abs(left), Math.abs(right));
    const allowed = Math.max(report.absTolerance, report.relTolerance * scale);
    const relative = delta / Math.max(scale, 1e-30);
    if (!report.firstFloatDrift) report.firstFloatDrift = {frame, path, original: left, candidate: right, delta};
    const window = Math.floor(frame / 500);
    while (report.driftWindows.length <= window) report.driftWindows.push(0);
    report.driftWindows[window] = Math.max(report.driftWindows[window], delta);
    if (!report.maxDelta || delta > report.maxDelta.delta) report.maxDelta = {frame, path, original: left, candidate: right, delta};
    if (!report.worstDrift || relative > report.worstDrift.relative) {
      report.worstDrift = {frame, path, original: left, candidate: right, delta, relative};
    }
    if (delta > allowed) {
      // Drift beyond tolerance is reported but does not stop the walk: the
      // question the report answers is where the simulation itself desyncs.
      report.firstToleranceExceeded ??= {frame, path, original: left, candidate: right, delta, allowed};
    }
    return null;
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return {path: `${path}.length`, original: a.length, candidate: b.length};
    for (let i = 0; i < a.length; i++) {
      const diff = compareValue(a[i], b[i], `${path}[${i}]`, report, frame);
      if (diff) return diff;
    }
    return null;
  }
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    for (const key of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
      const diff = compareValue(a[key], b[key], path ? `${path}.${key}` : key, report, frame);
      if (diff) return diff;
    }
    return null;
  }
  return {path, original: a, candidate: b};
}

function lastSegment(path) {
  const match = /([^.[\]]+)\]?$/.exec(path);
  return match ? match[1] : path;
}

function reader(path) {
  const input = createReadStream(path);
  const lines = createInterface({input, crlfDelay: Infinity});
  const iterator = lines[Symbol.asyncIterator]();
  return {
    async next() {
      // Keep one iterator: returning out of a fresh for-await would close it.
      for (;;) {
        const step = await iterator.next();
        if (step.done) return {done: true};
        if (!step.value.trim()) continue;
        const row = JSON.parse(step.value);
        if (row.record === true) return {done: false, value: row};
      }
    },
    close() { lines.close(); input.destroy(); },
  };
}

if (process.argv[1] && process.argv[1].endsWith('compare-physics.mjs')) {
  const args = {};
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i += 2) args[argv[i].replace(/^--/, '')] = argv[i + 1];
  if (!args.original || !args.candidate) {
    console.error('usage: compare-physics.mjs --original <raw.jsonl> --candidate <raw.jsonl> [--rel 0] [--abs 0.5]');
    process.exit(2);
  }
  const report = await comparePhysics(args.original, args.candidate, {
    relTolerance: args.rel ? Number(args.rel) : undefined,
    absTolerance: args.abs ? Number(args.abs) : undefined,
  });
  console.log(JSON.stringify(report, null, 2));
  process.exit(report.status === 'PASS' ? 0 : 1);
}
