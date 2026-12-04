import type {RuntimeCommandPayloads, RuntimeConfigureOptions} from '../contracts/runtime-protocol.mts';
import type {MusicMode} from './game-preferences.mts';

export const TH128_INSTALLED_LANGUAGE = 'lang_zh-hans';
export function th128LanguageAvailable(language: string) {
  return [TH128_INSTALLED_LANGUAGE, 'zh', 'zh-hans', 'zh-CN'].includes(language);
}

export function th128InstalledConfigure(language: string, music: MusicMode, options: RuntimeConfigureOptions,
  installedLanguage = TH128_INSTALLED_LANGUAGE) {
  if (music !== 'ogg-stream' && music !== 'ogg-full' && music !== 'none') {
    throw new Error('TH128 supports OGG or no BGM');
  }
  if (options.alwaysHitbox) throw new Error('TH128 does not support an always-visible hitbox');
  const runtimeLanguage = installedLanguage === 'lang_en' ? 'en' : installedLanguage === 'ja' ? 'ja' : 'zh';
  const configure: RuntimeCommandPayloads['configure'] = {
    language: runtimeLanguage, music: music === 'none' ? 'none' : 'ogg', runtimePack: null,
    options: {...options, oggDecodeMode: 'full'},
  };
  return {language: installedLanguage, music: music === 'none' ? 'none' as const : 'ogg-full' as const,
    languageFallback: language !== installedLanguage && language !== runtimeLanguage &&
      !(runtimeLanguage === 'zh' && th128LanguageAvailable(language)), configure};
}
