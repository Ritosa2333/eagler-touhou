import assert from 'node:assert/strict';
import {mkdtemp, mkdir, writeFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {zipSync, strToU8} from 'fflate';
import test from 'node:test';
import {assertTh075ResourceParameters, assertTh075RequiredFonts, assertTh075ResourceUpdate} from '../lib/th075-resource-parameters.mjs';
import {canonicalPackagePayload} from '../package/package-descriptor.mjs';
import {th075ResourcePackage} from '../package/th075-resources.mjs';
import {RESOURCE_SCHEMA,RESOURCE_LAYOUT} from '../lib/contracts/th075-content.mjs';

test('the actual th075 font requirements reject a package containing only Unifont', () => {
  const descriptor = {base: {files: ['unicode']}, files: {unicode: {target: '/unifont.otf'}, japanese: {target: '/msgothic.ttc'}}};
  assert.throws(() => assertTh075RequiredFonts(descriptor), /both required shared fonts/);
  descriptor.base.files.push('japanese');
  assertTh075RequiredFonts(descriptor);
});

test('the deployment resource migration preserves original bytes and supports subsequent small releases', async () => {
  const root=await mkdtemp(resolve(tmpdir(),'th075-resource-update-')),site=resolve(root,'site'),resources=resolve(root,'resources');
  const hash=b=>createHash('sha256').update(b).digest('hex');
  const save=async(root,name,value)=>{await mkdir(resolve(root,name,'..'),{recursive:true});await writeFile(resolve(root,name),JSON.stringify(value));};
  try {
    const files=[{path:'/music/catalog.bin',bytes:1,sha256:hash('x')},
      {path:'/resources/base/data/character/sakuya/stage1.dat.z',bytes:5,sha256:hash('z'),rawBytes:1,rawSha256:hash('x')}];
    const index={schema:RESOURCE_SCHEMA,gameplayIdentity:'eagler-touhou/th075-netplay/1:'+hash('fixture'),files};
    const prepared=await th075ResourcePackage(index),descriptor=prepared.descriptor;
    for(const file of Object.values(descriptor.files))assert.equal(file.revision,file.sha256.slice(0,16),'published file revisions use the shared 16-digit format');
    for(const [id,target] of [['japanese','/msgothic.ttc'],['unicode','/unifont.otf']]) {
      descriptor.files[id]={source:'shared/'+id+'.otf',target,bytes:1,sha256:hash(id),revision:hash(id).slice(0,16)};
      descriptor.base.files.push(id);
    }
    const primary=descriptor.files['game-data'];primary.source=`games/th075/resources/${primary.sha256}.json`;
    descriptor.revision=hash(canonicalPackagePayload(descriptor)).slice(0,16);
    const name=`th075-${descriptor.revision}.package.json`;
    await save(resources,name,descriptor);
    await mkdir(resolve(resources,primary.source,'..'),{recursive:true});
    await writeFile(resolve(resources,primary.source),new Uint8Array(await prepared.payloads.get('game-data').arrayBuffer()));
    const before=structuredClone(descriptor);before.revision='old';
    for(const id of before.components.resources.files)delete before.files[id];
    delete before.components.resources;
    before.files['game-data']={source:'games/th075/old.data',target:'/th075.data',bytes:100,sha256:hash('old-data'),revision:'old'};
    before.runtimeRequirement={...before.runtimeRequirement,th075Resources:undefined};
    await save(site,'old.package.json',before);await save(site,'old-index.json',index);
    const previous={package:{descriptor:'old.package.json',revision:'old'},th075MultiplayerAssets:{path:'old-index.json',sha256:hash(JSON.stringify(index))},languages:[],languageOptions:[]};
    const entry={package:{descriptor:name,revision:descriptor.revision},gameData:{path:'th075.resources.json',layout:RESOURCE_LAYOUT,bytes:primary.bytes,sha256:primary.sha256},languages:[],languageOptions:[]};
    const inventory=Object.fromEntries(Object.values(descriptor.files).map(f=>['/'+f.source,{bytes:f.bytes,sha256:f.sha256}]));
    const proof={data:{bytes:100,sha256:hash('old-data')},resources:Object.fromEntries(files.map(f=>[f.path,{bytes:f.rawBytes??f.bytes,sha256:f.rawSha256??f.sha256}]))};
    await save(resources,'resource-inventory.json',inventory);await save(resources,'previous-resources.json',proof);
    const context={site,resources,previous,entry,runtime:{dataLayout:RESOURCE_LAYOUT}};
    assert.equal(JSON.parse(await assertTh075ResourceUpdate(context)).revision,descriptor.revision);
    await save(resources,'resource-inventory.json',{});
    await assert.rejects(assertTh075ResourceUpdate(context),/verified external inventory/);
    await save(resources,'resource-inventory.json',inventory);
    proof.resources[files[1].path].sha256=hash('changed');await save(resources,'previous-resources.json',proof);
    await assert.rejects(assertTh075ResourceUpdate(context),/changed original content/);
    proof.resources[files[1].path].sha256=hash('x');proof.data.sha256=hash('another baseline');await save(resources,'previous-resources.json',proof);
    await assert.rejects(assertTh075ResourceUpdate(context),/different baseline/);
    proof.data={bytes:primary.bytes,sha256:primary.sha256};await save(resources,'previous-resources.json',proof);
    await save(site,'old.package.json',descriptor);
    await writeFile(resolve(resources,'previous-resource-index.json'),new Uint8Array(await prepared.payloads.get('game-data').arrayBuffer()));
    delete previous.th075MultiplayerAssets;
    await assertTh075ResourceUpdate(context);
  } finally {await rm(root,{recursive:true,force:true});}
});

test('independent-resource Runtime publication requires matching full data and permits import-only upgrades',async()=>{
  const root=await mkdtemp(resolve(tmpdir(),'th075-index-publication-')),site=resolve(root,'site'),runtime=resolve(root,'runtime'),resources=resolve(root,'resources');
  const previous={runtime:'runtime/normal/old/th075.html',multiplayerRuntime:'runtime/mp/old/th075.html'},next={runtime:{root:'normal'},multiplayerRuntime:{root:'mp'}};
  const context={site,runtime,previous,next};
  try{
    for(const key of Object.keys(next)){
      await mkdir(resolve(site,previous[key],'..'),{recursive:true});await mkdir(resolve(runtime,next[key].root),{recursive:true});
      await writeFile(resolve(site,previous[key],'../shell.mjs'),'legacy');await writeFile(resolve(runtime,next[key].root,'shell.mjs'),'const options={th075Resources:1}');
    }
    await assert.rejects(assertTh075ResourceParameters(context),/complete --game-resources/);
    await writeFile(resolve(site,'site-manifest.json'),JSON.stringify({shared:{resourceMode:'import'}}));
    await assertTh075ResourceParameters(context);
    await writeFile(resolve(site,'site-manifest.json'),JSON.stringify({shared:{resourceMode:'hosted'}}));
    await mkdir(resources,{recursive:true});
    await writeFile(resolve(resources,'site-manifest.json'),JSON.stringify({shared:{resourceMode:'hosted'},games:{th075:{gameData:{path:'th075.data'}}}}));
    await assert.rejects(assertTh075ResourceParameters({...context,resources}),/legacy DATA/);
    const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
    const prepared=await th075ResourcePackage({schema:RESOURCE_SCHEMA,gameplayIdentity:'eagler-touhou/th075-netplay/1:'+digest('fixture'),files:[
      {path:'/music/catalog.bin',bytes:1,sha256:digest('x')},
      {path:'/resources/base/data/character/sakuya/stage1.dat.z',bytes:5,sha256:digest('z'),rawBytes:1,rawSha256:digest('x')},
    ]});
    const descriptor=prepared.descriptor;
    for(const [id,target]of [['font','/msgothic.ttc'],['unicode','/unifont.otf']]){descriptor.files[id]={source:id,target,revision:'fixture'};descriptor.base.files.push(id);}
    await mkdir(resolve(resources,'games/th075/resources'),{recursive:true});
    await writeFile(resolve(resources,descriptor.files['game-data'].source),new Uint8Array(await prepared.payloads.get('game-data').arrayBuffer()));
    await writeFile(resolve(resources,'th075.package.json'),JSON.stringify(descriptor));
    await writeFile(resolve(resources,'site-manifest.json'),JSON.stringify({shared:{resourceMode:'hosted'},games:{th075:{gameData:{path:'th075.resources.json',layout:RESOURCE_LAYOUT,bytes:descriptor.files['game-data'].bytes,sha256:descriptor.files['game-data'].sha256},package:{descriptor:'th075.package.json'}}}}));
    await assertTh075ResourceParameters({...context,resources});
    await writeFile(resolve(runtime,next.multiplayerRuntime.root,'shell.mjs'),'legacy');
    await assert.rejects(assertTh075ResourceParameters({...context,resources}),/both Runtime variants/);
  }finally{await rm(root,{recursive:true,force:true});}
});

test('font Runtime transition rejects missing resources before the private publisher can pair old packages', async () => {
  const root = await mkdtemp(resolve(tmpdir(), 'th075-resources-'));
  const context = {site: resolve(root, 'site'), runtime: resolve(root, 'runtime'), previous: {}, next: {}};
  try {
    for (const name of ['runtime', 'multiplayerRuntime']) {
      const path = name === 'runtime' ? 'runtime/th075/old' : 'runtime/th075/multiplayer/old';
      context.previous[name] = path + '/th075.html';
      context.next[name] = {root: path.replace('/old', '/new')};
      await mkdir(resolve(context.site, path), {recursive: true});
      await mkdir(resolve(context.runtime, context.next[name].root), {recursive: true});
      await writeFile(resolve(context.site, path, 'shell.mjs'), 'old language implementation');
      await writeFile(resolve(context.runtime, context.next[name].root, 'shell.mjs'), 'th075-localization/2');
    }
    await assert.rejects(assertTh075ResourceParameters(context), /requires a complete --game-resources/);
    const resources = resolve(root, 'resources');
    await mkdir(resolve(resources, 'language-verification'), {recursive: true});
    await assert.rejects(assertTh075ResourceParameters({...context, resources}), /valid Site Manifest/);
    await writeFile(resolve(resources, 'site-manifest.json'), JSON.stringify({games: {th06: {}}}));
    await assert.rejects(assertTh075ResourceParameters({...context, resources}), /both complete th075 languages/);
    for (const pointer of Object.values(context.previous)) {
      await writeFile(resolve(context.site, pointer, '../shell.mjs'), 'th075-localization/2');
    }
    await assertTh075ResourceParameters({...context, resources});
    await writeFile(resolve(resources, 'site-manifest.json'), JSON.stringify({games: {th075: {}}}));
    await assert.rejects(assertTh075ResourceParameters({...context, resources}), /both complete th075 languages/);
    for (const pointer of Object.values(context.previous)) {
      await writeFile(resolve(context.site, pointer, '../shell.mjs'), 'old language implementation');
    }
    const languages = [];
    async function writeLanguage(id, encoding = [[32, 32]], overrides = {}) {
      const options = strToU8(JSON.stringify({schema: 'th075-localization/2', fontFile: '/unifont.otf', encoding}));
      const manifest = {schema: 'eagler-touhou/thcrap-static-pack/1', game: 'th075', language: id,
        files: [{path: '/thcrap/th075/localization/options.json', bytes: options.length}], ...overrides};
      const bytes = zipSync({'manifest.json': strToU8(JSON.stringify(manifest)), 'thcrap/th075/localization/options.json': options});
      const sha256 = createHash('sha256').update(bytes).digest('hex'), name = `${id}-${sha256.slice(0, 16)}.zip`;
      await writeFile(resolve(resources, 'language-verification', name), bytes);
      const language = {id, pack: {url: 'games/th075/language/' + name, bytes: bytes.length, sha256, files: manifest.files.length}};
      const index = languages.findIndex(entry => entry.id === id);
      if (index < 0) languages.push(language); else languages[index] = language;
      await writeFile(resolve(resources, 'site-manifest.json'), JSON.stringify({games: {th075: {languages, package: {descriptor: 'th075-fonts.package.json'}}}}));
    }
    for (const id of ['lang_en', 'lang_zh-hans']) await writeLanguage(id);
    await writeFile(resolve(resources, 'th075-fonts.package.json'), JSON.stringify({base: {files: ['unicode', 'japanese']}, files: {unicode: {target: '/unifont.otf'}, japanese: {target: '/msgothic.ttc'}}}));
    await assertTh075ResourceParameters({...context, resources});
    for (const encoding of [[], [[32, 32], [32, 65]], [[65536, 65]], [[32, 0xd800]], [[32, 0x110000]]]) {
      await writeLanguage('lang_en', encoding);
      await assert.rejects(assertTh075ResourceParameters({...context, resources}), /complete localization\/2/);
    }
    for (const overrides of [{schema: 'old'}, {game: 'th06'}, {files: []}]) {
      await writeLanguage('lang_en', [[32, 32]], overrides);
      await assert.rejects(assertTh075ResourceParameters({...context, resources}), /complete localization\/2/);
    }
    await writeLanguage('lang_en');
    await writeFile(resolve(context.runtime, context.next.multiplayerRuntime.root, 'shell.mjs'), 'old implementation');
    await assert.rejects(assertTh075ResourceParameters({...context, resources}), /both Runtime variants/);
  } finally {await rm(root, {recursive: true, force: true});}
});
