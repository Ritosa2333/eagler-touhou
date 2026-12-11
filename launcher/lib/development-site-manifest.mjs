import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { SITE_MANIFEST_SCHEMA, validateSiteManifest } from "./contracts/site-manifest.mjs";
import { HOST_PROTOCOL, PRODUCT_GAMES } from "./contracts/product-catalog.mjs";
import { RESOURCE_MODE_HOSTED } from "./contracts/resource-mode.mjs";
import { createImportOnlyGameEntry } from "./publication-host-seed.mjs";
import { DEVELOPMENT_CONTENT } from "./development-content.mjs";
import { fileSetIdentity } from "./release-manifest.mjs";
import { extractGameDataLayout } from "./runtime-data-layout.mjs";
import { PRODUCT_CONTENT } from "./content-definition.mjs";
import { th03StoryLanguageOptions } from "./pc98-static-publication.mjs";

const project = resolve(fileURLToPath(new URL("..", import.meta.url)));

async function fileIdentity(path) {
  const bytes = await readFile(path);
  return { bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") };
}

async function dataIdentity(game, declaration, sourceRoot) {
  if (declaration.identity) return { ...declaration.identity };
  const identity = await fileIdentity(resolve(sourceRoot, declaration.source));
  if (PRODUCT_GAMES[game].dataProvider !== "emscripten-preload") {
    if (!declaration.layout || declaration.layout !== PRODUCT_CONTENT[game]?.dataLayout) throw new Error(`${game}: invalid declared DATA layout`);
    return { ...identity, layout: declaration.layout };
  }
  const layout = extractGameDataLayout(await readFile(resolve(sourceRoot, declaration.runtimeScript), "utf8"), game);
  if (identity.bytes !== layout.bytes) throw new Error(`${game}: development DATA does not match its Runtime layout`);
  return { ...identity, layout: layout.layout };
}

async function musicDeclaration(declaration, mode, sourceRoot) {
  const identities = await Promise.all(declaration.files.map(file => fileIdentity(resolve(sourceRoot, declaration.base, file))));
  return {
    base: declaration.base,
    mount: declaration.mount,
    files: [...declaration.files],
    ...(mode === "ogg"
      ? fileSetIdentity(declaration.files, identities)
      : { sizes: identities.map(identity => identity.bytes) }),
  };
}

export async function createDevelopmentSiteManifestFromContent(content, { netplayRelay, sourceRoot = project, games: selectedGames, publishManifest = value => value } = {}) {
  const games = {};
  for (const [game, product] of Object.entries(PRODUCT_GAMES)) {
    if (selectedGames ? !selectedGames.includes(game) : product.buildOptIn === true) continue;
    const declaration = content.games[game];
    if (!declaration) throw new Error(`${game}: missing development content declaration`);
    if (product.importOnly && product.localLanguageOptions) {
      games[game] = createImportOnlyGameEntry(game, declaration.runtime, {thprac: product.features.thprac});
      continue;
    }
    const data = await dataIdentity(game, declaration.data, sourceRoot);
    const music = { midi: { files: [] } };
    for (const [mode, source] of Object.entries(declaration.music || {})) {
      music[mode] = await musicDeclaration(source, mode, sourceRoot);
    }
    games[game] = {
      number: product.number,
      title: product.title,
      subtitle: product.subtitle,
      runtime: declaration.runtime,
      ...(declaration.multiplayerRuntime ? { multiplayerRuntime: declaration.multiplayerRuntime } : {}),
      gameData: {
        source: declaration.data.source,
        version: `sha256-${data.sha256}`,
        layout: data.layout,
        path: product.package.dataTarget.slice(1),
        bytes: data.bytes,
        sha256: data.sha256,
      },
      features: { thprac: product.features.thprac },
      music,
    };
    if(game==='th03' && declaration.data.source && !declaration.data.identity) {
      games[game].languages=[];
      games[game].languageOptions=th03StoryLanguageOptions(await readFile(resolve(sourceRoot,declaration.data.source)),{localPreview:true});
    } else if(declaration.languagePackDirectory){
      const directory=resolve(sourceRoot,declaration.languagePackDirectory),catalog=JSON.parse(await readFile(resolve(directory,'catalog.json'),'utf8'));
      if(catalog.schema!=='eagler-touhou/thcrap-static-catalog/1'||catalog.game!==game||!Array.isArray(catalog.languages))throw Error(`${game}: invalid development language catalog`);
      const languages=catalog.languages.map(entry=>({...entry,pack:{...entry.pack,url:declaration.languagePackDirectory.replace(/\/$/,'')+'/'+entry.pack.url}}));
      games[game].languages=languages;games[game].languageOptions=[{id:'ja',title:'日本語',pack:null},...languages];
    }
  }

  return validateSiteManifest(publishManifest({
    schema: SITE_MANIFEST_SCHEMA,
    protocol: HOST_PROTOCOL,
    profile: "web-development",
    shared: {
      resourceMode: RESOURCE_MODE_HOSTED,
      testBuild: true,
      ...content.shared,
      ...(netplayRelay ? { netplayRelay } : {}),
    },
    games,
  }));
}

export async function createDevelopmentSiteManifest(options = {}) {
  return createDevelopmentSiteManifestFromContent(DEVELOPMENT_CONTENT, options);
}
