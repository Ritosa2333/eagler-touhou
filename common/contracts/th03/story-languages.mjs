// Shared by the launcher metadata and the standalone TH03 Runtime.
// The first entry is the retail profile; English uses the Replay Patch DAT.
export const storyLanguages = Object.freeze([
  {id:'ja', locale:'ja', title:'日本語', native:1},
  {id:'lang_en', locale:'en', title:'English', native:2, path:'native-th03/TH3EN.DAT'},
  {id:'lang_zh-hans', locale:'zh-CN', title:'中文（简体）', native:3, path:'native-th03/story/zh-CN.t3sb'},
  {id:'lang_zh-hant', locale:'zh-TW', title:'中文（繁體）', native:4, path:'native-th03/story/zh-TW.t3sb'},
]);

export function availableStoryLanguages(paths) {
  return storyLanguages.filter(({path}) => !path || paths.has(path));
}

export function roomDisplayLanguage(id, uiLocale) {
  return storyLanguages.find(language => language.id === id)
    ?? storyLanguages.find(language => language.locale === uiLocale)
    ?? storyLanguages[0];
}
