import {oggStartup, requiresCompleteOgg} from '../app/services/game-music-selection';
import assert from 'node:assert/strict';
import {test, vi} from 'vitest';
import {zipSync} from 'fflate';
import {expandRetailInputs, isOriginalGameSelection} from '../app/services/retail-input-archive.ts';
import {sha256Hex} from '../package/package-integrity.mjs';
import {PRODUCT_CONTENT} from '../lib/content-definition.mjs';
import {createRetailPackage, retailArchiveLimits, retailFontTargets, retailRequiredFiles} from '../src/launcher/retail-package.mjs';
import {installPackageFromAcquisition} from '../package/package-installer.mjs';
import {readPackageObject} from '../package/package-store.mjs';
import {createPackageAcquisition} from '../app/services/package-acquisition.ts';
import {IDBFactory, IDBKeyRange} from 'fake-indexeddb';
import {createGameInstallation} from '../app/services/game-installation.ts';
import {canInstallGameData, requiresLocalGameData} from '../app/services/metadata.ts';
import {originalResourcesRequireImport} from '../src/contracts/resource-mode.mts';
import {ensureOggStartup, declareHostedOgg, installHostedOgg, remoteMusicResources} from '../app/services/game-resources';
import {createGameDownloads} from '../app/models/game-downloads';
import {startPreparedGameBackground} from '../app/services/game-preparation-background';
import {prepareGame} from '../app/services/game-preparation';
import {readCurrentPackageGeneration} from '../package/package-store.mjs';
import {readPreloadOriginalFiles, isLegacyPreloadPackage} from '../compat/preload-original-files.mjs';

test('TH16 original import recognizes its DATA, soundtrack and shared fonts', () => {
  assert.deepEqual(retailRequiredFiles('th16'), ['th16.dat']);
  const limits = retailArchiveLimits('th16');
  for (const file of ['th16.dat', 'thbgm.dat', 'th16_01.ogg', 'th128_08.ogg']) assert.ok(limits[file] > 0, file);
  assert.deepEqual(retailFontTargets('th16'), {fontTargets: ['/msgothic.ttc', '/unifont.otf'], optionalFontTargets: []});
});

test('th06 imports hitbox.png from the original archive as an optional independent file', async () => {
  const originals = Object.fromEntries(PRODUCT_CONTENT.th06.original.files.map(name =>
    ['game/' + name, new TextEncoder().encode('PBG3' + '\0'.repeat(12))]));
  const png = Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10);
  const importZip = async entries => createRetailPackage({game: 'th06', inputs:
    await expandRetailInputs([new File([zipSync(entries)], 'th06.zip')], retailArchiveLimits('th06'), '')});
  const {descriptor, payloads} = await importZip({...originals, 'game/hitbox.png': png});
  const id = descriptor.components['extra-resources'].files[0];
  assert.equal(descriptor.files[id].target, '/hitbox.png');
  assert.deepEqual(new Uint8Array(await payloads.get(id).arrayBuffer()), png);
  assert.ok(descriptor.runtimeRequirement.dataFiles.includes(id));
  assert.equal(Object.values(descriptor.files).some(file => file.target.endsWith('.data')), false);

  const without = await importZip(originals);
  assert.equal(without.descriptor.runtimeRequirement.dataFiles.length, 6);
  assert.equal(without.descriptor.components['extra-resources'], undefined);
  await assert.rejects(importZip({...originals, 'game/hitbox.png': new Uint8Array(8)}), /Invalid PNG/);
});

test('th06 DATA conversion emits hitbox.png with the extracted bytes', async () => {
  const png = Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10);
  const sizes = [935275, 2017777, 760223, 306003, 2964458, 1040706];
  const parts = [png, new Uint8Array(40500 - png.length), ...sizes.flatMap(bytes =>
    [new TextEncoder().encode('PBG3'), new Uint8Array(bytes - 4)])];
  const files = await readPreloadOriginalFiles('th06', new Blob(parts));
  assert.equal(files.size, 7);
  assert.ok(files.has('/hitbox.png'));
  assert.deepEqual(new Uint8Array(await files.get('/hitbox.png').slice(0, 8).arrayBuffer()), png);
  for (const name of PRODUCT_CONTENT.th06.original.files) assert.ok(files.has('/' + name));
});

for (const game of ['th14','th15','th16']) test(`${game} download finishes without waiting for the remaining local soundtrack`,async()=>{
  const generation={descriptor:{revision:'local',base:{files:['data']},files:{data:{target:`/${game}.dat`}},components:{}},files:{data:{objectId:'data'}}};
  for(const target of retailFontTargets(game).fontTargets){generation.descriptor.base.files.push(target);generation.descriptor.files[target]={target};generation.files[target]={objectId:target};}
  let acquired=0;
  const acquisition={getOriginalMusicTask:()=>({done:new Promise(()=>{}),getSnapshot:()=>({done:false,completed:2,total:20,generation})}),
    readCurrent:async()=>({generation}),getMetadata:()=>({siteManifest:{shared:{resourceMode:'hosted',gameDataImportOnly:true},games:{}}}),
    acquire:async()=>{acquired++;throw Error('must not mutate conversion generation');}};
  const service=createGameInstallation({acquisition,baseUrl:'https://launcher.invalid/',translate:key=>key});
  await service.download({game,version:'original',music:true},{signal:new AbortController().signal},()=>{throw Error('must not download music');});
  assert.equal(acquired,0);
});

test('installation waits for the local soundtrack owner before acquiring resources',async()=>{
  let finish,acquires=0;
  const done=new Promise(resolve=>{finish=resolve;});
  const acquisition={getOriginalMusicTask:()=>({done,getSnapshot:()=>({done:false})}),
    readCurrent:async()=>({generation:null}),
    acquire:async()=>{acquires++;throw Error('acquired after conversion');}};
  const service=createGameInstallation({acquisition,baseUrl:'https://launcher.invalid/',translate:key=>key});
  const pending=service.download({game:'th07',version:'original',music:true},{signal:new AbortController().signal},fetch);
  await Promise.resolve();assert.equal(acquires,0);
  finish();await assert.rejects(pending,/acquired after conversion/);assert.equal(acquires,1);
});

test('cancelling installation stops waiting without cancelling local music conversion',async()=>{
  const controller=new AbortController();let acquires=0;
  const acquisition={getOriginalMusicTask:()=>({done:new Promise(()=>{}),getSnapshot:()=>({done:false})}),
    acquire:async()=>{acquires++;}};
  const service=createGameInstallation({acquisition,baseUrl:'https://launcher.invalid/',translate:key=>key});
  const pending=service.download({game:'th07',version:'original',music:true},{signal:controller.signal},fetch);
  controller.abort();await assert.rejects(pending,{name:'AbortError'});assert.equal(acquires,0);
});

