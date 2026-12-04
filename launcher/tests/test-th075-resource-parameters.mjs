import assert from 'node:assert/strict';
import {mkdtemp, mkdir, writeFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {zipSync, strToU8} from 'fflate';
import test from 'node:test';
import {assertTh075ResourceParameters, assertTh075RequiredFonts} from '../lib/th075-resource-parameters.mjs';

test('the actual th075 font requirements reject a package containing only Unifont', () => {
  const descriptor = {base: {files: ['unicode']}, files: {unicode: {target: '/unifont.otf'}, japanese: {target: '/msgothic.ttc'}}};
  assert.throws(() => assertTh075RequiredFonts(descriptor), /both required shared fonts/);
  descriptor.base.files.push('japanese');
  assertTh075RequiredFonts(descriptor);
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
