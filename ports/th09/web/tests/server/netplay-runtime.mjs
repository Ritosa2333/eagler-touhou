import {registerHooks} from 'node:module';

// Directory packaging places the common uploader next to the runtime module.
// Source tests resolve the same dependency without generating runtime files.
const runtime=new URL('../../sdl-runtime/shared-netplay.mjs',import.meta.url);
const uploader=new URL('../../../../../common/browser/th09-replay-upload.mjs',import.meta.url);
const imports=registerHooks({resolve(specifier,context,next){
  return next(context.parentURL===runtime.href&&specifier==='./th09-replay-upload.mjs'?uploader.href:specifier,context);
}});
export const {SharedNetplay}=await import(runtime.href);
imports.deregister();