// A small, repacked TH07 DAT whose BGM table refers to replacement PCM.
// Use literal LZSS tokens so the fixture is independent of the decoder.
function literals(data) {
  const bits = Array.from(data, value => `1${value.toString(2).padStart(8, '0')}`).join('');
  return Uint8Array.from(bits.match(/.{1,8}/g), value => parseInt(value.padEnd(8, '0'), 2));
}
function th07(marker = 'th07_0100b.ver', tracks = 1) {
  const fmt = new Uint8Array(52 * tracks), index = new DataView(fmt.buffer);
  for (let n = 0; n < tracks; n++) {
    fmt.set(new TextEncoder().encode(`th07_${String(n + 1).padStart(2, '0')}.wav`), n * 52);
    for (const [at, value] of [[16, 16 + n * 8], [24, 4], [28, 8], [32, 0x20001], [36, 44100]]) index.setUint32(n * 52 + at, value, true);
  }
  const packed = literals(fmt), version = literals(Uint8Array.of(1));
  const entries = [['thbgm.fmt', 16, fmt.length], [marker, 16 + packed.length, 1]].flatMap(([name, start, size]) => {
    const label = new TextEncoder().encode(`${name}\0`), fields = new Uint8Array(12), view = new DataView(fields.buffer);
    view.setUint32(0, start, true); view.setUint32(4, size, true);
    return [...label, ...fields];
  });
  const header = new Uint8Array(16), fields = new DataView(header.buffer);
  header.set(new TextEncoder().encode('PBG4'));
  fields.setUint32(4, 2, true);
  fields.setUint32(8, 16 + packed.length + version.length, true);
  fields.setUint32(12, entries.length, true);
  return new File([header, packed, version, literals(entries)], 'th07.dat');
}

function th128Pcm() {
  const encrypt = (plain, key, step, block) => {
    const result = Buffer.from(plain);
    const tail = plain.length % block;
    const length = plain.length - (tail < block / 4 ? tail : 0) - (plain.length & 1);
    for (let start = 0; start < length; start += block) {
      const count = Math.min(block, length - start);
      let cursor = start;
      for (const parity of [1, 0]) {
        for (let index = count - 2 + parity; index >= 0; index -= 2) {
          result[cursor++] = plain[start + index] ^ (key & 255);
          key += step;
        }
      }
    }
    return result;
  };
  const names = PRODUCT_CONTENT.th128.music.ogg.files;
  const format = Buffer.alloc(names.length * 52);
  const samples = Buffer.alloc(16 + names.length * 8);
  samples.write('ZWAV'); samples.writeUInt32LE(1, 4);
  for (const [i, name] of names.entries()) {
    const start = i * 52, offset = 16 + i * 8;
    format.write(name.replace(/\.ogg$/, '.wav'), start);
    for (const [field, value] of [[16, offset], [24, 4], [28, 8], [32, 0x20001], [36, 44100]])
      format.writeUInt32LE(value, start + field);
    samples.fill(i + 80, offset, offset + 8);
  }
  const member = (name, offset, bytes) => {
    const nameBytes = (name.length + 4) & ~3;
    const row = Buffer.alloc(nameBytes + 12);
    row.write(name); row.writeUInt32LE(offset, nameBytes); row.writeUInt32LE(bytes, nameBytes + 4);
    return row;
  };
  const directory = Buffer.concat([member('thbgm.fmt', 16, format.length), member('th128_100a.ver', 16 + format.length, 1)]);
  const table = encrypt(literals(directory), 0x3e, 0x9b, 0x80);
  const header = Buffer.alloc(16);
  header.write('THA1'); header.writeUInt32LE(123456789 + directory.length, 4);
  header.writeUInt32LE(987654321 + table.length, 8); header.writeUInt32LE(135792468 + 2, 12);
  const inputs = [new File([encrypt(header, 0x1b, 0x37, 16), encrypt(format, 0x99, 0x7d, 0x80), new Uint8Array([0]), table], 'th128.dat'),
    new File([samples], 'thbgm.dat')];
  return {inputs, names, samples};
}

test('TH128 imports its original BGM as one lossless soundtrack', async () => {
  const {inputs, names, samples} = th128Pcm();
  const progress = [];
  const {descriptor, payloads} = await createRetailPackage({
    game: 'th128', inputs,
    encodeOgg: () => assert.fail('Original PCM must bypass the lossy encoder'),
    onPackage: async (value, {completed}) => {
      progress.push(completed);
      assert.equal(value.payloads.size, 11);
    },
  });
  assert.deepEqual(progress, [10]);
  assert.equal(descriptor.runtimeRequirement.retailPcm, 1);
  assert.deepEqual(descriptor.components.ogg.files.slice(0, 2), ['ogg:th128_07.ogg', 'ogg:th128_00.ogg']);
  for (const [i, name] of names.entries()) {
    const id = 'ogg:' + name, offset = 16 + i * 8;
    const wave = Buffer.from(await payloads.get(id).arrayBuffer());
    assert.equal(descriptor.files[id].target, '/music/' + name.replace(/\.ogg$/, '.wav'));
    assert.equal(wave.toString('ascii', 0, 4), 'RIFF');
    assert.equal(wave.readUInt32LE(24), 44100);
    assert.equal(wave.readUInt32LE(40), 8);
    assert.deepEqual(wave.subarray(44), samples.subarray(offset, offset + 8));
  }
});

