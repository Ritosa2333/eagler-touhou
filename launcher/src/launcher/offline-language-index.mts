import type { GameId } from "../contracts/product-catalog.mjs";
import type { LanguageCatalogEntry, RemoteLanguagePackSource } from "./language-catalog.mjs";

export const LANGUAGE_PACK_CACHE = "eagler-touhou-language-packs-v1";
export function languagePackCacheKey(game: GameId, language: string, sha256: string, baseUrl: string) {
  return new Request(new URL(`/__eagler-language/${game}/${language}/${sha256}`, new URL(baseUrl).origin));
}

export const offlineLanguageIndexKey = (game: string) => `eagler-touhou-${game}-offline-language-index-v1`;

export function loadOfflineLanguageIndex(storage: Storage | null, game: string): LanguageCatalogEntry[] {
  if (!storage) return [];
  try {
    const value = JSON.parse(storage.getItem(offlineLanguageIndexKey(game)) || "[]");
    if (!Array.isArray(value)) return [];
    return value.filter(entry => entry && typeof entry.id === "string" && entry.id && entry.pack &&
      typeof entry.pack.url === "string" && /^[a-f0-9]{64}$/i.test(String(entry.pack.sha256 || "")) &&
      Number.isInteger(entry.pack.bytes) && entry.pack.bytes >= 0);
  } catch { return []; }
}

export function rememberOfflineLanguage(
  storage: Storage | null,
  game: string,
  entry: LanguageCatalogEntry | null,
  pack: RemoteLanguagePackSource,
): boolean {
  if (!storage || !entry?.id) return false;
  try {
    const entries = loadOfflineLanguageIndex(storage, game);
    const next = entries.filter(item => item.id !== entry.id);
    next.push({ id: entry.id, title: entry.title, pack: { url: pack.url, sha256: pack.sha256, bytes: pack.bytes } });
    storage.setItem(offlineLanguageIndexKey(game), JSON.stringify(next));
    return true;
  } catch { return false; }
}
