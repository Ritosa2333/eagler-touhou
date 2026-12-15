import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {dirname, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';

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
      // Album bodies are a Package component, not an input to its programs.
      if (music) continue;
      const target = resolve(assets, name);
      await mkdir(dirname(target), {recursive:true});
      await writeFile(target, await readRuntime(name));
    }
  }
  return {assets, content};
}

export async function verifyPc98ResourceReuse({root, game, content, directory}) {
  const {ManagedContent, obsoleteGlyphAsset} = await import(pathToFileURL(resolve(root, 'ports', game, 'web/managed-data.mjs')));
  const th03Text = game === 'th03' ? await import(pathToFileURL(resolve(root, 'common/formats/th03-content.mjs'))) : null;
  const candidate = await ManagedContent.open(await readFile(resolve(directory, 'content', game + '.data')), game);
  async function records(value, legacy) {
    const rows=[];
    for (const [path,item] of value.files) {
      if (legacy && game === 'th03' && obsoleteGlyphAsset(path)) continue;
      const sha256 = legacy && th03Text && path === th03Text.replayPatchPath
        ? createHash('sha256').update(th03Text.stripReplayPatchPauseLetters(new Uint8Array(await (await value.fetch(path)).arrayBuffer()))).digest('hex')
        : item.sha256;
      rows.push([path,item.bytes,sha256]);
    }
    return JSON.stringify(rows.sort(([a], [b]) => a.localeCompare(b)));
  }
  if (await records(content, true) !== await records(candidate, false)) throw Error(`${game}: generated resources changed; prepare a verified resource update`);
  for (const [path] of candidate.files) await candidate.fetch(path);
}