for (const mode of ['commit', 'quota', 'concurrent']) test(`old IndexedDB DATA migration: ${mode}`, async () => {
  const previous = globalThis.indexedDB, previousRange = globalThis.IDBKeyRange;
  globalThis.indexedDB = new IDBFactory(); globalThis.IDBKeyRange = IDBKeyRange;
  try {
    const archive = th07(), original = new Uint8Array(await archive.arrayBuffer());
    const header = new DataView(original.buffer), table = header.getUint32(8, true), padding = 23829135 - original.length;
    header.setUint32(8, table + padding, true);
    const data = new Blob([original.subarray(0, table), new Uint8Array(padding), original.subarray(table)]);
    const hash = await sha256Hex(data), extras = {music: new Blob(['OggS old music']), language: new Blob(['language pack']), font: new Blob(['OTTO font'])};
    const descriptor = {schema:'eagler-touhou/package/1',game:'th07',revision:'old',
      runtimeRequirement:{protocol:'eagler-touhou/1',target:'th07',dataFile:'game-data',dataLayout:'sha256-4b437bfce0ee44c23ab95d7ede7a00cfefdf980df10a006c6e2ab9875c183433'},
      files:{'game-data':{source:'games/th07/th07.data',target:'/th07.data',bytes:data.size,sha256:hash,revision:hash.slice(0,16)},
        ...Object.fromEntries(await Promise.all(Object.entries(extras).map(async([id,blob])=>[id,{source:id,target:id==='music'?'/bgm-ogg/th07_01.ogg':id==='font'?'/unifont.otf':'/language.zip',bytes:blob.size,sha256:await sha256Hex(blob),revision:'old-'+id}])))},
      base:{files:['game-data','font']},components:{ogg:{type:'ogg',files:['music']},language:{type:'resource',files:['language']}}};
    const install = revision => installPackageFromAcquisition({descriptor:{...descriptor,revision},desiredFileIds:Object.keys(descriptor.files),source:'local',reuseCurrent:true,
      acquire:async id=>id==='game-data'?data:extras[id]});
    const old = (await install('old')).generation;
    let current = old;
    const acquisition = createPackageAcquisition({baseUrl:'https://offline.invalid/',translate:key=>key,
      metadata:{getSnapshot:()=>({siteManifest:null,releaseCatalog:null}),initialize:async()=>{}},
      fetchImpl:async()=>{throw Error('Migration must be offline');},
      ...(mode==='commit'?{}:{dependencies:{installAcquired:async()=>{
        if(mode==='concurrent') current=(await install('other-tab')).generation;
        throw new DOMException('Full or replaced','QuotaExceededError');
      }}})});
    const result = await acquisition.acquire({productId:'th07',music:'none',language:'ja'});
    assert.equal(result.kind,'managed');
    const stored = (await readCurrentPackageGeneration('th07')).generation;
    assert.equal(stored.id,result.generation.id);
    for(const id of Object.keys(extras)) assert.equal(stored.files[id].objectId,old.files[id].objectId);
    assert.equal(stored.files['game-data'].objectId,old.files['game-data'].objectId);
    if(mode==='commit') {
      assert.equal(isLegacyPreloadPackage(stored),false);
      assert.equal(stored.descriptor.files['game-data'].target,'/th07.dat');
      assert.equal(stored.descriptor.runtimeRequirement.dataLayout,PRODUCT_CONTENT.th07.dataLayout);
    } else {
      assert.equal(stored.id,current.id);
      assert.equal(isLegacyPreloadPackage(stored),true);
      const object = await readPackageObject(stored.files['game-data'].objectId);
      const decoded = await readPreloadOriginalFiles('th07',object.blob ?? new Blob([object.data]));
      assert.equal(await sha256Hex(decoded.get('/th07.dat')),hash);
    }
  } finally {
    if(previous===undefined) delete globalThis.indexedDB; else globalThis.indexedDB=previous;
    if(previousRange===undefined) delete globalThis.IDBKeyRange; else globalThis.IDBKeyRange=previousRange;
  }
});

test('original DAT and separate BGM installable payload preserves DATA and converts music', async () => {
  const game = 'th07';
  const expected = {layout: PRODUCT_CONTENT.th07.dataLayout};
  const pcm = Uint8Array.of(20, 30, 40, 50, 60, 70, 80, 90);
  const header = Uint8Array.of(90, 87, 65, 86, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0);
  const bgm = new File([header, pcm], 'thbgm.dat');
  const archive = th07();
  const font = new File(['OTTO test'], 'unifont.otf');
  const {descriptor, payloads} = await createRetailPackage({game, expected, inputs: [archive, bgm], fontTargets: ['/unifont.otf'],
    loadResource(target) {assert.equal(target, '/unifont.otf'); return font;},
    async encodeOgg(input, options) {
      assert.equal(options.pcm, true);
      assert.deepEqual(new Uint8Array(await input.arrayBuffer()), pcm);
      return new Blob(['OggS synthetic']);
    }});
  assert.equal(descriptor.files['game-data'].bytes, archive.size);
  assert.equal(descriptor.files['game-data'].target, '/th07.dat');
  assert.equal(Object.values(descriptor.files).some(file => file.target.endsWith('.data')), false);
  const replacement = Object.keys(descriptor.files).find(id => descriptor.files[id].target === '/th07.dat');
  assert.deepEqual(await payloads.get(replacement).arrayBuffer(), await archive.arrayBuffer());
  assert.equal(descriptor.files[descriptor.components.ogg.files[0]].target, '/bgm-ogg/th07_01.ogg');
  assert.equal(descriptor.components.language, undefined);
  assert.ok(descriptor.base.files.some(id => descriptor.files[id].target === '/unifont.otf'));
  await assert.rejects(createRetailPackage({game, expected, inputs: [archive, new File([header], 'thbgm.dat')]}), /Invalid thbgm\.fmt track/);
  await assert.rejects(createRetailPackage({game, expected, inputs: [archive, new File(['invalid'], 'thbgm.dat')]}), /Invalid thbgm\.dat header/);
});

test('three-digit retail version markers are valid for the selected game', async () => {
  const game = 'th07';
  assert.ok((await createRetailPackage({game, inputs: [th07('th07_100a.ver')]})).descriptor.files['game-data']);
  await assert.rejects(createRetailPackage({game, inputs: [th07('th19_100a.ver')]}), /game version marker does not match TH07/);
});

test('progressive original import publishes DATA at zero tracks then the startup pair with one descriptor', async () => {
  const header = Uint8Array.of(90, 87, 65, 86, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0);
  const bgm = new File([header, new Uint8Array(24)], 'thbgm.dat');
  let releaseThird, announceThird; const third = new Promise(resolve => {releaseThird = resolve;});
  const startedThird = new Promise(resolve => {announceThird = resolve;});
  const packages = []; let encoded = 0, completed = false;
  const conversion = createRetailPackage({game:'th07', inputs:[th07(undefined, 3), bgm],
    encodeOgg:async () => {if (++encoded === 3) {announceThird(); await third;} return new Blob(['OggS fixture']);},
    onPackage:async (value, progress) => {packages.push({value, progress});}}).then(value => {completed = true; return value;});
  await startedThird;
  assert.equal(completed, false);
  assert.equal(packages.length, 2);
  const zero = packages[0]; assert.equal(zero.progress.completed, 0); assert.equal(zero.progress.total, 3);
  assert.ok(zero.value.payloads.has('game-data'));
  assert.equal(zero.value.payloads.has('music-0'),false);
  assert.equal(zero.value.descriptor.components.ogg.files.length,3);
  const initial = packages[1]; assert.equal(initial.progress.completed, 2); assert.equal(initial.progress.total, 3);
  assert.deepEqual(initial.value.descriptor,zero.value.descriptor);
  assert.equal(initial.value.descriptor.components.ogg.files.length, 3);
  assert.ok(initial.value.payloads.has('music-0')); assert.ok(initial.value.payloads.has('music-1'));
  assert.equal(initial.value.payloads.has('music-2'), false);
  releaseThird(); const final = await conversion;
  assert.equal(packages.length, 3); assert.equal(packages[2].progress.completed, 3);
  assert.deepEqual(final.descriptor, initial.value.descriptor, 'running DATA and declared resource identities must stay pinned');
  assert.equal(await final.payloads.get('music-2').text(), 'OggS fixture');
});

test('original resource import takes fonts from the local archive without a font server', async () => {
  const archive = th07();
  const zip = new File([zipSync({
    'game/th07.dat': new Uint8Array(await archive.arrayBuffer()),
    'fonts/unifont.otf': new TextEncoder().encode('OTTO local font'),
  })], 'game.zip');
  const inputs = await expandRetailInputs([zip], retailArchiveLimits('th07'), '');
  const {descriptor, payloads} = await createRetailPackage({game: 'th07', inputs, fontTargets: ['/unifont.otf'],
    loadResource() {assert.fail('local font should take precedence');}});
  const font = descriptor.base.files.find(id => descriptor.files[id].target === '/unifont.otf');
  assert.equal(await payloads.get(font).text(), 'OTTO local font');
});

