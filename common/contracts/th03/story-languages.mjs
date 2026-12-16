// Shared by the launcher metadata and the standalone TH03 Runtime.
// The first entry is the retail profile; English uses the Replay Patch DAT.
export const storyLanguages = Object.freeze([
  {id:'ja', locale:'ja', title:'日本語', native:1},
  {id:'lang_en', locale:'en', title:'English', native:2, path:'native-th03/TH3EN.DAT'},
  {id:'lang_zh-hans', locale:'zh-CN', title:'中文（简体）', native:3, path:'native-th03/story/zh-CN.t3st'},
  {id:'lang_zh-hant', locale:'zh-TW', title:'中文（繁體）', native:4, path:'native-th03/story/zh-TW.t3st'},
]);

export function availableStoryLanguages(paths) {
  return storyLanguages.filter(({path}) => !path || paths.has(path));
}

const decoder = new TextDecoder('utf-8', {fatal:true});
// 28 source-identified scripts, followed by 9 × 11 × 3 fixed quote rows.
export function assertStoryText(bytes, locale) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const invalid = () => { throw Error('Invalid TH03 Unicode story catalog: ' + locale); };
  if (bytes.length < 12 || bytes.length > 2 * 1024 * 1024 ||
      decoder.decode(bytes.subarray(0, 8)) !== 'T3ST0001' ||
      bytes[8] !== (locale === 'zh-CN' ? 1 : 2) || bytes[9] !== 28 || view.getUint16(10, true) !== 297) invalid();
  let at = 12;
  function readText() {
    if (at + 2 > bytes.length) invalid();
    const length = view.getUint16(at, true);
    at += 2;
    if (at + length > bytes.length || /[\u0000-\u001f\u007f]/u.test(decoder.decode(bytes.subarray(at, at + length)))) invalid();
    at += length;
  }
  for (let script = 0; script < 28; script++) {
    if (at + 12 > bytes.length) invalid();
    const cells = view.getUint16(at + 8, true), runs = view.getUint16(at + 10, true);
    if (!cells || !runs || runs > cells) invalid();
    at += 12;
    let end = 0;
    for (let run = 0; run < runs; run++) {
      if (at + 4 > bytes.length) invalid();
      const start = view.getUint16(at, true), count = view.getUint16(at + 2, true);
      if (!count || start < end || start + count > cells) invalid();
      end = start + count;
      at += 4;
      readText();
    }
  }
  for (let row = 0; row < 297; row++) readText();
  if (at !== bytes.length) invalid();
}

export function roomDisplayLanguage(id, uiLocale) {
  return storyLanguages.find(language => language.id === id)
    ?? storyLanguages.find(language => language.locale === uiLocale)
    ?? storyLanguages[0];
}
