import {test} from 'vitest';
import assert from 'node:assert/strict';
import {PRODUCT_GAMES} from '../../common/contracts/product-catalog.mjs';
import {fontSelectionFixture} from './support/shared-font-selection-fixture.mjs';

test('shared font selection across locale, practice and installed resources', async () => {
const {select,close}=await fontSelectionFixture();
try {
assert.deepEqual(await select({requiredShared:['/unifont.otf']}),[],'Legacy baked-font packages remain supported');
assert.deepEqual(await select({requiredShared:['/unifont.otf']},'ja',true),['/unifont.otf']);
assert.deepEqual(await select({requiredShared:['/unifont.otf']},'lang_zh-hans'),['/unifont.otf']);
assert.deepEqual(await select({requiredShared:['/msgothic.ttc','/unifont.otf']},'ja',true),['/msgothic.ttc','/unifont.otf']);
assert.deepEqual(await select({requiredShared:['/msgothic.ttc','/unifont.otf']},'ja'),['/msgothic.ttc']);
assert.deepEqual(await select({requiredShared:['/msgothic.ttc','/unifont.otf']},'lang_zh-hans'),['/msgothic.ttc','/unifont.otf'],'Localized games still need their original-text fallback font');
assert.deepEqual(await select({requiredShared:['/msgothic.ttc','/unifont.otf']},'lang_en',true,['/msgothic.ttc','/unifont.otf']),[],'Installed shared fonts must not download twice');
const th14Fonts = ['/msgothic.ttc','/unifont.otf'];
assert.deepEqual(await select(PRODUCT_GAMES.th14,'ja',false,[],'th14'),th14Fonts);
assert.deepEqual(await select(PRODUCT_GAMES.th14,'ja',false,th14Fonts,'th14'),[]);
assert.deepEqual(await select({},'ja'),['/msgothic.ttc'],'Legacy Runtime selection remains supported');
assert.deepEqual(await select({requiredShared:[]}),[]);
assert.deepEqual(await select({requiredShared:['/unifont.otf']},'ja',true,['/unifont.otf']),[],'Installed font must not download twice');
console.log('Shared font selection: Japanese baked fonts, practice, localization, legacy and installed-font cases PASS');


} finally { await close(); }
});