test('retail imports follow declared font requirements and keep legacy fallback fonts optional', async () => {
  assert.deepEqual(retailFontTargets('th14'), {fontTargets:['/msgothic.ttc','/unifont.otf'], optionalFontTargets:[]});
  assert.deepEqual(retailFontTargets('th19'), {fontTargets:['/msgothic.ttc'], optionalFontTargets:['/unifont.otf']});
  assert.deepEqual(retailFontTargets('th08').fontTargets, ['/msgothic.ttc','/unifont.otf']);
  const options = retailFontTargets('th07');
  assert.deepEqual(options.fontTargets, []);
  const value = await createRetailPackage({game:'th07',inputs:[th07()],...options,loadResource:async()=>null});
  assert.ok(value.descriptor.files['game-data']);
  assert.equal(Object.values(value.descriptor.files).some(file=>file.target.endsWith('.ttc')||file.target.endsWith('.otf')),false);
  await assert.rejects(createRetailPackage({game:'th07',inputs:[th07()],fontTargets:['/msgothic.ttc'],
    optionalFontTargets:['/unifont.otf'],loadResource:async()=>null}), /Missing shared font: msgothic.ttc/);
});

// Real acquisition/Store, independent tiny PBG3 archives and synthetic font
// headers. These cases check delivery and reuse, not native glyph rendering.
async function withFontAcquisition(run, resourceMode='external', testBuild=false) {
  const previous = {indexedDB:globalThis.indexedDB, IDBKeyRange:globalThis.IDBKeyRange};
  globalThis.indexedDB = new IDBFactory(); globalThis.IDBKeyRange = IDBKeyRange;
  const files = PRODUCT_CONTENT.th06.original.files.map(name => new File(['PBG3', new Uint8Array(12)], name));
  const calls = []; let fail = false;
  const responses=new Map(), metadataSnapshot={siteManifest:{shared:{resourceMode},games:{}},releaseCatalog:null};
  const acquisition = createPackageAcquisition({baseUrl:'https://launcher.invalid/',translate:key=>key,testBuild,
    metadata:{getSnapshot:()=>metadataSnapshot,initialize:async()=>{}},
    fetchImpl:async (url, init) => {
      calls.push({url:String(url), cache:init?.cache});
      if (responses.has(String(url))) return new Response(responses.get(String(url)));
      if(fail)return new Response('',{status:503});
      return new Response(String(url).endsWith('.ttc')?'ttcf fixture':'OTTO fixture');
    }});
  try {await run({acquisition,files,calls,responses,metadataSnapshot,failFetch:()=>{fail=true;}});}
  finally {acquisition.cancelOriginalImports(); Object.assign(globalThis,previous);}
}

test('TH128 reimport retains original PCM when the archive contains incomplete OGG music', async () => {
  await withFontAcquisition(async ({acquisition,metadataSnapshot}) => {
    metadataSnapshot.siteManifest.games.th128={th128LanguagePacks:{}};
    const {inputs,names}=th128Pcm();
    const original=await acquisition.importFiles('th128',inputs);
    await acquisition.getOriginalMusicTask('th128').done;
    const expected=original.descriptor.components.ogg.files;
    for (const selection of [[inputs[0]],[inputs[0], new File(['OggS alternate'],names[0])]]) {
      const installed=await acquisition.importFiles('th128',selection);
      await acquisition.getOriginalMusicTask('th128').done;
      assert.equal(installed.descriptor.runtimeRequirement.retailPcm,1);
      assert.deepEqual(installed.descriptor.components.ogg.files,expected);
      for (const id of expected) assert.equal(installed.files[id].objectId,original.files[id].objectId);
    }
  },'import',true);
});

test('TH128 imports loose soundtrack files in separate selections without dropping the DAT or the first track', async () => {
  await withFontAcquisition(async ({acquisition,calls})=>{
    const service=createGameInstallation({acquisition,baseUrl:'https://launcher.invalid/',translate:key=>key});
    const data=new Blob(['fixture DAT']), id='game-data', sha256=await sha256Hex(data);
    const descriptor={schema:'eagler-touhou/package/1',game:'th128',revision:'retail-test',
      runtimeRequirement:{protocol:'eagler-touhou/1',target:'th128',dataFile:id,dataLayout:PRODUCT_CONTENT.th128.dataLayout,retailVorbis:1},
      files:{[id]:{source:'games/th128/th128.dat',target:'/th128.dat',bytes:data.size,revision:sha256,sha256}},
      base:{files:[id]},components:{}};
    const base=await installPackageFromAcquisition({descriptor,desiredFileIds:[id],source:'local',acquire:async()=>data});
    const first=new File(['OggS first'],'th128_00.ogg'), second=new File(['OggS second'],'th128_01.ogg');
    const installed=await service.importFiles('th128','original',[first]);
    await assert.rejects(service.importFiles('th128','original',[new File(['invalid'],second.name)]));
    const next=await service.importFiles('th128','original',[second]);
    assert.equal(next.generation.files[id].objectId,base.generation.files[id].objectId);
    assert.equal(next.generation.files['ogg:'+first.name].objectId,installed.generation.files['ogg:'+first.name].objectId);
    assert.equal(next.generation.descriptor.files['ogg:'+second.name].source,'games/th128/music/ogg/'+second.name);
    assert.equal(calls.length,0);
  },'import',true);
});

test('original import obtains shared fonts when resource downloads are enabled', async () => {
  await withFontAcquisition(async ({acquisition,files,calls}) => {
    const generation = await acquisition.importFiles('th06',files); await acquisition.getOriginalMusicTask('th06').done;
    assert.ok(Object.values(generation.descriptor.files).some(file=>file.target==='/msgothic.ttc'));
    assert.deepEqual(calls.map(call=>call.url),['https://launcher.invalid/shared/msgothic.ttc','https://launcher.invalid/shared/unifont.otf']);
    assert.ok(calls.every(call=>call.cache==='reload'),'stale redirect responses must not win over the current Host');
  });
});

test('separate original selections preserve earlier tracks when generated file IDs collide',async()=>{
  await withFontAcquisition(async({acquisition})=>{
    const archive=th07(),first=new File(['OggS first'],'th07_01.ogg'),second=new File(['OggS second'],'th07_02.ogg');
    await acquisition.importFiles('th07',[archive,first]);await acquisition.getOriginalMusicTask('th07').done;
    const initial=(await acquisition.readCurrent('th07')).generation;
    const firstId=initial.descriptor.components.ogg.files[0];
    await acquisition.importFiles('th07',[archive,second]);await acquisition.getOriginalMusicTask('th07').done;
    const current=(await acquisition.readCurrent('th07')).generation,ids=current.descriptor.components.ogg.files;
    assert.deepEqual(ids.map(id=>current.descriptor.files[id].target).sort(),['/bgm-ogg/th07_01.ogg','/bgm-ogg/th07_02.ogg']);
    const retained=ids.find(id=>current.descriptor.files[id].target.endsWith('/th07_01.ogg'));
    const object=await readPackageObject(current.files[retained].objectId);
    assert.equal(await (object.blob??new Blob([object.data])).text(),'OggS first');
    assert.deepEqual(current.descriptor.files[retained],initial.descriptor.files[firstId]);
  });
});

