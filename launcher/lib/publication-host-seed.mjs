import { PRODUCT_CONTENT } from "./content-definition.mjs";
import { HOST_PROTOCOL, PRODUCT_GAMES } from "./contracts/product-catalog.mjs";
import { isLegacyTh13Publication } from "./contracts/site-manifest.mjs";

export function publishedTh13Languages(host, inventory) {
  const game = host.games.th13;
  if (!isLegacyTh13Publication(host) || game.languages?.length ||
      game.languageOptions?.length !== 1 || game.languageOptions[0].id !== "ja") return [];
  const sha256 = "e6517b4255949f4115da2bb92bd620f785a63d6cd9e1e0e85714c422f2b7919b";
  const url = `games/th13/language/lang_zh-hans-${sha256.slice(0, 16)}.zip`;
  const entry = inventory?.["/" + url];
  if (entry?.sha256 !== sha256 || entry.bytes !== 9013003) return [];
  return [{id: "lang_zh-hans", title: "中文（简体）",
    pack: {url, bytes: entry.bytes, sha256, files: 109, runtimeVersion: "independent"}}];
}

// The original external th16 package was published with Japanese only.
// Never replace a later package or widen a self-host's language selection.
export function publishedTh16Languages(host, baseReleaseId) {
  const game = host.games.th16;
  if (host.shared.resourceMode !== "external" || game?.package?.revision !== "673939f668c30d7e" ||
      game.package.descriptor !== "th16.package.json" || game.languages?.length ||
      game.languageOptions?.length !== 1 || game.languageOptions[0].id !== "ja" ||
      ![
        "sha256-39244c220d1d93428fc4adcc3a6b48a22242a8b18570671244e89de254b9674d",
        "sha256-5ef8b4626dca967cff294417351f8ab8dceefa566b30b042b53104b7dd536da3",
      ].includes(baseReleaseId)) return [];

  return [
    {id: "lang_en", title: "English", bytes: 12387763, files: 122,
      sha256: "271258e12efc8335aa10232f2b6eda80f59afa2cea44857ec5d75d6cee227952"},
    {id: "lang_zh-hans", title: "中文（简体）", bytes: 11496063, files: 115,
      sha256: "1932184f03df97d29001b2f9e1dd54747c4b72c185f0d4976e4d7d2ac7916dee"},
  ].map(({id, title, bytes, files, sha256}) => ({
    id, title, pack: {
      url: `games/th16/language/${id}-${sha256.slice(0, 16)}.zip`,
      bytes, sha256, files, runtimeVersion: "independent",
    },
  }));
}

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
