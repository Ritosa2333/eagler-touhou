import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {dirname, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

// Reuse the published resource identity while rebuilding the current adapters.
// Original resources stay outside the directory Runtime and release archives.
export async function preparePc98CandidateInputs({root, game, directory, descriptor, readResource, readRuntime}) {
  const {ManagedContent} = await import(pathToFileURL(resolve(root, 'ports', game, 'web/managed-data.mjs')));
  const bytes = await readResource(descriptor.files['game-data']);
  const content = await ManagedContent.open(bytes, game);
  const assets = resolve(directory, 'resource-inputs', descriptor.files['game-data'].sha256);
  for (const [name] of content.files) {
    const target = resolve(assets, name);
    await mkdir(dirname(target), {recursive:true});
    const response = await content.fetch(name);
    await writeFile(target, new Uint8Array(await response.arrayBuffer()));
  }
  if (game !== 'th03') {
    const upstream = JSON.parse(await readFile(resolve(root, 'ports', game, 'source-import.json'), 'utf8'));
    for (const name of upstream.resources) {
      if (content.files.has(name)) continue;
      const music = /^bgm\/akyu\/(\d{2})\.opus$/.exec(name);
      const item = music && descriptor.files[`ogg:${music[1]}.ogg`];
      if (music && !item) throw Error(`${game}: published music input is missing: ${name}`);
      const target = resolve(assets, name);
      await mkdir(dirname(target), {recursive:true});
      await writeFile(target, music ? await readResource(item) : await readRuntime(name));
    }
  }
  return {assets, content};
}

export async function verifyPc98ResourceReuse({root, game, content, directory}) {
  const {ManagedContent} = await import(pathToFileURL(resolve(root, 'ports', game, 'web/managed-data.mjs')));
  const candidate = await ManagedContent.open(await readFile(resolve(directory, 'content', game + '.data')), game);
  const records = value => JSON.stringify([...value.files].map(([path, item]) =>
    [path, item.bytes, item.sha256]).sort(([a], [b]) => a.localeCompare(b)));
  if (records(content) !== records(candidate)) throw Error(`${game}: generated resources changed; prepare a verified resource update`);
  for (const [path] of candidate.files) await candidate.fetch(path);
}
