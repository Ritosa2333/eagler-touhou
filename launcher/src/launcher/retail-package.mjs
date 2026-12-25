import {PRODUCT_GAMES, HOST_PROTOCOL} from '../../../common/contracts/product-catalog.mjs';
import {PRODUCT_CONTENT} from '../../lib/content-definition.mjs';
import {PACKAGE_DESCRIPTOR_SCHEMA} from '../../package/package-descriptor.mjs';
import {sha256Hex} from '../../package/package-integrity.mjs';
import {parseBgmTracks, readRetailArchive, readRetailBgmIndex, readRetailThaEntry} from './retail-archive.mjs';
import {TH13_DATA_LAYOUT, TH13_DATA_MAGIC, TH13_DATA_SCHEMA, TH13_MUSIC_FILES, th13MusicRanges} from '../../lib/th13-content-layout.mjs';
import {th075ResourcePackage} from '../../package/th075-resources.mjs';

const MiB = 1024 * 1024;
const supported = new Set(['th06', 'th07', 'th075', 'th08', 'th09', 'th10', 'th11', 'th12', 'th128', 'th13', 'th14', 'th143', 'th15', 'th155', 'th16', 'th17', 'th19', 'th20']);
const encoder = new TextEncoder();

function retailPcmWave(pcm) {
  const header = new Uint8Array(44);
  header.set(encoder.encode('RIFF'), 0);
  header.set(encoder.encode('WAVEfmt '), 8);
  header.set(encoder.encode('data'), 36);
  const view = new DataView(header.buffer);
  view.setUint32(4, pcm.size + 36, true);
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 2, true);
  view.setUint32(24, 44100, true);
  view.setUint32(28, 176400, true);
  view.setUint16(32, 4, true);
  view.setUint16(34, 16, true);
  view.setUint32(40, pcm.size, true);
  return new Blob([header, pcm], {type: 'audio/wav'});
}

export function supportsRetailImport(game) {
  return supported.has(game);
}

export function retailFontTargets(game) {
  const product = PRODUCT_GAMES[game], fontTargets = [...(product.requiredShared ?? [])];
  const optionalFontTargets = product.requiredShared?.length === 0 ? []
    : ['/msgothic.ttc', '/unifont.otf'].filter(target => !fontTargets.includes(target));
  return {fontTargets, optionalFontTargets};
}

export function retailRequiredFiles(game) {
  if (!supportsRetailImport(game)) return [];
  if (PRODUCT_GAMES[game].package.localArchive) return [PRODUCT_GAMES[game].package.localArchive];
  return game === 'th06' || game === 'th075' ? PRODUCT_CONTENT[game].original.files : [`${game}.dat`];
}
export function retailSupplementalTargets(game) {
  return (PRODUCT_CONTENT[game]?.original.optionalFiles??[]).map(name=>'/'+name);
}

export function retailArchiveLimits(game) {
  const datLimit = game === 'th19' || game === 'th20' ? 600 * MiB : 128 * MiB;
  const limits = Object.fromEntries(retailRequiredFiles(game).map(name => [name.toLowerCase(), datLimit]));
  limits['msgothic.ttc'] = limits['unifont.otf'] = 64 * MiB;
  for (const target of retailSupplementalTargets(game)) limits[target.slice(1)] = 2 * MiB;
  if (game === 'th075') {
    limits['th075.dat'] = 800 * MiB; limits['th075b.dat'] = 192 * MiB; limits['th075bgm.dat'] = 512 * MiB;
  } else if (game === 'th06') {
    for (const suffix of ['cm', 'ed', 'in', 'md', 'st', 'tl']) limits['th06_' + suffix + '.dat'] = datLimit;
  } else {
    limits['thbgm.dat'] = 1024 * MiB;
  }
  if (game === 'th13') {
    limits['thbgmogg.dat'] = limits['thbgm.ogg'] = 64 * MiB;
  }
  for (const name of PRODUCT_CONTENT[game].music.ogg.files) {
    limits[name] = (game === 'th13' ? 8 : 64) * MiB;
    if (game === 'th06') limits[name.replace(/\.ogg$/, '.wav')] = 64 * MiB;
  }
  return limits;
}

