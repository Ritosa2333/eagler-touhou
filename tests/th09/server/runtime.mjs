import {registerHooks} from 'node:module';

// The web build places shared modules beside the authored runtime. Resolve just
// those imports for the duration of each source test, without a staged build.
export const runtime = new URL('../../../ports/th09/web/sdl-runtime/', import.meta.url);
export const replayURL = new URL('../../../common/formats/th09-replay.mjs', import.meta.url);
const shared = new Map([
  ['./motion-replay.mjs', replayURL],
  ['./playback-clock.mjs', new URL('../../../common/browser/playback-clock.mjs', import.meta.url)],
  ['./competition-replay-upload.mjs', new URL('../../../common/browser/competition-replay-upload.mjs', import.meta.url)],
]);

export async function loadRuntime(name) {
  const hooks = registerHooks({resolve(specifier, context, next) {
    const file = context.parentURL?.startsWith(runtime.href) && shared.get(specifier);
    return next(file ? file.href : specifier, context);
  }});
  try {
    return await import(new URL(name, runtime));
  } finally {
    hooks.deregister();
  }
}
