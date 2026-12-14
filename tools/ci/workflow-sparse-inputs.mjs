import {readFile, readdir} from 'node:fs/promises';
import {join} from 'node:path';

export function sparseLists(text) {
  const lines = text.split(/\r?\n/), lists = [];
  let job = '';
  for (let i = 0; i < lines.length; i++) {
    const named = /^ {2}([A-Za-z0-9_-]+): ?$/.exec(lines[i]);
    if (named) job = named[1];
    const header = /^(\s*)sparse-checkout:(.*)$/.exec(lines[i]);
    if (!header) continue;
    const patterns = [], body = header[2].trim();
    if (/^[|>][-+]?$/.test(body)) {
      for (i++; i < lines.length && lines[i].trim() && lines[i].search(/\S/) > header[1].length; i++)
        patterns.push(lines[i].trim());
      i--;
    } else {
      let scalar = body.replace(/^'/, '');
      while (!/'$/.test(scalar) || /''$/.test(scalar)) scalar += '\n' + lines[++i].trim();
      patterns.push(...scalar.replace(/'$/, '').split(/\r?\n/).map(line => line.trim()).filter(Boolean));
    }
    lists.push({job, patterns});
  }
  return lists;
}

export const covers = (patterns, file) =>
  patterns.some(pattern => file === pattern || file.startsWith(pattern.replace(/\/$/, '') + '/'));

export async function frontendImports(root) {
  const found = new Set();
  for (const directory of ['launcher/app', 'launcher/lib'])
    for (const entry of await readdir(join(root, directory), {recursive: true, withFileTypes: true}))
      if (entry.isFile() && /\.[cm]?[jt]sx?$/.test(entry.name))
        for (const asset of (await readFile(join(entry.parentPath, entry.name), 'utf8')).match(/native\/assets\/[A-Za-z0-9_.\/-]+/g) ?? [])
          found.add(asset);
  return [...found];
}

export function sourceRecipes(builds, workspace) {
  const recipes = [];
  for (const [name, entry] of Object.entries(builds.games)) for (const [variant, definition] of Object.entries(entry.variants)) {
    if (!['normal', 'multiplayer'].includes(variant)) continue;
    if (entry.builder === 'prebuilt' && entry.sourceBuild == null && definition.sourceBuild == null) continue;
    const recipe = {...entry.sourceBuild, ...definition.sourceBuild};
    const game = workspace.repositories[definition.workspaceRepository ?? entry.workspaceRepository].replace(/^ports\//, '');
    recipes.push({name: name + ' ' + variant, game, inputs: recipe.workspaceInputs ?? []});
  }
  return recipes;
}
