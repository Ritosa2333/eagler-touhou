import {sha256Hex} from '../package/package-integrity.mjs';
import {PRODUCT_CONTENT, originalResourcePath} from '../lib/content-definition.mjs';

import {legacySlots, legacyPreloadGameData, isLegacyPreloadPackage} from '../lib/contracts/legacy-preload.mjs';
export {legacyPreloadGameData, isLegacyPreloadPackage} from '../lib/contracts/legacy-preload.mjs';

export async function readPreloadOriginalFiles(game, blob, overrides = new Map()) {
  const {readRetailArchive}=await import('../src/launcher/retail-archive.mjs');
  const slots = legacySlots[game];
  if (!slots || !(blob instanceof Blob) || !legacyPreloadGameData(game, {bytes:blob.size})) {
    // th07.data can also be the unmodified original archive at another size.
    if (game === 'th07' && blob instanceof Blob) {
      await readRetailArchive(blob, game);
      return new Map([['/th07.dat',blob]]);
    }
    throw Error(`${game}: unsupported legacy DATA layout; the existing installation was preserved`);
  }
  const files = new Map();
  let offset = 0;
  for (const [path,bytes] of slots) {
    const content = overrides.get(path) ?? blob.slice(offset, offset+bytes);
    offset += bytes;
    if (/\.dat$/i.test(path)) await readRetailArchive(content, game);
    else if (String.fromCharCode(...new Uint8Array(await content.slice(0,8).arrayBuffer())) !== '\x89PNG\r\n\x1a\n') continue;
    const target = path.endsWith('.png') ? '/' + PRODUCT_CONTENT[game].hostPreparation.dataAssets.focusHitbox.output : path;
    files.set(target,content);
  }
  return files;
}

/** Prepare the new generation without touching the current installation. */
export function preloadOutputLayout(descriptor) {
  return isLegacyPreloadPackage({descriptor}) ? PRODUCT_CONTENT[descriptor.game].dataLayout : null;
}

export async function splitPreloadPackage(generation, {read, signal}) {
  const dataLayout = preloadOutputLayout(generation?.descriptor);
  if (!dataLayout) return null;
  const descriptor = structuredClone(generation.descriptor), game = descriptor.game;
  delete descriptor.runtime;
  delete descriptor.runtimes;
  delete descriptor.defaultRuntime;
  const removedCode = new Set();
  for (const id of Object.keys(descriptor.files)) {
    if (/\.(html|m?js|wasm)$/i.test(descriptor.files[id].target)) {
      removedCode.add(id);
      delete descriptor.files[id];
      descriptor.base.files=descriptor.base.files.filter(file=>file!==id);
    }
  }
  for (const component of Object.values(descriptor.components)) {
    if (component.files) component.files = component.files.filter(id => !removedCode.has(id));
    if (component.entries) component.entries = component.entries.filter(entry => !removedCode.has(entry.file));
  }
  const dataId = descriptor.runtimeRequirement.dataFile, overrides = new Map();
  for (const id of descriptor.base.files) {
    const path = descriptor.files[id]?.target;
    if (id !== dataId && legacySlots[game].some(([target])=>target===path)) overrides.set(path, await read(id));
  }
  const decoded = await readPreloadOriginalFiles(game, await read(dataId), overrides);
  signal?.throwIfAborted();
  const payloads = new Map(), originals = PRODUCT_CONTENT[game].original.files.map(name=>'/'+name);
  const remove = new Set(Object.keys(descriptor.files).filter(id=>id===dataId || decoded.has(descriptor.files[id].target)));
  for (const id of remove) delete descriptor.files[id];
  descriptor.base.files = descriptor.base.files.filter(id=>id===dataId || !remove.has(id));
  for (const component of Object.values(descriptor.components)) if (component.files) component.files = component.files.filter(id=>!remove.has(id));
  const dataFiles = [];
  for (const [path,blob] of decoded) {
    const index = originals.indexOf(path), id = index===0 ? dataId : index>0 ? `original:${index}` : 'focus-hitbox';
    const sha256 = await sha256Hex(blob);
    signal?.throwIfAborted();
    const previous = generation.descriptor.files[id];
    // th07.data is already the exact original archive. Preserve its revision
    // so the existing generation planner reuses its verified object reference.
    const revision = previous?.bytes === blob.size && previous.sha256 === sha256 ? previous.revision : `local-${sha256.slice(0,24)}`;
    descriptor.files[id] = {target:path,source:originalResourcePath(game,path.slice(1),sha256),bytes:blob.size,sha256,revision};
    payloads.set(id,blob);
    if (index>=0) {if (!descriptor.base.files.includes(id)) descriptor.base.files.push(id);dataFiles.push(id);}
    else {descriptor.components['focus-hitbox'] = {type:'resource',files:[id]};descriptor.base.files.push(id);dataFiles.push(id);}
  }
  descriptor.runtimeRequirement = {...descriptor.runtimeRequirement, dataFile:dataId, dataFiles, dataLayout};
  descriptor.revision = 'original-' + (await sha256Hex(new TextEncoder().encode(JSON.stringify(descriptor.files)))).slice(0,32);
  return {descriptor,payloads};
}
