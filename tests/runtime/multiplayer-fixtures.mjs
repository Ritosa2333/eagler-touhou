import {statSync} from 'node:fs';
import {relative, resolve} from 'node:path';

// Only explicitly selected diagnostic builds import this entry point.
export function multiplayerFixtures(game) {
  if (game !== 'th08' && game !== 'th10') throw new Error('Unknown SDL fixture target ' + game);
  const directory = resolve(import.meta.dirname, '..', game, 'multiplayer');
  const entry = resolve(directory, 'FixtureExports.cpp');
  if (!statSync(entry).isFile()) throw new Error('Missing fixture exports ' + entry);
  const web = resolve(import.meta.dirname, '../../ports', game + '-mp/web');
  return {directory, source: relative(web, entry).replaceAll('\\', '/')};
}
