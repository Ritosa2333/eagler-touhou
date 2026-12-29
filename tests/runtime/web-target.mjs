import {relative, resolve, sep} from 'node:path';
import {pathToFileURL} from 'node:url';

export const checkout = resolve(import.meta.dirname, '../..');

function callerPort(game) {
  // Per-port replay adapters can also launch the same comparison helpers.
  const caller = relative(resolve(checkout, 'ports'), process.argv[1] || process.cwd()).split(sep)[0];
  return caller === game + '-mp' ? caller : game;
}

// Direct node --test calls target the ordinary port unless the caller
// selected its multiplayer counterpart. Never run against a different game.
export function webTarget(game, port = process.env.EAGLER_TEST_PORT || process.env[game.toUpperCase() + '_TEST_PORT'] || callerPort(game)) {
  if (!/^th\d+$/.test(game) || (port !== game && port !== game + '-mp')) {
    throw new Error(`Invalid test port ${port} for ${game}`);
  }
  const web = resolve(checkout, 'ports', port, 'web');
  return {
    web: web + sep, multiplayer: port !== game,
    fixtures: resolve(checkout, 'tests', game, 'web'),
    load: name => import(pathToFileURL(resolve(web, name))),
  };
}