test('TH06 can add WAV tracks to an installed base without reimporting the DAT files',async()=>{
  const encoder=vi.spyOn(await import('../app/services/retail-package.ts'),'encodeRetailWavs');
  encoder.mockImplementation(async files=>files.map(file=>new File(['OggS encoded'],file.name.toLowerCase().replace(/\.wav$/,'.ogg'))));
  try {
    await withFontAcquisition(async({acquisition,files})=>{
      const service=createGameInstallation({acquisition,baseUrl:'https://launcher.invalid/',translate:key=>key});
      const wav=new File(['test WAV input'],'TH06_02.WAV');
      await assert.rejects(service.importFiles('th06','original',[wav]),/installResources.dataFirst/);
      assert.equal(encoder.mock.calls.length,0);
      const original=await acquisition.importFiles('th06',files);
      await acquisition.getOriginalMusicTask('th06').done;
      const ogg=new File(['OggS title'],'th06_01.ogg');
      await service.importFiles('th06','original',[ogg]);
      await service.importFiles('th06','original',[wav]);
      const {generation}=await acquisition.readCurrent('th06');
      for (const id of original.descriptor.base.files) assert.deepEqual(generation.files[id],original.files[id]);
      const tracks=generation.descriptor.components.ogg.files;
      assert.deepEqual(tracks.map(id=>generation.descriptor.files[id].target),['/bgm/th06_01.ogg','/bgm/th06_02.ogg']);
      for (const id of tracks) assert.ok(generation.files[id].objectId);
      const plan=await service.plan('th06','original');
      assert.equal(plan.music.title,'installResources.musicTh06');
      assert.equal(plan.dataReady,true);
      assert.deepEqual(encoder.mock.calls[0][0],[wav]);
    });
  } finally {encoder.mockRestore();}
});

test('TH06 imports a soundtrack ZIP without touching the installed DAT or earlier tracks',async()=>{
  const encoder=vi.spyOn(await import('../app/services/retail-package.ts'),'encodeRetailWavs');
  const encode=async files=>files.map(file=>new File(['OggS encoded'],file.name.toLowerCase().replace(/\.wav$/,'.ogg')));
  encoder.mockImplementation(encode);
  try {
    await withFontAcquisition(async({acquisition,files})=>{
      const service=createGameInstallation({acquisition,baseUrl:'https://launcher.invalid/',translate:key=>key});
      const tracks={'game/bgm/TH06_02.WAV':new TextEncoder().encode('fixture WAV')};
      const soundtrack=new File([zipSync(tracks)],'bgm.zip');
      await assert.rejects(service.importFiles('th06','original',[soundtrack]),/installResources.dataFirst/);
      const originals=Object.fromEntries(await Promise.all(files.map(async file=>['game/'+file.name,new Uint8Array(await file.arrayBuffer())])));
      await service.importFiles('th06','original',[new File([zipSync(originals)],'th06.zip')]);
      await acquisition.getOriginalMusicTask('th06').done;
      const earlier=await service.importFiles('th06','original',[new File(['OggS earlier'],'th06_01.ogg')]);
      const firstDat='game/'+files[0].name;
      const incomplete=new File([zipSync({[firstDat]:originals[firstDat],...tracks})],'incomplete.zip');
      await assert.rejects(service.importFiles('th06','original',[incomplete]),/Missing game files/);
      const controller=new AbortController();
      encoder.mockImplementationOnce(async (_files,signal)=>{controller.abort();signal.throwIfAborted();});
      await assert.rejects(service.importFiles('th06','original',[soundtrack],controller.signal),{name:'AbortError'});
      assert.equal((await acquisition.readCurrent('th06')).generation.id,earlier.generation.id);
      const {generation}=await service.importFiles('th06','original',[soundtrack]);
      for (const id of [...earlier.generation.descriptor.base.files,...earlier.generation.descriptor.components.ogg.files]) {
        assert.deepEqual(generation.files[id],earlier.generation.files[id]);
      }
      assert.ok(generation.files['ogg:th06_02.ogg'].objectId);
      assert.equal(generation.descriptor.files['ogg:th06_02.ogg'].target,'/bgm/th06_02.ogg');
    });
  } finally {encoder.mockRestore();}
});

test('resource removal keeps DATA until explicit uninstall and permits reimport',async()=>{
  await withFontAcquisition(async({acquisition,files})=>{
    const original=await acquisition.importFiles('th06',files);await acquisition.getOriginalMusicTask('th06').done;
    const service=createGameInstallation({acquisition,baseUrl:'https://launcher.invalid/',translate:key=>key});
    await service.remove('th06','original','/msgothic.ttc');
    const remaining=(await acquisition.readCurrent('th06')).generation;
    assert.equal(remaining.files['game-data'].objectId,original.files['game-data'].objectId);
    assert.equal((await service.plan('th06','original')).required.find(item=>item.id==='/msgothic.ttc').ready,false);
    await service.remove('th06','original');
    assert.equal((await acquisition.readCurrent('th06')).generation,null);
    await acquisition.importFiles('th06',files);await acquisition.getOriginalMusicTask('th06').done;
    assert.ok((await acquisition.readCurrent('th06')).generation);
  });
});

test('shared font readiness and installation reuse another game without network or DATA replacement',async()=>{
  await withFontAcquisition(async({acquisition,files,calls})=>{
    const source=await acquisition.importFiles('th06',files);await acquisition.getOriginalMusicTask('th06').done;
    const service=createGameInstallation({acquisition,baseUrl:'https://launcher.invalid/',translate:key=>key});
    calls.length=0;
    const plan=await service.plan('th07','original');
    const font=plan.required.find(item=>item.id==='/unifont.otf');
    assert.equal(font.ready,true);assert.equal(font.shared,true);assert.equal(font.removable,false);assert.deepEqual(calls,[]);
    const offline=createGameInstallation({acquisition:{...acquisition,getPublication:async()=>{throw Error('offline');}},baseUrl:'https://launcher.invalid/',translate:key=>key});
    assert.equal((await offline.plan('th07','original')).required.find(item=>item.id==='/unifont.otf').shared,true);
    await acquisition.importFiles('th07',[th07()]);await acquisition.getOriginalMusicTask('th07').done;
    const imported=(await acquisition.readCurrent('th07')).generation;
    await service.remove('th07','original','/unifont.otf');
    assert.equal((await service.plan('th07','original')).required.find(item=>item.id==='/unifont.otf').shared,true);
    await service.download({game:'th07',version:'original',music:false},{signal:new AbortController().signal,onTotals(){},onNetwork(){}},acquisition.fetchImpl);
    const installed=(await acquisition.readCurrent('th07')).generation;
    const id=installed.descriptor.base.files.find(id=>installed.descriptor.files[id].target==='/unifont.otf');
    const sourceId=source.descriptor.base.files.find(id=>source.descriptor.files[id].target==='/unifont.otf');
    assert.equal(installed.files[id].objectId,source.files[sourceId].objectId);
    assert.equal(installed.files['game-data'].objectId,imported.files['game-data'].objectId);
    assert.deepEqual(calls,[]);
  });
});

