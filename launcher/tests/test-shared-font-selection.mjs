import {test} from 'vitest';
import assert from 'node:assert/strict';
import {PRODUCT_GAMES} from '../../common/contracts/product-catalog.mjs';
import {fontSelectionFixture} from './support/shared-font-selection-fixture.mjs';

test('shared font selection across locale, practice and installed resources', async () => {
const {select,close}=await fontSelectionFixture();
try {
assert.deepEqual(await select({requiredShared:[]}),[],'A self-contained package needs no shared fonts');
assert.deepEqual(await select({requiredShared:['/unifont.otf']}),['/unifont.otf'],'A declared fallback is required even in Japanese');
assert.deepEqual(await select({requiredShared:['/unifont.otf']},'ja',true),['/unifont.otf']);
assert.deepEqual(await select({requiredShared:['/unifont.otf']},'lang_zh-hans'),['/unifont.otf']);
assert.deepEqual(await select({requiredShared:['/msgothic.ttc','/unifont.otf']},'ja',true),['/msgothic.ttc','/unifont.otf']);
assert.deepEqual(await select({requiredShared:['/msgothic.ttc']},'ja'),['/msgothic.ttc']);
assert.deepEqual(await select({requiredShared:['/msgothic.ttc','/unifont.otf']},'lang_zh-hans'),['/msgothic.ttc','/unifont.otf'],'Localized games still need their original-text fallback font');
assert.deepEqual(await select({requiredShared:['/msgothic.ttc','/unifont.otf']},'lang_en',true,['/msgothic.ttc','/unifont.otf']),[],'Installed shared fonts must not download twice');
const fonts = ['/msgothic.ttc','/unifont.otf'];
for (const game of ['th08', 'th09', 'th10', 'th14']) {
  assert.deepEqual(await select(PRODUCT_GAMES[game],'ja',false,[],game), fonts, game);
  assert.deepEqual(await select(PRODUCT_GAMES[game],'ja',false,[fonts[0]],game), [fonts[1]], game);
  assert.deepEqual(await select(PRODUCT_GAMES[game],'ja',false,fonts,game), [], game);
}
assert.deepEqual(await select({},'ja'),['/msgothic.ttc'],'Legacy Runtime selection remains supported');
assert.deepEqual(await select({requiredShared:['/unifont.otf']},'ja',true,['/unifont.otf']),[],'Installed font must not download twice');
} finally { await close(); }
});
