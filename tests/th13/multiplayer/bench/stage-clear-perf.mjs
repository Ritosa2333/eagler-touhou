import {dist, env, runProbe} from './probe.mjs';

const stage = Number(env('TH13_STAGE', 1));
const character = Number(env('TH13_CHAR', 0));
const diff = Number(env('TH13_DIFF', 1));
const frames = Number(env('TH13_FRAMES', 300));
const after = Number(env('TH13_AFTER', 240));
const runtime = env('TH13_RUNTIME', '/artifacts/sdl3/th13-sdl.mjs');
const mode = env('TH13_MODE', 'pump');
const cpu = Number(env('TH13_CPU', 1));

await runProbe('stage-clear', {stage, char: character, diff, frames, after, runtime, mode}, (samples, logs) => {
  const inTransition = row => row.b_clear_age >= 0 || row.b_transition || row.b_loading ||
    row.b_pending >= 0 || row.b_pending_load > 0;
  const ordinary = samples.filter(row => row.run && !inTransition(row) && !row.loading_waiting).map(row => row.ms);
  const sequence = samples.filter(inTransition);
  const label = row => row.b_loading ? 'door'
    : row.b_transition && row.b_startup_age < 0 && row.startup_age >= 0 ? 'gate'
    : row.b_transition && row.b_startup_age === 30 ? 'activate'
    : row.b_transition ? `gate+${row.b_startup_age}`
    : row.b_pending >= 0 || row.b_pending_load > 0 ? 'door-pending' : `clear+${row.b_clear_age}`;
  const spikes = sequence.map((row, index) => ({index, ms: row.ms, label: label(row), stage: row.stage,
      stage_frame: row.stage_frame})).sort((a, b) => b.ms - a.ms).slice(0, 12);
  const named = {};
  for (const name of ['door', 'gate', 'activate']) {
    const row = sequence.find(row => label(row) === name);
    named[name] = row ? row.ms : null;
  }
  return {
    config: {stage, character, diff, frames, after, runtime, mode, cpu},
    ordinary: dist(ordinary),
    transition: {frames: sequence.length, cost: dist(sequence.map(row => row.ms)), named, spikes},
    logs: logs.slice(0, 200),
  };
}, cpu);