test('fully import-only sites never fetch fonts implicitly', async () => {
  await withFontAcquisition(async ({acquisition,files,calls,metadataSnapshot,responses})=>{
    const generation=await acquisition.importFiles('th06',files);
    await acquisition.getOriginalMusicTask('th06').done;
    assert.ok(generation.files['game-data']);assert.deepEqual(calls,[]);
    metadataSnapshot.releaseCatalog={schema:'eagler-touhou/release-catalog/1',games:{th06:{revision:generation.descriptor.revision,descriptor:'th06.package.json'}}};
    responses.set('https://launcher.invalid/th06.package.json',JSON.stringify(generation.descriptor));
    const plan=await createGameInstallation({acquisition,baseUrl:'https://launcher.invalid/',translate:key=>key}).plan('th06','original');
    assert.ok(plan.required.every(resource=>resource.downloadable===false));
    assert.equal(plan.required[0].bytes,generation.descriptor.runtimeRequirement.dataFiles.reduce((sum,id)=>sum+generation.descriptor.files[id].bytes,0));
  },'import');
});

test('reimport uses verified stored fonts while the font server is unavailable', async () => {
  await withFontAcquisition(async ({acquisition,files,calls,failFetch}) => {
    await acquisition.importFiles('th06',files); await acquisition.getOriginalMusicTask('th06').done;
    calls.length=0; failFetch();
    const generation = await acquisition.importFiles('th06',files); await acquisition.getOriginalMusicTask('th06').done;
    assert.ok(generation.files['game-data']); assert.deepEqual(calls,[]);
  });
});

test('original-resource import sites download fonts but never game data or music',async()=>{
  await withFontAcquisition(async({acquisition,files,calls,responses,metadataSnapshot})=>{
    const original=await acquisition.importFiles('th06',files);await acquisition.getOriginalMusicTask('th06').done;
    const published=structuredClone(original.descriptor), music=new Blob(['OggS fixture music']);
    published.revision='remote-a';published.files['game-data']={...published.files['game-data'],source:'forbidden.dat',sha256:'0'.repeat(64)};
    published.files.music={source:'music/a.ogg',target:'/bgm-ogg/a.ogg',bytes:music.size,sha256:await sha256Hex(music),revision:'a'};
    published.components.ogg={type:'ogg',files:['music']};
    metadataSnapshot.siteManifest.shared.gameDataImportOnly=true;
    metadataSnapshot.releaseCatalog={schema:'eagler-touhou/release-catalog/1',games:{th06:{revision:'remote-a',descriptor:'th06.package.json'}}};
    responses.set('https://launcher.invalid/th06.package.json',JSON.stringify(published));
    responses.set('https://launcher.invalid/music/a.ogg',music);
    assert.equal(requiresLocalGameData(metadataSnapshot,'th06'),true);
    assert.equal(canInstallGameData(metadataSnapshot,'th06'),false);
    const service=createGameInstallation({acquisition,baseUrl:'https://launcher.invalid/',translate:key=>key});
    const plan=await service.plan('th06','original');assert.equal(plan.music.downloadable,false);
    assert.ok(plan.required.filter(resource=>resource.id!=='data').every(resource=>resource.downloadable));
    calls.length=0;
    assert.equal(await declareHostedOgg(original,acquisition,key=>key),original);
    assert.deepEqual(remoteMusicResources('th06','ogg-stream',metadataSnapshot.siteManifest,'https://launcher.invalid/',key=>key,'th06'),[]);
    await assert.rejects(installHostedOgg(original,['music'],acquisition,key=>key),/music.initialOggIncomplete/);
    await assert.rejects(service.download({game:'th06',version:'original',music:true},{signal:new AbortController().signal,onTotals(){},onNetwork(){}},acquisition.fetchImpl),/installResources.musicMissing/);
    const updated=(await acquisition.readCurrent('th06')).generation;
    assert.equal(updated.files['game-data'].objectId,original.files['game-data'].objectId);
    assert.equal(updated.descriptor.revision,original.descriptor.revision);
    assert.equal(updated.files['optional-ogg-0'],undefined);
    assert.ok(calls.every(call=>!call.url.endsWith('.dat')&&!call.url.endsWith('.ogg')));
    assert.equal((await service.plan('th06','original')).music.ready,false);
  });
});

test('a release catalog cannot advertise downloads before the site policy is known',async()=>{
  const metadata={siteManifest:null,releaseCatalog:{schema:'eagler-touhou/release-catalog/1',games:{th06:{revision:'published',descriptor:'th06.package.json'}}}};
  assert.equal(canInstallGameData(metadata,'th06'),false);
  let publications=0;
  const service=createGameInstallation({acquisition:{readCurrent:async()=>({generation:null}),getMetadata:()=>metadata,
    getPublication:async()=>{publications++;throw Error('policy must be loaded first');}},baseUrl:'https://launcher.invalid/',translate:key=>key});
  await assert.rejects(service.plan('th06','original'),/installResources.availabilityUnknown/);
  assert.equal(publications,0);
  const acquisition=createPackageAcquisition({baseUrl:'https://launcher.invalid/',translate:key=>key,
    metadata:{getSnapshot:()=>metadata,initialize:async()=>{}},
    dependencies:{readCurrent:async()=>({generation:null}),installPublished:async()=>{publications++;throw Error('unknown site policy');}}});
  await assert.rejects(acquisition.acquire({productId:'th06',gameVersion:'original',music:'none',language:'ja'}),/package.releaseNotReadyNoLocal/);
  assert.equal(publications,0);
});

test('per-game original downloads override the shared policy while full import mode stays authoritative',()=>{
  const host={shared:{resourceMode:'hosted',gameDataImportOnly:true},games:{}};
  const catalog={schema:'eagler-touhou/release-catalog/1',games:{}};
  for(const game of ['th01','th02','th03','th04','th05','th06']){
    host.games[game]={gameDataImportOnly:game==='th06'};
    catalog.games[game]={revision:'test',descriptor:game+'.package.json'};
    assert.equal(originalResourcesRequireImport(host,game),game==='th06');
    assert.equal(canInstallGameData({siteManifest:host,releaseCatalog:catalog},game),game!=='th06');
    assert.equal(requiresLocalGameData({siteManifest:host,releaseCatalog:catalog},game),game==='th06');
  }
  assert.equal(originalResourcesRequireImport(host,'th17'),true,'absent overrides inherit the shared restriction');
  host.shared.resourceMode='import';
  assert.equal(originalResourcesRequireImport(host,'th03'),true,'a per-game override cannot enable a fully offline import site');
});

