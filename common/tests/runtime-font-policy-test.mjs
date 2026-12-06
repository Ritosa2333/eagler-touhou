import {test} from 'node:test';
import assert from 'node:assert/strict';
import {assertRuntimeFontAsset,sharedRuntimeFontPath} from '../contracts/runtime-fonts.mjs';

test('runtime and language font assets reject bitmap banks and allow font files and tables',()=>{
  for(const prefix of ['fonts/','/fonts/','/thcrap/th075/fonts/','/thcrap/th14/fonts/']){
    for(const file of ['unifont.otf','msgothic.ttc','ume.ttf','ui.woff2','LICENSE.txt','cp932.bin','codepages.bin','blend.bin','blend4444.bin']){
      assert.doesNotThrow(()=>assertRuntimeFontAsset(prefix+file));
    }
    for(const file of ['font0.bin','font7.bin.gz','original-glyphs.bin','localized-glyphs.bin','chinese-glyphs.bin','renamed.bin','glyph-atlas.png']){
      assert.throws(()=>assertRuntimeFontAsset(prefix+file),/glyph banks are forbidden/);
    }
  }
  assert.throws(()=>assertRuntimeFontAsset('/unrelated/data.bin',new TextEncoder().encode('GG75renamed')),/glyph banks are forbidden/);
  assert.throws(()=>assertRuntimeFontAsset('/fonts/renamed.ttf',new TextEncoder().encode('GG75')),/glyph banks are forbidden/);
  assert.doesNotThrow(()=>assertRuntimeFontAsset('/images/title.png'));
  assert.equal(sharedRuntimeFontPath('7b62b50acbb186689dc30c446ce4367b87d79489e9907b83255f9fbe0dcfb9e1'),'/unifont.otf');
  assert.equal(sharedRuntimeFontPath('unknown'),null);
});