function indexSources(files, game) {
  const sources = new Map();
  for (const file of files) {
    if (!(file instanceof Blob) || typeof file.name !== 'string') throw Error('Invalid original game file');
    const path = (file.archivePath || file.webkitRelativePath || file.name).toLowerCase();
    const slash = path.lastIndexOf('/');
    const name = path.slice(slash + 1);
    if (!/\.(?:dat|wav|ogg|ttc|otf)$/.test(name) && !retailSupplementalTargets(game).includes('/' + name) &&
        !(game === 'th13' && TH13_MUSIC_FILES.includes(name))) continue;
    const alias = PRODUCT_CONTENT[game]?.original.aliases?.[name];
    const key = alias ? path.slice(0, slash + 1) + alias.toLowerCase() : path;
    if (sources.has(key)) throw Error(`Duplicate input file: ${path}`);
    sources.set(key, file);
  }
  return sources;
}

function locateGameFolder(sources, required) {
  const primary = required[0].toLowerCase();
  const roots = [...sources.keys()].filter(path => path === primary || path.endsWith(`/${primary}`))
    .map(path => path.slice(0, -primary.length));
  const complete = roots.filter(root => required.every(name => sources.has(root + name.toLowerCase()) || sources.has(name.toLowerCase())));
  if (complete.length !== 1) throw Error(complete.length ? 'The selection contains multiple copies of this game' : `Missing game files: ${required.join(', ')}`);
  return complete[0];
}

async function prepareTh13Data(archive, directory, read, encodeOgg, onTrack, signal) {
  let music = await read('thbgmogg.dat', 128 * MiB) ??
    await read('bgm-ogg/thbgm.ogg', 64 * MiB) ?? await read('assets/thbgm.ogg', 64 * MiB) ??
    await read('thbgm.ogg', 64 * MiB);
  if (!music) {
    const parts = await Promise.all(TH13_MUSIC_FILES.map(async name =>
      await read('bgm-ogg/' + name, 8 * MiB) ?? await read(name, 8 * MiB)));
    if (parts.some(Boolean)) {
      if (parts.some(part => !part)) throw Error('Incomplete TH13 music shards');
      music = new Blob(parts);
      if (th13MusicRanges(music.size).some(({start, end}, index) => end - start !== parts[index].size))
        throw Error('Invalid TH13 music shard lengths');
    }
  }
  if (!music) {
    const pcm = await read('thbgm.dat', 1024 * MiB);
    if (pcm && (await pcm.slice(0, 4).text() !== 'ZWAV' || pcm.size % 4)) throw Error('Invalid th13 PCM archive');
    if (pcm) {
      onTrack?.({name: 'thbgm.ogg', completed: 0, total: 1});
      // The original sample offsets include the 16-byte PCM header.
      music = await encodeOgg(pcm, {pcm: true, signal});
    }
  }
  if (music && await music.slice(0, 4).text() !== 'OggS') throw Error('Invalid TH13 Vorbis archive');
  // TH13's retail table repeats some names. Match thdat extraction: the
  // final entry at a name is the one that reaches the prepared directory.
  const entries = new Map();
  for (const entry of directory) {
    if (entry.length > 0 && /^[a-z0-9_-]+\.(?:png|anm|ecl|std|sht|msg|wav|rpy|fmt|txt|ver)$/.test(entry.name)) {
      entries.set(entry.name, entry);
    }
  }
  if (['default.ecl', 'pl00.anm', 'title.anm', 'ascii.anm', 'thbgm.fmt'].some(name => !entries.has(name)))
    throw Error('Invalid TH13 archive contents');
  const files = [], payloads = [];
  let offset = 0;
  async function add(name, blob) {
    const sha256 = await sha256Hex(blob);
    signal?.throwIfAborted();
    files.push({path: 'assets/' + name, offset, bytes: blob.size, sha256});
    payloads.push(blob);
    offset += blob.size;
  }
  for (const name of Array.from(entries.keys()).sort()) {
    const entry = entries.get(name);
    signal?.throwIfAborted();
    if (offset + entry.length > 192 * MiB) throw Error('TH13 archive exceeds the supported size');
    await add(entry.name, new Blob([await readRetailThaEntry(archive, 'th13', entry, 32 * MiB)]));
  }
  const musicParts = music ? th13MusicRanges(music.size).map(({name, start, end}) =>
    ({name, ogg: music.slice(start, end)})) : [];
  for (const {name, ogg} of musicParts) await add(name, ogg);
  const header = new Uint8Array(12);
  header.set(encoder.encode(TH13_DATA_MAGIC));
  const manifest = encoder.encode(JSON.stringify({schema: TH13_DATA_SCHEMA, game: 'th13', layout: TH13_DATA_LAYOUT, files}));
  new DataView(header.buffer).setUint32(8, manifest.length, true);
  return {data: new Blob([header, manifest, ...payloads]), musicParts};
}

