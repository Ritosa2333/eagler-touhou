import {readFile} from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import {createHash} from 'node:crypto';
import {basename, dirname, resolve} from 'node:path';
import {Unzip, UnzipInflate} from 'fflate';
import {PRODUCT_GAMES} from './contracts/product-catalog.mjs';
import {validateResourceIndex,RESOURCE_LAYOUT,storyResource} from './contracts/th075-content.mjs';
import {validatePackageDescriptor,canonicalPackagePayload} from '../package/package-descriptor.mjs';
import {isDeepStrictEqual} from 'node:util';
import {originalResourcesRequireImport} from './contracts/resource-mode.mjs';

export function assertTh075RequiredFonts(descriptor) {
  const targets = new Set((descriptor?.base?.files ?? []).map(id => descriptor.files[id]?.target));
  if (!PRODUCT_GAMES.th075.requiredShared.every(target => targets.has(target))) {
    throw Error('th075: both required shared fonts must be in the base package');
  }
}

/** Verify a packaging-only migration against its approved original-content proof. */
export async function assertTh075ResourceUpdate({site, resources, previous, entry, runtime}) {
  const read = async path => JSON.parse(await readFile(path, 'utf8'));
  const digest = bytes => createHash('sha256').update(bytes).digest('hex');
  const same = isDeepStrictEqual;
  const omit = (value, keys) => Object.fromEntries(Object.entries(value).filter(([key]) => !keys.includes(key)));
  const fields = ['package', 'gameData', 'languages', 'languageOptions', 'th075MultiplayerAssets'];
  if (!same(omit(previous, fields), omit(entry, fields)) || entry.th075MultiplayerAssets ||
      entry.gameData?.path !== 'th075.resources.json' || entry.gameData.layout !== RESOURCE_LAYOUT ||
      runtime.dataLayout !== RESOURCE_LAYOUT || !/^th075-[a-f0-9]{16}\.package\.json$/.test(entry.package?.descriptor ?? '')) {
    throw Error('th075: independent resource update requires matching immutable metadata');
  }
  const descriptorBytes = await readFile(resolve(resources, entry.package.descriptor));
  const descriptor = validatePackageDescriptor(JSON.parse(descriptorBytes));
  const before = validatePackageDescriptor(await read(resolve(site, previous.package.descriptor)));
  const revision = digest(canonicalPackagePayload(descriptor)).slice(0, 16);
  if (descriptor.game !== 'th075' || descriptor.runtimeRequirement?.th075Resources !== 1 ||
      descriptor.revision !== revision || entry.package.revision !== revision ||
      entry.package.descriptor !== `th075-${revision}.package.json` ||
      descriptor.runtimeRequirement.dataLayout !== RESOURCE_LAYOUT ||
      !same(omit(before, ['revision', 'runtimeRequirement', 'files', 'components']),
        omit(descriptor, ['revision', 'runtimeRequirement', 'files', 'components']))) {
    throw Error('th075: independent Package identity or retained metadata differs');
  }
  assertTh075RequiredFonts(descriptor);
  const oldResources = new Set(before.components.resources?.files ?? []);
  for (const [id, file] of Object.entries(before.files)) {
    if (id !== 'game-data' && !oldResources.has(id) && !same(file, descriptor.files[id])) {
      throw Error('th075: existing music, language or font changed');
    }
  }
  if (!same(omit(before.components, ['resources']), omit(descriptor.components, ['resources']))) {
    throw Error('th075: unrelated components changed');
  }
  const added = Object.keys(descriptor.files).filter(id => !before.files[id] || oldResources.has(id));
  if (!added.length || !same(new Set(added), new Set(descriptor.components.resources?.files ?? []))) {
    throw Error('th075: independent resource component is incomplete');
  }
  for (const id of added) {
    const file = descriptor.files[id], suffix = file.target.endsWith('.z') ? '.z' : '.bin';
    if (!/^[a-f0-9]{64}$/.test(file.sha256) || file.source !== `games/th075/resources/${file.sha256}${suffix}`) {
      throw Error('th075: resource source must be content addressed');
    }
  }
  const inventory = await read(resolve(resources, 'resource-inventory.json'));
  for (const file of Object.values(descriptor.files)) {
    if (!Number.isSafeInteger(file.bytes) || file.bytes <= 0 || !/^[a-f0-9]{64}$/.test(file.sha256 ?? '') ||
        file.revision !== file.sha256.slice(0,16)) throw Error('th075: invalid published Package file identity');
    if (!same(inventory['/' + file.source], {bytes: file.bytes, sha256: file.sha256})) {
      throw Error('th075: resource lacks verified external inventory');
    }
  }
  const primary = descriptor.files['game-data'];
  if (!/^[a-f0-9]{64}$/.test(primary.sha256) || primary.source !== `games/th075/resources/${primary.sha256}.json`) {
    throw Error('th075: resource index must be content addressed');
  }
  const bytes = await readFile(resolve(resources, primary.source));
  if (bytes.length > 1024 * 1024 || bytes.length !== primary.bytes || digest(bytes) !== primary.sha256 ||
      primary.bytes !== entry.gameData.bytes || primary.sha256 !== entry.gameData.sha256) {
    throw Error('th075: independent resource index digest mismatch');
  }
  const index = validateResourceIndex(JSON.parse(bytes));
  const proof = await read(resolve(resources, 'previous-resources.json'));
  if (!same(proof.data, {bytes: before.files['game-data'].bytes, sha256: before.files['game-data'].sha256})) {
    throw Error('th075: original resource proof has a different baseline');
  }
  const originals = Object.fromEntries(index.files.map(file => [file.path,
    {bytes: file.rawBytes ?? file.bytes, sha256: file.rawSha256 ?? file.sha256}]));
  if (!same(originals, proof.resources)) throw Error('th075: independent resources changed original content');
  let oldBytes, oldSha;
  if (before.runtimeRequirement?.th075Resources === 1) {
    oldBytes = await readFile(resolve(resources, 'previous-resource-index.json'));
    oldSha = before.files['game-data'].sha256;
  } else {
    oldBytes = await readFile(resolve(site, previous.th075MultiplayerAssets.path));
    oldSha = previous.th075MultiplayerAssets.sha256;
  }
  if (digest(oldBytes) !== oldSha || JSON.parse(oldBytes).gameplayIdentity !== index.gameplayIdentity ||
      !same(previous.languages, entry.languages) || !same(previous.languageOptions, entry.languageOptions)) {
    throw Error('th075: gameplay identity or language selection changed');
  }
  return descriptorBytes;
}

