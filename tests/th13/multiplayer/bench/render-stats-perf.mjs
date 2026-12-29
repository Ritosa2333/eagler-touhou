import {dist, env, runProbe} from './probe.mjs';

const stage = Number(env('TH13_STAGE', 3));
const slot = Number(env('TH13_SLOT', 3));
const character = Number(env('TH13_CHAR', 0));
const diff = Number(env('TH13_DIFF', 3));
const frames = Number(env('TH13_FRAMES', 1800));
const runtime = env('TH13_RUNTIME', '/artifacts/sdl3/th13-sdl.mjs');
const present = Number(env('TH13_PRESENT', 0));

await runProbe('render-stats', {stage, slot, char: character, diff, frames, runtime, present}, (samples, logs) => {
  const live = samples.filter((row, index) => index === 0 || row.stage_frame !== samples[index - 1].stage_frame);
  const column = name => live.map(row => row[name]);
  const peak = live.reduce((best, row) => row.calls > best.calls ? row : best, live[0]);
  return {
    config: {stage, slot, character, diff, frames, runtime, present},
    liveFrames: live.length,
    lastStageFrame: samples.at(-1)?.stage_frame ?? 0,
    ms: dist(column('ms')),
    calls: dist(column('calls')),
    batches: dist(column('batches')),
    genericBatches: dist(column('genericBatches')),
    vertexUploadBytes: dist(column('vertexUploadBytes')),
    uploadBytes: dist(column('uploadBytes')),
    bufferReplacements: dist(column('bufferReplacements')),
    bufferSubUpdates: dist(column('bufferSubUpdates')),
    textureBinds: dist(column('textureBinds')),
    framebufferBinds: dist(column('framebufferBinds')),
    layoutSetups: dist(column('layoutSetups')),
    programCompiles: column('programCompiles').reduce((a, b) => a + b, 0),
    peakFrame: peak,
    logs: logs.slice(0, 50),
  };
});
