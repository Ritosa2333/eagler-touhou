import {existsSync, readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {common, here, readTraceFile} from './inputs.mjs';

const {TraceCapture} = await import(pathToFileURL(resolve(common, 'testkit/replay-verifier/capture-file.mjs')));

const {requiredCategories, align} = JSON.parse(readFileSync(resolve(here, 'state-schema.json'), 'utf8'));

// Golden comparisons may have no matching raw capture.
export async function frameAt(path, tick) {
  if (!existsSync(path)) return;
  let index = 0;
  for await (const row of readTraceFile(path)) {
    if (row.record === true && index++ === tick) return row;
  }
}

function logicClocks(clocks) {
  if (!clocks || clocks.realTimeTotal === undefined) return clocks;
  const copy = {...clocks};
  delete copy.realTimeTotal;
  return copy;
}

// Turns a raw capture into a trace without holding it in memory: a full replay
// is gigabytes, far past the string limit of readFileSync.
export async function writeTraceFromRaw(rawPath, outPath, {identity, provider, provenance}) {
  const capture = new TraceCapture(outPath, {
    identity,
    provider,
    categories: requiredCategories,
    provenance: {...provenance, align},
  });
  let frames = 0;
  let end = null;
  for await (const row of readTraceFile(rawPath)) {
    if (row.record !== true) {
      if (row.ended === true) end = row;
      continue;
    }
    const categories = {};
    for (const key of requiredCategories) {
      categories[key] = key === 'clocks' ? logicClocks(row.categories[key]) : row.categories[key];
    }
    capture.tick({
      stage: row.stageName || String(row.stageId || 'stage'),
      replaySampleIndex: frames,
      appliedInput: row.appliedInput | 0,
      clocks: logicClocks(row.clocks),
      scalars: row.scalars,
      categories,
    });
    frames++;
  }
  const complete = !!(end && end.complete && frames);
  capture.finish({
    complete,
    reason: end?.reason || (frames ? 'missing-run-end' : 'no-replay-frames'),
    evidence: {samples: frames, align},
  });
  return {ticks: frames, complete, reason: end?.reason || null};
}