async function assertLanguage(path, pack, language) {
  const hash = createHash('sha256'), documents = new Map();
  let received = 0;
  const unzip = new Unzip(file => {
    if (file.name.includes('/fonts/') && file.name.endsWith('.bin')) throw Error('th075: pre-generated language glyph bank is forbidden');
    if (!['manifest.json', 'thcrap/th075/localization/options.json'].includes(file.name)) return;
    if (documents.has(file.name)) throw Error('th075: duplicate language metadata');
    const chunks = []; let size = 0;
    documents.set(file.name, null);
    file.ondata = (error, bytes, final) => {
      if (error) throw error;
      size += bytes.length;
      if (size > 1024 * 1024) throw Error('th075: oversized language metadata');
      chunks.push(bytes);
      if (final) documents.set(file.name, JSON.parse(Buffer.concat(chunks).toString('utf8')));
    };
    file.start();
  });
  unzip.register(UnzipInflate);
  for await (const chunk of createReadStream(path, {highWaterMark: 65536})) {
    received += chunk.length; hash.update(chunk); unzip.push(chunk);
  }
  unzip.push(new Uint8Array(), true);
  const manifest = documents.get('manifest.json'), options = documents.get('thcrap/th075/localization/options.json');
  const encoding = options?.encoding, codes = new Set();
  if (received !== pack.bytes || hash.digest('hex') !== pack.sha256 ||
      manifest?.schema !== 'eagler-touhou/thcrap-static-pack/1' || manifest.game !== 'th075' ||
      manifest.language !== language || !Array.isArray(manifest.files) || !manifest.files.length || manifest.files.length !== pack.files ||
      options?.schema !== 'th075-localization/2' || options.fontFile !== '/unifont.otf' ||
      !Array.isArray(encoding) || !encoding.length || encoding.length > 65536 || encoding.some(row => {
        if (!Array.isArray(row) || row.length !== 2) return true;
        const [code, unicode] = row;
        if (!Number.isInteger(code) || code < 0 || code > 65535 || codes.has(code) ||
            !Number.isInteger(unicode) || unicode < 32 || unicode > 0x10ffff || unicode >= 0xd800 && unicode <= 0xdfff) return true;
        codes.add(code); return false;
      })) {
    throw Error('th075: complete localization/2 language package is required');
  }
}

