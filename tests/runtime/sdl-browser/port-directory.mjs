import {resolve} from 'node:path';

// The standalone browser checks read a local site and evidence under
// web/artifacts. Preserve a caller's chosen workspace when run outside the
// repository root, including isolated copies and multiplayer ports.
export function usePortDirectory(game) {
  const root = resolve(import.meta.dirname, '../../..');
  if (process.cwd() === root) process.chdir(resolve(root, 'ports', game));
  return game;
}
