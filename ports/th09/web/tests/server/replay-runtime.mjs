import {registerHooks} from 'node:module';

const runtime = new URL('../../sdl-runtime/', import.meta.url);
export const replayURL = new URL('../../../../../common/formats/th09-replay.mjs', import.meta.url);
const inputs = new Map([
  ['./motion-replay.mjs', replayURL],
  ['./playback-clock.mjs', new URL('../../../../../common/browser/playback-clock.mjs', import.meta.url)],
]);
const imports = registerHooks({resolve(name, context, next) {
  const file = context.parentURL?.startsWith(runtime.href) && inputs.get(name);
  return next(file ? file.href : name, context);
}});
export const [{createAutoReplay}, {createReplayPlayer}] = await Promise.all([
  import(new URL('auto-replay.mjs', runtime)),
  import(new URL('replay-player.mjs', runtime)),
]).finally(() => imports.deregister());
