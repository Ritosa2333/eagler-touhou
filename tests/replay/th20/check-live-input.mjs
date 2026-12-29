// Start probe/serve-replay-probe.mjs with the recorded th20_02.rpy first.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {launchBrowser} from '../../../tools/browser/launch.mjs';

const reference = JSON.parse(readFileSync(new URL('./probe/results.json', import.meta.url), 'utf8'));
const dialogue = process.argv.includes('--dialogue');
const frames = dialogue ? 20000 : 6000;
const matrix = dialogue ? reference.dialogue_matrix_20000_frames : reference.quick_matrix_6000_frames;
const samples = dialogue
  ? matrix.results.filter(row => row.build === 'current')
  : Object.keys(matrix).filter(key => key.startsWith('current_')).map(key => ({
    ...matrix[key], input: key.slice('current_'.length).replaceAll('_', '-'),
  }));
assert(samples.some(row => row.input === 'none') && samples.some(row => row.input === 'key-mash'));
assert(samples.some(row => row.input.startsWith('touch-')));
assert.equal(matrix.reference_blocks.length, Math.ceil(frames / 300));

const url = process.env.TH20_PROBE_URL ?? 'http://127.0.0.1:8791/replay-probe.html';
const browser = await launchBrowser();
try {
  for (const {input, final_replay_cursor, final_stage} of samples) {
    const page = await browser.newPage({viewport: {width: 640, height: 480}});
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(url);
    await page.waitForFunction(() => !!window.H?.longRun);
    const result = await page.evaluate(({input, frames, blocks}) =>
      window.H.longRun(input, frames, blocks), {input, frames, blocks: matrix.reference_blocks});
    assert.deepEqual(errors, []);
    assert(!result.error, result.error);
    assert.equal(result.firstDiff, -1, input + ': first changed block at frame ' + result.firstDiff);
    assert.deepEqual(result.blocks, matrix.reference_blocks);
    assert.equal(result.last.stage, final_stage);
    assert.equal(result.last.cursor, final_replay_cursor);
    if (dialogue) {
      assert.deepEqual(result.dialogues.filter(row => row[0] !== 'stage-change'), matrix.dialogue_windows);
      assert.equal(result.dialogues.find(row => row[0] === 'stage-change')?.[1], matrix.stage_change_frame);
    }
    console.log('PASS th20', input, frames, 'frames');
    await page.close();
  }
} finally {
  await browser.close();
}