async function retailRevision(files) {
  const content = Object.values(files).map(({target, sha256}) => [target, sha256]);
  return 'retail-' + (await sha256Hex(encoder.encode(JSON.stringify(content)))).slice(0, 32);
}

// Keep the installed DAT and locally encoded tracks when the player changes language.
export async function replaceTh128RetailLanguage(current, edition) {
  const files = {...current.files};
  const previous = current.components.language?.entries ?? [];
  for (const row of previous) if (row.id === edition.id) delete files[row.file];
  const {id, title, blob} = edition, name = (id === 'ja' ? 'lang_ja' : id) + '.zip';
  const file = 'language:' + id, sha256 = await sha256Hex(blob);
  files[file] = {source: 'games/th128/language/' + name, target: '/__eagler/language/' + name,
    bytes: blob.size, sha256, revision: 'local-' + sha256.slice(0, 24)};
  const language = {type: 'language', entries: [{id, title, file}, ...previous.filter(row => row.id !== id)]};
  return {...current, files, components: {...current.components, language}, revision: await retailRevision(files)};
}

export async function createRetailPackage({game, expected, inputs, fontTargets = [], optionalFontTargets = [], loadResource, loadTh128Language, languageAtLaunch = false, encodeOgg, compressResource, reuseResource, onTrack, onPackage, onDataProgress, signal}) {
  const required = retailRequiredFiles(game);
  if (!required.length) throw Error('Original file conversion is unavailable for this game');
  const layout = PRODUCT_CONTENT[game].dataLayout;
  if (expected && expected.layout !== layout && !(game === 'th075' && expected.layout === 'sha256-31f13ab255731fc7490659c30a8105ce7377a873c26ef64c8c7af1e9e0669759'))
    throw Error('This Runtime uses a different game archive layout');
  signal?.throwIfAborted();
  const sources = indexSources(inputs, game);
  const root = locateGameFolder(sources, required);
  async function read(name, max) {
    const key = name.toLowerCase();
    let entry = sources.get(root + key) ?? sources.get(key);
    if (!entry && (key === 'thbgm.dat' || key === 'msgothic.ttc' || key === 'unifont.otf')) {
      const matches = [...sources].filter(([path]) => path.endsWith('/' + key));
      if (matches.length > 1) throw Error(`The selection contains multiple ${name} files`);
      entry = matches[0]?.[1];
    }
    if (!entry) return null;
    signal?.throwIfAborted();
    if (!entry.size || entry.size > max) throw Error(`${name}: invalid file size`);
    return entry;
  }

  const archives = new Map();
  let directory;
  const limits = retailArchiveLimits(game);
  for (const name of required) {
    const blob = await read(name, limits[name.toLowerCase()]);
    archives.set(name, blob);
    if (game === 'th075') continue;
    directory = await readRetailArchive(blob, game);
    if (game !== 'th06' && !directory.some(entry => new RegExp(`(?:^|/)${game}_\\d{3,4}[a-z]\\.ver$`).test(entry.name)))
      throw Error(`${name}: game version marker does not match ${game.toUpperCase()}`);
  }

  const product = PRODUCT_GAMES[game];
  const files = {}, payloads = new Map(), base = [], music = [];
  const resources075=[];
  const targets = new Set();
  async function addFile(target, blob, ids = base, id = `file-${payloads.size}`) {
    signal?.throwIfAborted();
    if (targets.has(target)) throw Error(`Duplicate package resource: ${target}`);
    const sha256 = await sha256Hex(blob);
    signal?.throwIfAborted();
    files[id] = {source: `files/${id}/${target.split('/').at(-1)}`, target, bytes: blob.size, sha256, revision: `local-${sha256.slice(0, 24)}`};
    targets.add(target);
    payloads.set(id, blob);
    ids.push(id);
  }
  const archive = archives.get(required[0]);
  const th13 = game === 'th13' ? await prepareTh13Data(archive, directory, read, encodeOgg, onTrack, signal) : null;
  let th075, tracks075;
  if (game === 'th075') {
    const {th075Resources, th075MusicTracks} = await import('./th075-retail.mjs');
    const converted = await th075Resources(archive, archives.get('th075b.dat'), {signal,onProgress:onDataProgress,compressResource,reuseResource});
    const prepared = await th075ResourcePackage(converted.index,{layout});
    Object.assign(files,prepared.descriptor.files);
    for (const [id,file] of Object.entries(files)) {
      const blob = id === 'game-data' ? prepared.payloads.get(id) : converted.payloads.get(file.target);
      payloads.set(id,blob);targets.add(file.target);
      if(id==='game-data')base.push(id);else resources075.push(id);
    }
    th075 = true;
    const soundtrack = await read('th075bgm.dat', limits['th075bgm.dat']);
    if (soundtrack) tracks075 = await th075MusicTracks(soundtrack);
  }
  if (!th075) await addFile(product.package.dataTarget, th13?.data ?? archive, base, product.package.dataFileId);
  if (product.dataProvider === 'original-files') {
    for (const name of required.slice(1)) await addFile('/' + name, archives.get(name));
  }
  const supplemental=[];
  for (const target of retailSupplementalTargets(game)) {
    const blob=await read(target.slice(1),2*MiB)??await loadResource?.(target);
    if (!blob) continue;
    if (blob.size<=0 || blob.size>2*MiB) throw Error('Invalid supplemental resource: '+target);
    if (target.endsWith('.png') && String.fromCharCode(...new Uint8Array(await blob.slice(0,8).arrayBuffer()))!=='\x89PNG\r\n\x1a\n')
      throw Error('Invalid PNG resource: '+target);
    await addFile(target,blob,supplemental);
  }
  base.push(...supplemental);
  let edition;
  if (game === 'th128') {
    const row = files[product.package.dataFileId];
    row.source = 'games/th128/th128.dat';
    if (expected?.sha256 && expected.sha256 !== row.sha256) throw Error('TH12.8 DAT differs from the declared original');
    if (!languageAtLaunch) {
      edition = await loadTh128Language?.(row.sha256);
      if (edition && !['ja', 'lang_zh-hans', 'lang_en'].includes(edition.id)) throw Error('TH12.8 server language package is unavailable');
    }
  }
  for (const target of new Set([...fontTargets, ...optionalFontTargets])) {
    const name = target.slice(1);
    const blob = await read(name, 64 * MiB) ?? await loadResource?.(target);
    if (!blob && !fontTargets.includes(target)) continue;
    if (!blob?.size || blob.size > 64 * MiB) throw Error(`Missing shared font: ${name}`);
    const header = new Uint8Array(await blob.slice(0, 4).arrayBuffer());
    const magic = String.fromCharCode(...header);
    if (header.length !== 4 || !['ttcf', 'OTTO', '\0\x01\0\0', 'true'].includes(magic)) throw Error(`Invalid shared font: ${name}`);
    await addFile(target, blob);
  }

  const bgm = game === 'th06' || game === 'th075' || th13 ? null : await read('thbgm.dat', 1024 * MiB);
  let packedTracks = [];
  if (bgm) {
    const header = await bgm.slice(0, 8).arrayBuffer();
    if (header.byteLength !== 8 || new TextDecoder().decode(header.slice(0, 4)) !== 'ZWAV' ||
        new DataView(header).getUint32(4, true) !== 1) throw Error('Invalid thbgm.dat header');
    packedTracks = parseBgmTracks(await readRetailBgmIndex(archive, game, directory), bgm.size);
  }
  const tracks = th13?.musicParts ??
    (packedTracks.length ? packedTracks : PRODUCT_CONTENT[game].music.ogg.files.map(name => ({name})));
  const mount = product.package.musicMounts.ogg;
  const retainPcm = game === 'th128' && !!bgm;
  if (retainPcm && (tracks.length !== PRODUCT_CONTENT.th128.music.ogg.files.length ||
      tracks.some(track => !PRODUCT_CONTENT.th128.music.ogg.files.includes(track.name))))
    throw Error('Invalid TH12.8 original soundtrack tracks');
  const planned = [];
  for (const track of tracks) {
    const name = track.name;
    if (retainPcm) {
      planned.push(track);
      continue;
    }
    const ogg = track.ogg ?? (game === 'th128' ? await read(`music/ogg/${name}`, 64 * MiB) : null) ??
      await read(`bgm-ogg/${name}`, 64 * MiB) ?? await read(`music/${name}`, 64 * MiB) ??
      await read(`bgm/${name}`, 64 * MiB) ?? await read(name, 64 * MiB);
    const wavName = name.replace(/\.ogg$/, '.wav');
    const wav = !ogg && game === 'th06' ? await read('bgm/' + wavName, 64 * MiB) ?? await read(wavName, 64 * MiB) : null;
    const pcm = tracks075?.get(name)?.pcm;
    if (ogg || wav || pcm || bgm) planned.push({...track, ogg, wav, pcm});
  }
  const startup = product.musicRuntime.startupTracks ?? [];
  planned.sort((a, b) => {
    const rank = name => startup.includes(name) ? startup.indexOf(name) : startup.length;
    return rank(a.name) - rank(b.name);
  });
  const progressive = game !== 'th13' && !retainPcm && typeof onPackage === 'function';
  const importId = () => globalThis.crypto?.randomUUID?.().replaceAll('-', '') || `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;
  const revision = progressive ? `retail-${importId()}` : null;
  if (progressive) for (const [index, {name}] of planned.entries()) {
    const id = game === 'th128' ? 'ogg:' + name : `music-${index}`;
    // The original track list fixes paths before encoding. OGG sizes/hashes
    // are not known yet; each immutable Store object records its own digest.
    files[id] = {source: game === 'th128' ? 'games/th128/music/ogg/' + name : `files/${id}/${name}`, target: `${mount}/${name}`, revision};
    music.push(id);
  }
  function descriptor(version) {
    return {schema: PACKAGE_DESCRIPTOR_SCHEMA, game, gameVersion: 'original', revision: version,
      runtimeRequirement: {protocol: HOST_PROTOCOL, target: game, dataFile: product.package.dataFileId, dataLayout: layout,
        ...(game === 'th075' ? {th075Resources:1} : {}),
        ...(product.dataProvider === 'original-files' ? {dataFiles: [...base.filter(id => /\.dat$/i.test(files[id].target)),...supplemental]} : {}),
        ...(retainPcm ? {retailPcm: 1} : game === 'th128' ? {retailVorbis: 1} : {})},
      files, base: {files: base}, components: {
        ...(resources075.length?{resources:{type:'resource',files:resources075}}:{}),
        ...(supplemental.length?{'extra-resources':{type:'resource',files:supplemental}}:{}),
        ...(music.length ? {ogg: {type: game === 'th128' ? 'ogg' : 'music', files: music}} : {}),
        ...(edition ? {language: {type: 'language', entries: []}} : {}),
      }};
  }
  const publish = async (completed, name = '') => {
    if (!progressive) return;
    let snapshot = structuredClone(descriptor(revision));
    const available = new Map(payloads);
    if (edition) {
      snapshot = {...await replaceTh128RetailLanguage(snapshot, edition), revision};
      available.set(snapshot.components.language.entries[0].file, edition.blob);
    }
    await onPackage({descriptor: snapshot, payloads: available}, {name, completed, total: planned.length});
  };
  // DATA and the declared soundtrack are available before encoding starts.
  // Launch preparation owns the first-two-track barrier, just like downloads.
  if (progressive) await publish(0);
  for (const [index, track] of planned.entries()) {
    signal?.throwIfAborted();
    const {name, ogg, wav, pcm} = track;
    if (retainPcm) {
      const file = name.replace(/\.ogg$/, '.wav');
      const id = 'ogg:' + name;
      await addFile(`${mount}/${file}`, retailPcmWave(bgm.slice(track.offset, track.offset + track.length)), music, id);
      files[id].source = 'games/th128/music/' + file;
      onDataProgress?.({completed: index + 1, total: planned.length});
      continue;
    }
    let converted = ogg;
    if (!converted && (wav || pcm || bgm)) {
      onTrack?.({name, completed: index, total: planned.length});
      const input = wav || pcm || bgm.slice(track.offset, track.offset + track.length);
      converted = await encodeOgg(input, {pcm: !wav, signal});
    }
    if (converted) {
      if (!th13 && await converted.slice(0, 4).text() !== 'OggS') throw Error(`Invalid OGG resource: ${name}`);
      if (progressive) {
        payloads.set(music[index], converted);
        if (index + 1 >= Math.min(2, planned.length)) await publish(index + 1, name);
      } else {
        const id = game === 'th128' ? 'ogg:' + name : undefined;
        await addFile(`${mount}/${name}`, converted, music, id);
        if (id) files[id].source = 'games/th128/music/ogg/' + name;
      }
    }
  }

  const result = descriptor(revision ?? await retailRevision(files));
  let resolved = result;
  if (edition) {
    resolved = await replaceTh128RetailLanguage(result, edition);
    payloads.set(resolved.components.language.entries[0].file, edition.blob);
  }
  const packageData = {descriptor: resolved, payloads};
  // Publish the complete PCM soundtrack in one Store generation.
  if (retainPcm) await onPackage?.(packageData, {name: '', completed: planned.length, total: planned.length});
  return packageData;
}
