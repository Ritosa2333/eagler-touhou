import {registerHooks} from 'node:module';

// Directory packaging places the common uploader next to the runtime module.
// Source tests resolve the same dependency without generating runtime files.
const runtime=new URL('../../sdl-runtime/shared-netplay.mjs',import.meta.url);
const adapter=new URL('../../sdl-runtime/th09-replay-upload.mjs',import.meta.url);
const uploader=new URL('../../../../../common/browser/competition-replay-upload.mjs',import.meta.url);
const imports=registerHooks({resolve(specifier,context,next){
  return next(context.parentURL===adapter.href&&specifier==='./competition-replay-upload.mjs'?uploader.href:specifier,context);
}});
export const {SharedNetplay}=await import(runtime.href);
export const {uploadTh09Replay, reportTh09ReplayUpload}=await import(adapter.href);
imports.deregister();
