import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {runNativeCpp} from '../../launcher/tests/support/native-cpp.mjs';
import {checkouts} from './checkouts.mjs';

const exercise = await readFile(new URL('sdl-clock.cpp', import.meta.url), 'utf8');
const common = fileURLToPath(new URL('../../common/include', import.meta.url));
for (const {entry, check, variant} of checkouts) {
  const define = variant === 'multiplayer' ? '#define TH12_MULTIPLAYER 1\n' : '';
  const host = fileURLToPath(new URL('portable/sdl', entry));
  const run = async (platform = '') => {
    const result = await runNativeCpp(platform + define + exercise, {includes: [host, common]});
    assert.match(result, /passed/);
  };
  check('SDL limits live ticks, preserves practice speed and resets on fullscreen', () => run());
  if (variant === 'multiplayer')
    check('Web timestamps preserve room updates and rollback pacing', () => run('#define __EMSCRIPTEN__ 1\n'));
}
