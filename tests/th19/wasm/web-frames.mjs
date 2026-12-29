import {readFile} from 'node:fs/promises';
import {join, resolve} from 'node:path';
import {createBattleDriver, loadBattleFrames} from '../../../ports/th19/web/sdl-runtime/rollback-session.mjs';

export const runtime = resolve(process.env.TH19_TEST_RUNTIME || join(import.meta.dirname, '../../../ports/th19/runtime'));
const {frameId} = JSON.parse(await readFile(join(runtime, 'manifest.json')));
const frames = await loadBattleFrames(frameId, async url => new Response(await readFile(join(runtime, url.pathname.split('/').at(-1)))));
export const driver = (side, window = 8) => createBattleDriver(frames, side, window);
