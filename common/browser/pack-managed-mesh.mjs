import {copyFileSync, readFileSync, writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

export const managedMeshFiles = ['managed-peer-mesh.mjs', 'mesh-peer-route.mjs', 'adaptive-peer-route.mjs', 'peer-route-hud.mjs'];

// Source adapters import the shared files from the workspace. A packaged
// runtime must resolve the exact same modules inside its own generation.
export function packManagedMesh(output, common = fileURLToPath(new URL('..', import.meta.url))) {
  const entry = resolve(output, 'managed-transport.mjs');
  const source = readFileSync(entry, 'utf8');
  const from = '../../../common/browser/managed-peer-mesh.mjs';
  if (!source.includes(from)) throw Error('Missing managed mesh entry in ' + entry);
  writeFileSync(entry, source.replace(from, './managed-peer-mesh.mjs'));
  for (const file of managedMeshFiles) copyFileSync(resolve(common, 'browser', file), resolve(output, file));
  return managedMeshFiles;
}
