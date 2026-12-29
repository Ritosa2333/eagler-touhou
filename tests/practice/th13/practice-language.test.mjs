import test from 'node:test';
import assert from 'node:assert/strict';
import {variants} from '../../th13/variants.mjs';
import {practiceSection} from '../../../ports/th13/web/sdl-runtime/practice-catalog.mjs';

test('practice catalog resolves the first stage 2 boss section', () => {
  const {stage, group, index} = practiceSection('TH13_ST2_BOSS1');
  assert.deepEqual([stage, group, index], [2, 2, 1]);
});

for (const {variant, entry} of variants) {
  const {installLanguagePack} = await import(new URL('web/sdl-runtime/language-pack.mjs', entry));
  test(variant + ' | language install rejects scripts, shot data and non-Chinese packs', async t => {
    const old = Object.getOwnPropertyDescriptor(globalThis, 'location');
    t.after(() => old ? Object.defineProperty(globalThis, 'location', old) : delete globalThis.location);
    globalThis.location = new URL('https://game.test/');
    const installed = new Map();
    const core = {FS: {mkdirTree() {}, writeFile: (name, data) => installed.set(name, data),
      unlink: name => installed.delete(name)}};
    const pack = (name, language = 'lang_zh-hans') => {
      const path = '/thcrap/th13/' + name;
      return {url: '/pack', bytes: 1, language, files: [{path, bytes: Uint8Array.of(1)}],
        manifest: {schema: 'eagler-touhou/thcrap-static-pack/1', game: 'th13', language,
          runtimeVersion: '1', files: [{path, bytes: 1}]}};
    };
    await installLanguagePack(core, pack('menu.png'), 'th13');
    for (const file of ['st01.ecl', 'st01.STD', 'pl00.sht'])
      await assert.rejects(installLanguagePack(core, pack(file), 'th13'), /Invalid TH13 language file/);
    await assert.rejects(installLanguagePack(core, pack('title.png', 'lang_en'), 'th13'), /Simplified Chinese/);
    assert.deepEqual(installed.get('/thcrap/th13/menu.png'), Uint8Array.of(1));
    assert.equal(installed.get('/thcrap/th13/runtime-language.txt'), 'lang_zh-hans');
    await installLanguagePack(core, null, 'th13');
    assert.equal(installed.size, 0);
  });
}
