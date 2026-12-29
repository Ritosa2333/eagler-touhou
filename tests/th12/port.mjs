import {fileURLToPath, pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {checkouts} from './checkouts.mjs';

// Each compilation and replay corpus belongs to the selected game build.
if (checkouts.length !== 1) {
  throw new Error('Run from ports/th12 or ports/th12-mp to select the game under test');
}
export const {entry, variant} = checkouts[0];
export const root = fileURLToPath(new URL('.', entry)).replace(/[\\/]$/, '');
export const multiplayer = variant === 'multiplayer';
export const testFile = name => resolve(import.meta.dirname, name);
export const artifact = name => resolve(root, process.env.TH12_TEST_OUTPUT || 'artifacts', name);
export const loadGame = name => import(name.startsWith('artifacts/')
  ? pathToFileURL(artifact(name.slice('artifacts/'.length))) : new URL(name, entry));
