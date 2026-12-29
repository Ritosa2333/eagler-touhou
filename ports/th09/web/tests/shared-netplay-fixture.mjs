import {registerHooks} from 'node:module';

// The runtime package places the shared uploader next to shared-netplay.mjs.
const runtime = new URL('../sdl-runtime/shared-netplay.mjs', import.meta.url);
const uploader = new URL('../../../../common/browser/th09-replay-upload.mjs', import.meta.url);
const runtimeImports = registerHooks({resolve(specifier, context, nextResolve) {
  return nextResolve(context.parentURL === runtime.href && specifier === './th09-replay-upload.mjs'
    ? uploader.href : specifier, context);
}});
export const {SharedNetplay} = await import(runtime.href).finally(() => runtimeImports.deregister());