test('an allowed th03 downloads through acquisition under a shared import-only default',async()=>{
  await withFontAcquisition(async({acquisition,responses,metadataSnapshot,calls})=>{
    const data=new Uint8Array([1,3,3,7]),digest=await sha256Hex(data);
    const descriptor={schema:'eagler-touhou/package/1',game:'th03',revision:'allowed',
      runtimeRequirement:{protocol:'eagler-touhou/1',target:'th03',dataFile:'original',dataLayout:PRODUCT_CONTENT.th03.dataLayout},
      files:{original:{source:'games/th03/test.data',target:'/th03.data',bytes:data.length,sha256:digest,revision:'allowed'}},
      base:{files:['original']},components:{}};
    metadataSnapshot.siteManifest.shared.gameDataImportOnly=true;
    metadataSnapshot.siteManifest.games.th03={gameDataImportOnly:false,
      gameData:{path:'th03.data',bytes:data.length,sha256:digest,layout:PRODUCT_CONTENT.th03.dataLayout},music:{}};
    metadataSnapshot.releaseCatalog={schema:'eagler-touhou/release-catalog/1',games:{th03:{revision:'allowed',descriptor:'th03.package.json'}}};
    responses.set('https://launcher.invalid/th03.package.json',JSON.stringify(descriptor));
    responses.set('https://launcher.invalid/games/th03/test.data',data);
    const installation=createGameInstallation({acquisition,baseUrl:'https://launcher.invalid/',translate:key=>key});
    assert.equal((await installation.plan('th03','original')).required[0].downloadable,true);
    const result=await acquisition.acquire({productId:'th03',gameVersion:'original',music:'none',language:'ja'});
    assert.equal(result.kind,'managed');assert.ok(result.generation.files.original.objectId);
    assert.ok(calls.some(call=>call.url==='https://launcher.invalid/games/th03/test.data'));
  },'hosted',true);
});

test('two downloaded songs survive launch handoff while the third download is blocked',async()=>{
  await withFontAcquisition(async({acquisition,files,responses,metadataSnapshot})=>{
    const original=await acquisition.importFiles('th06',files);await acquisition.getOriginalMusicTask('th06').done;
    const published=structuredClone(original.descriptor);published.revision='remote-stream';const payloads=[0,1,2].map(i=>new Blob([`OggS track ${i}`]));
    published.components.ogg={type:'ogg',files:['song0','song1','song2']};
    for(const [i,payload]of payloads.entries()){published.files[`song${i}`]={source:`music/${i}.ogg`,target:`/bgm-ogg/${i}.ogg`,bytes:payload.size,sha256:await sha256Hex(payload),revision:`song-${i}`};responses.set(`https://launcher.invalid/music/${i}.ogg`,payload);}
    metadataSnapshot.releaseCatalog={schema:'eagler-touhou/release-catalog/1',games:{th06:{revision:'remote-stream',descriptor:'stream.package.json'}}};responses.set('https://launcher.invalid/stream.package.json',JSON.stringify(published));
    const stopped = new Error('stop before native loading');
    metadataSnapshot.siteManifest.games.th06={runtime:'runtime/th06/th06.html',gameData:{},music:{midi:{files:[]}}};
    await assert.rejects(prepareGame({productId:'th06',acquisition,translate:key=>key,
      settings:{gameId:'th06',gameVersion:'original',music:'ogg-stream',musicPreference:'ogg-stream',musicPreferenceExplicit:true,language:'ja',
        context:{productId:'th06',musicAvailability:{audio:true}}},
      runtime:{prepareWithReady:async plan=>{
        assert.equal(plan.generation.descriptor.components.ogg.files.length,3);
        assert.equal(plan.generation.files['optional-ogg-0'],undefined);
        assert.equal(plan.generation.files['game-data'].objectId,original.files['game-data'].objectId);
        throw stopped;
      }}}),error=>error===stopped);
    let third;const started=new Promise(resolve=>{third=resolve;});
    const service=createGameInstallation({acquisition,baseUrl:'https://launcher.invalid/',translate:key=>key});
    const fetchImpl=async(url,options)=>{if(String(url).endsWith('/2.ogg')){third();return new Promise((_,reject)=>options.signal.addEventListener('abort',()=>reject(options.signal.reason),{once:true}));}return acquisition.fetchImpl(url,options);};
    const queue=createGameDownloads({download:(job,options)=>service.download(job,options,fetchImpl),onFailure:(_job,error)=>assert.fail(String(error))});
    queue.enqueue({game:'th06',version:'original',music:true});await started;
    let partial=(await acquisition.readCurrent('th06')).generation;
    assert.ok(partial.files['optional-ogg-0']);assert.ok(partial.files['optional-ogg-1']);assert.equal(partial.files['optional-ogg-2'],undefined);
    await queue.releaseForLaunch('th06');partial=(await acquisition.readCurrent('th06')).generation;
    const prepared=await ensureOggStartup({generation:partial,productId:'th06',music:'ogg-stream',acquisition,translate:key=>key});
    assert.equal(prepared.music,'ogg-stream');assert.equal(prepared.generation.files['game-data'].objectId,original.files['game-data'].objectId);
    assert.equal(prepared.generation.files['optional-ogg-2'],undefined);
    let finishThird,announce;const gate=new Promise(resolve=>{finishThird=resolve;}),requested=new Promise(resolve=>{announce=resolve;});const attached=[];
    const backgroundFetch=async(url,options)=>{if(String(url).endsWith('/2.ogg')){announce();await gate;}return acquisition.fetchImpl(url,options);};
    const background=startPreparedGameBackground({epoch:1,deferredUpdate:null,prepared:{music:'ogg-stream',plan:{game:'th06',generation:prepared.generation,localOgg:{fileIds:['optional-ogg-0','optional-ogg-1']}}},
      input:{productId:'th06',settings:{gameVersion:'original'},acquisition:{...acquisition,getPackageFetch:()=>backgroundFetch},translate:key=>key,
        runtime:{getSnapshot:()=>({epoch:1,game:'th06',launched:true,music:'ogg'}),extendOggResources:async(_epoch,_generation,ids)=>attached.push(...ids)}}});
    await requested;assert.deepEqual(attached,[]);finishThird();await background;
    assert.deepEqual(attached,['optional-ogg-2']);assert.ok((await acquisition.readCurrent('th06')).generation.files['optional-ogg-2']);
  });
});

