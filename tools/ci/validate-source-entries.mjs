import {readRuntimeSources, runtimeSource} from '../ports/runtime-sources.mjs';
import {access} from 'node:fs/promises';
import {resolve} from 'node:path';
const root = resolve(import.meta.dirname, '../..');
const {layout: workspace, builds} = readRuntimeSources();
const affected = new Set(JSON.parse(process.env.EAGLER_CI_AFFECTED || '[]'));
let checked = 0;
for (const [game, entry] of Object.entries(builds.games)) for (const variant of Object.keys(entry.variants)) {
  if (!['normal', 'multiplayer'].includes(variant)) continue;
  const {directory, recipe} = runtimeSource(game, variant, entry, workspace.repositories);
  if (!recipe || !affected.has(directory)) continue;
  await access(resolve(root, directory, recipe.kind === 'cmake' ? 'CMakeLists.txt' : recipe.build[0]));
  for (const input of [recipe.commonMarker ?? 'include/eagler/input/DialogueGesture.hpp', ...(recipe.commonInputs ?? [])])
    await access(resolve(root, workspace.repositories.common, input));
  for (const input of recipe.workspaceInputs ?? []) await access(resolve(root, input));
  if (variant === 'multiplayer') await access(resolve(root, workspace.repositories.common, 'include/eagler/netplay/SessionChannel.hpp'));
  checked++;
}
console.log(JSON.stringify({sourceEntries: checked, scope: 'source/input contracts; not compilation or gameplay'}));
