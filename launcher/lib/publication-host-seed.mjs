import { PRODUCT_CONTENT } from "./content-definition.mjs";
import { HOST_PROTOCOL, PRODUCT_GAMES } from "./contracts/product-catalog.mjs";

export function addPublishedTh128Languages(host, packs = host.games.th128?.th128LanguagePacks) {
  const game = host.games.th128;
  if (!game || host.shared.resourceMode !== "external") {
    throw new Error("TH12.8 published languages require a TH12.8 entry on an External site");
  }
  if (!packs?.normal?.ja) throw new Error("TH12.8 published languages require a configured Japanese base pack");
  return {
    ...host,
    games: {
      ...host.games,
      th128: {
        ...game,
        th128LanguagePacks: packs,
      },
    },
  };
}

// Build-time seed only. It intentionally lacks Runtime/content identities and
// therefore is not yet a Site Manifest. package-server.mjs materializes those
// identities before validating and publishing site-manifest.json.
export function createPublicationHostSeed(profile, games = Object.keys(PRODUCT_CONTENT)) {
  if (typeof profile !== "string" || !profile || profile === "web-development") {
    throw new Error("publication host seed requires a non-development profile");
  }
  return {
    protocol: HOST_PROTOCOL,
    profile,
    shared: {},
    games: Object.fromEntries(games.map(game => {
      const product = PRODUCT_GAMES[game];
      const content = PRODUCT_CONTENT[game];
      if (!content) throw new Error(`${game}: product content declaration is missing`);
      return [game, {
        number: product.number,
        title: product.title,
        subtitle: product.subtitle,
        gameData: {
          path: product.package.dataTarget.slice(1),
          ...(content.dataLayout ? { layout: content.dataLayout } : {}),
          ...(content.importIdentity ? {
            ...content.importIdentity,
            version: `sha256-${content.importIdentity.sha256}`,
          } : {}),
        },
        features: { thprac: product.features.thprac },
        music: {
          midi: { files: [] },
          ...Object.fromEntries(Object.entries(content.music || {}).map(([mode, declaration]) => [mode, {
            mount: declaration.mount,
            files: [...declaration.files],
          }])),
        },
      }];
    })),
  };
}

/** The host supplies the program. Players import the edition matching this DATA identity. */
export function createImportOnlyGameEntry(game, runtime, features, multiplayerRuntime) {
  const product = PRODUCT_GAMES[game];
  const content = PRODUCT_CONTENT[game];
  if (!product?.importOnly || !content?.importIdentity || !product.localLanguageOptions?.length) {
    throw new Error(`${game}: missing local import metadata`);
  }
  const languageOptions = product.localLanguageOptions;
  return {
    number: product.number,
    title: product.title,
    subtitle: product.subtitle,
    runtime,
    ...(multiplayerRuntime ? {multiplayerRuntime} : {}),
    features,
    gameData: {
      path: product.package.dataTarget.slice(1),
      ...content.importIdentity,
      version: `sha256-${content.importIdentity.sha256}`,
      layout: content.dataLayout,
    },
    music: {midi: {files: [], ...(product.musicCapabilities.midi ? {} : {supported: false})}},
    languages: [],
    languageOptions,
    offlineCompatibility: {
      schema: "eagler-touhou/offline-game-pack/1",
      runtimeCompatibility: {protocol: HOST_PROTOCOL, dataLayout: content.dataLayout, versionSource: "offline-pack"},
      requiredShared: [...product.requiredShared],
      languages: {source: "offline-pack", baseline: languageOptions.map(option => option.id)},
    },
  };
}
