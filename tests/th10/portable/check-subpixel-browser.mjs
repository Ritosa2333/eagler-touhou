// Browser acceptance follows the canonical Launcher, including its managed DATA.
// EAGLER_SDL_FIXTURE and TH_PLAYWRIGHT point to local/private validation inputs.
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
process.env.EAGLER_LAUNCHER_ROOT??=resolve(import.meta.dirname,'../../../launcher');
process.env.TH_GAME??='th10';
await import(pathToFileURL(resolve(process.env.EAGLER_LAUNCHER_ROOT,'tests/browser/test-sdl-adapters.mjs')).href);
