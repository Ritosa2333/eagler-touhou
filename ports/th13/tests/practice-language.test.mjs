import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read = rel => readFileSync(new URL(rel, import.meta.url), 'utf8');

test('the purple section table and the stage 2 boss warp agree', () => {
  const root = '../../../common/third_party/thprac/thprac/src/thprac/';
  const {sections} = JSON.parse(read(root + 'thprac_games_def.json').replace(/^\uFEFF/, '')).th13;
  assert.deepEqual(sections.TH13_ST2_BOSS1.appearance, [2, 2, 1]);
  const header = read(root + 'thprac_locale_def.h').split('namespace TH13 {')[1].split('};')[0];
  const ids = [...header.matchAll(/\bTH13_ST\w+/g)].map(match => match[0]);
  assert.deepEqual(ids, Object.keys(sections));
  assert.match(read(root + 'thprac_th13.cpp'), /case TH13_ST2_BOSS1:/);
});

test('the single-player shell configures the native menu and both shells install only zh-hans', () => {
  const sp = read('../web/sdl-runtime/shell.mjs');
  const mp = read('../../th13-mp/web/sdl-runtime/shell.mjs');
  assert.doesNotMatch(sp, /practice-catalog|_th13_practice_set/);
  assert.match(sp, /_th13_practice_config\(\+\(!!options\.thpracEnabled && !options\.replayViewer\), locale\)/);
  assert.match(sp, /options\.thpracLocale/);
  assert.doesNotMatch(sp, /position:fixed/);
  assert.match(sp, /installLanguagePack\(core, m\.runtimePack, game\)/);
  assert.doesNotMatch(mp, /practice-catalog/);
  assert.match(mp, /options\.thpracEnabled = false/);
  assert.match(mp, /installLanguagePack\(core, m\.runtimePack, game\)/);
  for (const source of [sp, mp].map(() => read('../web/sdl-runtime/language-pack.mjs'))) {
    assert.match(source, /pack\.language !== 'lang_zh-hans'/);
    assert.match(source, /\\\.\(\?:ecl\|std\|sht\)/);
  }
  const overlay = read('../web/cpp/sdl/LanguagePack.cpp');
  assert.match(overlay, /suffix\(base, "\.png"\)/);
  assert.match(overlay, /language_message_allowed/);
  assert.equal(read('../web/cpp/sdl/LanguagePack.cpp'), read('../../th13-mp/web/cpp/sdl/LanguagePack.cpp'));
});
