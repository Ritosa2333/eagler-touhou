import { LEGACY_HOST_MANIFEST_SCHEMA, loadCompatibleSiteManifest } from "../contracts/compat/host-manifest.mjs";
import { HOST_PROTOCOL, isGameId, isHostRuntimeFeatureId, PRODUCT_GAMES } from "../contracts/product-catalog.mjs";
import { RELEASE_CATALOG_FILE, RELEASE_CATALOG_SCHEMA, validateReleaseCatalog } from "../contracts/release-catalog.mjs";
import { SITE_MANIFEST_SCHEMA } from "../contracts/site-manifest.mjs";

type MetadataKind = "release-catalog" | "site-manifest";
type FetchJson = (file: string, kind: MetadataKind) => Promise<unknown>;

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

// A cached client can see a newer deployment. Only expose capabilities it
// understands, then run the same strict validators as the release tools.
function forClient(value: unknown, kind: MetadataKind, onNewerMetadata?: () => void): unknown {
  if (!record(value)) return value;
  const site = kind === "site-manifest";
  if (site ? value.protocol !== HOST_PROTOCOL ||
      (value.schema !== SITE_MANIFEST_SCHEMA && value.schema !== LEGACY_HOST_MANIFEST_SCHEMA)
      : value.schema !== RELEASE_CATALOG_SCHEMA) {
    onNewerMetadata?.();
    return value;
  }
  if (!record(value.games)) return value;
  let changed = false;
  const games: Record<string, unknown> = {};
  for (const [id, entry] of Object.entries(value.games)) {
    if (!isGameId(id)) { changed = true; continue; }
    games[id] = entry;
    if (!site || !record(entry)) continue;
    const game = {...entry};
    if (typeof game.multiplayerRuntime === "string" && game.multiplayerRuntime &&
        !("multiplayerRuntime" in PRODUCT_GAMES[id])) {
      delete game.multiplayerRuntime;
      changed = true;
    }
    if (record(game.features)) {
      const flags = Object.entries(game.features);
      const known = flags.filter(([key, flag]) => isHostRuntimeFeatureId(key) || typeof flag !== "boolean");
      if (known.length !== flags.length) {
        game.features = Object.fromEntries(known);
        changed = true;
      }
    }
    games[id] = game;
  }
  if (!changed) return value;
  onNewerMetadata?.();
  return {...value, games};
}

export function loadRemoteSiteManifest(fetchJson: (file: string) => Promise<unknown>, onNewerMetadata?: () => void) {
  return loadCompatibleSiteManifest(async file => forClient(await fetchJson(file), "site-manifest", onNewerMetadata));
}

export function readRemoteReleaseCatalog(value: unknown, onNewerMetadata?: () => void) {
  return validateReleaseCatalog(forClient(value, "release-catalog", onNewerMetadata));
}

type Settled<T> = Readonly<
  | { ok: true; value: T }
  | { ok: false; error: unknown }
>;

async function settle<T>(load: () => Promise<T>): Promise<Settled<T>> {
  try { return Object.freeze({ ok: true as const, value: await load() }); }
  catch (error) { return Object.freeze({ ok: false as const, error }); }
}

export async function loadRemoteMetadata(fetchJson: FetchJson, onNewerMetadata?: () => void) {
  if (typeof fetchJson !== "function") throw new TypeError("fetchJson must be a function");
  const [releaseCatalog, siteManifest] = await Promise.all([
    settle(async () => readRemoteReleaseCatalog(await fetchJson(RELEASE_CATALOG_FILE, "release-catalog"), onNewerMetadata)),
    settle(() => loadRemoteSiteManifest(file => fetchJson(file, "site-manifest"), onNewerMetadata)),
  ]);
  return Object.freeze({ releaseCatalog, siteManifest });
}