test('a standard local language pack is attached without replacing imported DATA',async()=>{
  await withFontAcquisition(async({acquisition,files,calls})=>{
    const original=await acquisition.importFiles('th06',files);await acquisition.getOriginalMusicTask('th06').done;
    const manifest={schema:'eagler-touhou/thcrap-static-pack/1',game:'th06',language:'en',runtimeVersion:'test',files:[{path:'/thcrap/th06/title.txt',bytes:2}]};
    const zip=new File([zipSync({'manifest.json':new TextEncoder().encode(JSON.stringify(manifest)),'thcrap/th06/title.txt':new TextEncoder().encode('OK')})],'en.zip');
    const service=createGameInstallation({acquisition,baseUrl:'https://launcher.invalid/',translate:key=>key});
    calls.length=0;await service.importFiles('th06','original',[zip]);
    const updated=(await acquisition.readCurrent('th06')).generation;
    assert.equal(updated.files['game-data'].objectId,original.files['game-data'].objectId);
    const plan=await service.plan('th06','original');assert.equal(plan.languages.find(entry=>entry.id==='en').ready,true);
    assert.deepEqual(calls,[]);
  });
});

test('optional font fetch failure does not block legacy imports', async () => {
  await withFontAcquisition(async ({acquisition,files,failFetch}) => {
    failFetch(); const generation = await acquisition.importFiles('th06',files);
    await acquisition.getOriginalMusicTask('th06').done;
    assert.ok(generation.files['game-data']);
    assert.equal(Object.values(generation.descriptor.files).some(file=>file.target.endsWith('.ttc')||file.target.endsWith('.otf')),false);
  });
});

test('installed readiness remains available when the publication server fails',async()=>{
  await withFontAcquisition(async({acquisition,files,metadataSnapshot,failFetch})=>{
    await acquisition.importFiles('th06',files);await acquisition.getOriginalMusicTask('th06').done;
    metadataSnapshot.releaseCatalog={schema:'eagler-touhou/release-catalog/1',games:{th06:{revision:'remote-a',descriptor:'th06.package.json'}}};
    failFetch();
    const service=createGameInstallation({acquisition,baseUrl:'https://launcher.invalid/',translate:key=>key});
    const plan=await service.plan('th06','original');
    assert.ok(plan.required.every(resource=>resource.ready));
  });
});

test('the install list recognizes language archives in the existing browser cache',async()=>{
  await withFontAcquisition(async({acquisition,metadataSnapshot})=>{
    const saved=globalThis.caches,hash='a'.repeat(64),requests=[];
    const pack={url:'en.zip',sha256:hash,bytes:10,runtimeVersion:'test'};
    metadataSnapshot.siteManifest.games.th06={gameData:{bytes:1},music:{midi:{files:[]}},
      languageOptions:[{id:'ja',pack:null},{id:'en',pack}],languages:[{id:'en',pack}]};
    globalThis.caches={open:async()=>({match:async request=>{requests.push(request.url);return new Response('cached archive');}})};
    try {
      const service=createGameInstallation({acquisition,baseUrl:'https://launcher.invalid/',translate:key=>key});
      const plan=await service.plan('th06','original');
      assert.equal(plan.languages.find(entry=>entry.id==='en').ready,true);
      assert.deepEqual(requests,[`https://launcher.invalid/__eagler-language/th06/en/${hash}`]);
    } finally {if(saved===undefined)delete globalThis.caches;else globalThis.caches=saved;}
  });
});

test('a Deflate ZIP is detected by its header and extracts only selected game resources', async () => {
  const archive = th07();
  const data = new Uint8Array(await archive.arrayBuffer());
  const bgm = new Uint8Array(256).fill(4);
  const zip = new File([zipSync({
    '東方妖々夢/': new Uint8Array(),
    '東方妖々夢/th07.dat': data,
    '東方妖々夢/thbgm.dat': bgm,
    '東方妖々夢/ignored.exe': Uint8Array.of(5),
    'other/th08.dat': Uint8Array.of(6),
  }, {level: 6})], 'misnamed.dat');
  const files = await expandRetailInputs([zip], retailArchiveLimits('th07'), '');
  assert.deepEqual(files.map(file => file.archivePath), ['東方妖々夢/th07.dat', '東方妖々夢/thbgm.dat']);
  assert.deepEqual(new Uint8Array(await files[0].arrayBuffer()), data);
  assert.deepEqual(new Uint8Array(await files[1].arrayBuffer()), bgm);
});

test('a separate BGM DAT uses the original resource import path instead of the ZIP parser', async () => {
  assert.equal(await isOriginalGameSelection([new File(['ZWAV'], 'thbgm.dat')]), true);
  await assert.rejects(createRetailPackage({game:'th08', inputs:[new File(['ZWAV'], 'thbgm.dat')]}), /th08\.dat/);
});

test('music readiness uses one barrier for progressive imports and complete runtime scenes', async () => {
  function generation(game, count, installed) {
    const ids=Array.from({length:count},(_,i)=>'track-'+i);
    return {game, descriptor:{schema:'eagler-touhou/package/1',game,revision:'test',runtimeRequirement:{protocol:'eagler-touhou/1',target:game,dataFile:'data',dataLayout:PRODUCT_CONTENT[game].dataLayout},base:{files:['data']},files:{data:{source:'data.bin',target:'/data.bin',revision:'test'},...Object.fromEntries(ids.map((id,i)=>[id,{source:'music/'+i+'.ogg',target:'/music/'+i+'.ogg',revision:'test'}]))},
      components:{ogg:{type:'music',files:ids}}}, files:Object.fromEntries(ids.slice(0,installed).map(id=>[id,{objectId:id}]))};
  }
  assert.equal(oggStartup(generation('th06',0,0)).ready,false);
  assert.equal(oggStartup(generation('th06',1,1)).ready,true);
  const progressive=generation('th06',3,2);
  assert.equal(oggStartup(progressive).ready,true);
  assert.equal(oggStartup(progressive,{productId:'th06mp'}).ready,true);
  assert.equal(oggStartup(generation('th075',3,2)).ready,false);
  assert.equal(oggStartup(generation('th075',3,3)).ready,true);
  assert.equal(oggStartup(generation('th075',3,2),{productId:'th075mp'}).ready,true);
  for(const options of [{room:true},{replay:true}])
    assert.equal(requiresCompleteOgg('th09',options),true);
  assert.equal(requiresCompleteOgg('th14',{room:true,spectator:true}),true);
  assert.equal(requiresCompleteOgg('th02',{music:'ogg-akyu'}),true);
  assert.equal(requiresCompleteOgg('th14',{room:true}),false);
  const full=generation('th06',3,2);
  const installed=[];
  const result=await ensureOggStartup({generation:full,completeSet:true,music:'ogg-stream',translate:(key,p)=>p?.reason??key,onWarning:message=>{throw Error(message);},
    acquisition:{getPackageFetch:()=>fetch,refreshInstalled:async()=>{},getMetadata:()=>({siteManifest:{shared:{},games:{th06:{gameDataImportOnly:false}}}}),getPublication:async()=>({catalog:{games:{th06:{revision:'test'}}}}),
      installPublished:async(_game,options)=>{installed.push(...options.addFileIds);return {generation:{...full,files:{...full.files,'track-2':{objectId:'track-2'}}}};}}});
  assert.equal(result.music,'ogg-stream');
  assert.deepEqual(installed,['track-0','track-1','track-2']);
});
