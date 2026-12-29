import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {runNativeCpp} from '../../launcher/tests/support/native-cpp.mjs';
import {checkouts} from './checkouts.mjs';

const exercise = await readFile(new URL('sdl-clock.cpp', import.meta.url), 'utf8');
const common = fileURLToPath(new URL('../../common/include', import.meta.url));
for (const {entry, check, variant} of checkouts) {
  check('SDL limits live ticks, preserves practice speed and resets on fullscreen', async () => {
    const define = variant === 'multiplayer' ? '#define TH12_MULTIPLAYER 1\n' : '';
    const host = fileURLToPath(new URL('portable/sdl', entry));
    const result = await runNativeCpp(define + exercise, {includes: [host, common]});
    assert.match(result, /passed/);
  });
}
