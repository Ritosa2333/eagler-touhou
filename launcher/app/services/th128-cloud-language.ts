import {languagePackCacheKey} from './language-pack';
import {validatePackageFileDeclaration} from '../../package/package-descriptor.mjs';
import {fetchPackageFile} from '../../package/package-installer.mjs';
import type {SiteGameManifest} from '../../src/contracts/site-manifest.mts';
import {sha256Hex} from '../../src/launcher/sha256.mts';
import type {Th128CloudLanguage} from '../../src/launcher/th128-managed-package.mts';
import type {PreparationProgress} from './package-acquisition';
import type {Translate} from '../i18n';

export const th128Languages = {
  ja: '日本語',
  'lang_zh-hans': '简体中文（thcrap）',
  lang_en: 'English (thcrap)',
};

function selectedLanguage(value: string): keyof typeof th128Languages {
  if (['en', 'lang_en'].includes(value)) return 'lang_en';
  if (['zh', 'zh-CN', 'zh-hans', 'lang_zh-hans'].includes(value)) return 'lang_zh-hans';
  return 'ja';
}

// Keep this edition in the same per-game cache used by the install sheet.
export async function cachedTh128Edition(cache: Cache | null, language: string, path: string, baseUrl: string) {
  if (!cache) return false;
  try {
    const receipt = await (await cache.match(new URL(path, baseUrl)))?.json();
    return receipt?.locale === language && /^[a-f0-9]{64}$/.test(receipt.file?.sha256) &&
      !!(await cache.match(languagePackCacheKey('th128', language, receipt.file.sha256, baseUrl)))?.ok;
  } catch {return false;}
}

export async function prepareTh128CloudLanguage({packs, multiplayer, language, baseUrl, fetchImpl, signal, translate: t, onProgress, onFallback}: {
  packs: NonNullable<SiteGameManifest['th128LanguagePacks']>;
  multiplayer: boolean;
  language: string;
  baseUrl: string;
  fetchImpl: typeof fetch;
  signal?: AbortSignal;
  translate: Translate;
  onProgress?(value: PreparationProgress): void;
  onFallback?(message: string): void;
}): Promise<Th128CloudLanguage> {
  async function load(id: keyof typeof th128Languages, path: string | undefined) {
    signal?.throwIfAborted();
    if (!path) throw new Error(t('language.empty'));
    const url = new URL(path, baseUrl);
    if (url.origin !== new URL(baseUrl).origin) throw new Error('Invalid TH128 cloud language URL');
    let cache: Cache | undefined;
    try {cache = await globalThis.caches?.open('eagler-touhou-language-packs-v1');} catch {}
    const response = await cache?.match(url).catch(() => undefined) ?? await fetchImpl(url, {cache: 'force-cache', signal});
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const descriptor = await response.json();
    if (descriptor?.schema !== 'eagler-touhou/th128-language/1' || descriptor.game !== 'th128' ||
        descriptor.locale !== id || descriptor.revision !== url.pathname.split('/').at(-2)) {
      throw new Error('Invalid TH128 cloud language manifest');
    }
    const declaration = validatePackageFileDeclaration(descriptor.file, `language:${id}`);
    if (declaration.target !== `/__eagler/language/${id === 'ja' ? 'lang_ja' : id}.zip` ||
        !declaration.bytes || declaration.bytes > 64 * 1024 * 1024 || !declaration.sha256 ||
        !declaration.parts || declaration.parts.some(part => !/^objects\/[a-f0-9]{2}\/[a-f0-9]{64}\.bin$/.test(part.source))) {
      throw new Error('Invalid TH128 cloud language declaration');
    }
    const key = languagePackCacheKey('th128', id, declaration.sha256, baseUrl);
    const valid = async (archive: Blob) => archive.size === declaration.bytes &&
      await sha256Hex(new Uint8Array(await archive.arrayBuffer())) === declaration.sha256;
    let archive: Blob | null = null;
    try {archive = await (await cache?.match(key))?.blob() ?? null;} catch {}
    if (!archive && globalThis.caches) {
      // Migrate verified downloads made by earlier launcher versions.
      const oldName = 'eagler-th128-cloud-languages-v1';
      try {
        if (cache && await globalThis.caches.has(oldName)) {
          const old = await globalThis.caches.open(oldName), oldKey = new URL(declaration.sha256, url);
          const previous = await (await old.match(oldKey))?.blob();
          if (previous && await valid(previous)) {
            await cache.put(key, new Response(previous));
            await old.delete(oldKey);
            archive = previous;
          }
        }
      } catch {}
    }
    if (archive && await valid(archive)) {
      signal?.throwIfAborted();
    } else {
      onProgress?.({stage: 'language', message: t('language.requesting', {language: th128Languages[id]})});
      const data = await fetchPackageFile(declaration, url.href, {fetchImpl, signal});
      archive = data instanceof Blob ? data : data ? new Blob([data]) : null;
      if (!archive || !await valid(archive)) throw new Error(t('language.hashError'));
      signal?.throwIfAborted();
      try {await cache?.put(key, new Response(archive));} catch {}
      onProgress?.({stage: 'language', message: t('language.downloadComplete'), completion: 'language'});
    }
    signal?.throwIfAborted();
    try {await cache?.put(url, Response.json(descriptor));} catch {}
    return {id, declaration, archive};
  }

  if (multiplayer) return load('lang_zh-hans', packs.multiplayer);
  const locale = selectedLanguage(language);
  try {return await load(locale, packs.normal[locale]);}
  catch (error) {
    signal?.throwIfAborted();
    if (locale === 'ja') throw error;
    const fallback = await load('ja', packs.normal.ja);
    onFallback?.(t('language.launchFallback',
      {language: th128Languages[locale], reason: error instanceof Error ? error.message : String(error)}));
    return fallback;
  }
}