/** The public refresher must fail safely even with an older private publisher. */
export async function assertTh075ResourceParameters({site, runtime, previous, next, resources}) {
  if (!next) return;
  const variants = ['runtime', 'multiplayerRuntime'];
  const small = await Promise.all(variants.map(async name => next[name] &&
    /th075Resources\s*:\s*1/.test(await readFile(resolve(runtime,next[name].root,'shell.mjs'),'utf8'))));
  if(small.some(Boolean)) {
    if(!small.every(Boolean))throw Error('th075: both Runtime variants must support independent resources');
    const oldSmall=await Promise.all(variants.map(async name=>{
      if(!previous?.[name])return false;
      return /th075Resources\s*:\s*1/.test(await readFile(resolve(site,dirname(new URL(previous[name],'https://site.invalid/').pathname.slice(1)),'shell.mjs'),'utf8'));
    }));
    let importOnly=false;
    try{importOnly=originalResourcesRequireImport(JSON.parse(await readFile(resolve(site,'site-manifest.json'),'utf8')),'th075');}catch{}
    if(!oldSmall.every(Boolean)&&!resources&&!importOnly)throw Error('th075: independent resources require a complete --game-resources candidate');
    if(resources) {
      const manifest=JSON.parse(await readFile(resolve(resources,'site-manifest.json'),'utf8')),game=manifest.games?.th075;
      if((!manifest.shared||!originalResourcesRequireImport(manifest,'th075'))&&(game || !oldSmall.every(Boolean))) {
        if(game?.gameData?.path!=='th075.resources.json'||game.gameData.layout!==RESOURCE_LAYOUT||!game.package?.descriptor)throw Error('th075: candidate still declares legacy DATA');
        const descriptor=validatePackageDescriptor(JSON.parse(await readFile(resolve(resources,game.package.descriptor),'utf8')));
        if(descriptor.runtimeRequirement?.th075Resources!==1)throw Error('th075: candidate Package must declare independent resources');
        assertTh075RequiredFonts(descriptor);
        const primary=descriptor.files[descriptor.runtimeRequirement.dataFile],bytes=await readFile(resolve(resources,primary.source));
        const digest=createHash('sha256').update(bytes).digest('hex');
        if(primary.target!=='/th075.resources.json'||bytes.length>1024*1024||bytes.length!==primary.bytes||digest!==primary.sha256||digest!==game.gameData.sha256||bytes.length!==game.gameData.bytes)throw Error('th075: candidate resource index identity mismatch');
        const index=validateResourceIndex(JSON.parse(bytes));
        if(!index.files.some(file=>storyResource(file.path)))throw Error('th075: complete story resources are required');
        for(const file of index.files) {
          const declaration=Object.values(descriptor.files).find(row=>row.target===file.path);
          if(!declaration||declaration.sha256!==file.sha256||declaration.bytes!==file.bytes)throw Error('th075: resource index and Package differ');
        }
      }
    }
  }
  const incoming = await Promise.all(variants.map(async name => next[name] &&
    (await readFile(resolve(runtime, next[name].root, 'shell.mjs'), 'utf8')).includes('th075-localization/2')));
  if (!incoming.some(Boolean)) return;
  if (!incoming.every(Boolean)) throw Error('th075: both Runtime variants must support localization/2');
  const existing = await Promise.all(variants.map(async name => {
    if (!previous?.[name]) return false;
    const path = new URL(previous[name], 'https://site.invalid/').pathname.slice(1);
    return (await readFile(resolve(site, dirname(path), 'shell.mjs'), 'utf8')).includes('th075-localization/2');
  }));
  if (!existing.every(Boolean) && !resources) {
    throw Error('th075: localization/2 Runtime requires a complete --game-resources candidate');
  }
  if (existing.every(Boolean) && !resources) return;
  let manifest;
  try {manifest = JSON.parse(await readFile(resolve(resources, 'site-manifest.json'), 'utf8'));}
  catch {throw Error('th075: resource candidate must contain a valid Site Manifest');}
  if (existing.every(Boolean) && !Object.hasOwn(manifest.games ?? {}, 'th075')) return;
  const game = manifest.games?.th075;
  if(existing.every(Boolean)&&manifest.shared&&originalResourcesRequireImport(manifest,'th075'))return;
  const languages = game?.languages;
  if (!Array.isArray(languages) || languages.length !== 2 ||
      new Set(languages.map(item => item.id)).size !== 2 ||
      !languages.every(item => ['lang_en', 'lang_zh-hans'].includes(item.id))) {
    throw Error('th075: resource candidate must contain both complete th075 languages');
  }
  for (const {id, pack} of languages) {
    if (!pack || !/^[a-f0-9]{64}$/.test(pack.sha256) ||
        basename(pack.url) !== `${id}-${pack.sha256.slice(0, 16)}.zip`) throw Error('th075: invalid language package identity');
    await assertLanguage(resolve(resources, 'language-verification', basename(pack.url)), pack, id);
  }
  const descriptor = JSON.parse(await readFile(resolve(resources, game.package.descriptor), 'utf8'));
  assertTh075RequiredFonts(descriptor);
}
