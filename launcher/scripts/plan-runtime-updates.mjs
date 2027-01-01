import {runtimeSource, isRuntimeSourcePath as sourcePath} from '../../tools/ports/runtime-sources.mjs';
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";

const [base, head, siteManifestFile, releaseManifestFile, requestedImportGame, hostedGame] = process.argv.slice(2);
if (![4, 6, 7, 8].includes(process.argv.length) || ![base, head].every(value => /^[a-f0-9]{40}$/.test(value ?? ""))) {
  throw new Error("Usage: node launcher/scripts/plan-runtime-updates.mjs BASE_COMMIT CANDIDATE_COMMIT [DEPLOYED_SITE_MANIFEST RELEASE_MANIFEST [IMPORT_ONLY_GAME [HOSTED_GAME]]]");
}
const runGit = (args, options) => execFileSync('git', args, {
  cwd: new URL('../../', import.meta.url), windowsHide: true, maxBuffer: 32 * 1024 * 1024, ...options,
});
const git = (...args) => runGit(args, {encoding: 'utf8'});
git('merge-base', '--is-ancestor', base, head);
const paths = git('diff', '--name-only', '--no-renames', '-z', base, head).split('\0').filter(Boolean);

// Read both sides in one Git process. The source registry moved from
// launcher/config to tools/ports, so a release may span both layouts.
function declarations() {
  const config = ['runtime-builds.json', 'workspace.json'];
  const files = ['common/contracts/product-catalog.mjs',
    ...['tools/ports', 'launcher/config'].flatMap(dir => config.map(name => dir + '/' + name))];
  const names = [...new Set([base, head])].flatMap(revision => files.map(file => revision + ':' + file));
  const bytes = runGit(['cat-file', '--batch'], {input: names.join('\n') + '\n'});
  const blobs = new Map();
  let offset = 0;
  for (const name of names) {
    const end = bytes.indexOf(10, offset);
    if (end < 0) throw Error('Incomplete Git response for ' + name);
    const line = bytes.toString('utf8', offset, end);
    offset = end + 1;
    if (line === name + ' missing') continue;
    const match = /^[0-9a-f]+ blob (\d+)$/.exec(line);
    if (!match) throw Error('Expected a declaration file: ' + name);
    const stop = offset + Number(match[1]);
    if (bytes[stop] !== 10) throw Error('Truncated Git blob: ' + name);
    blobs.set(name, bytes.subarray(offset, stop));
    offset = stop + 1;
  }
  return blobs;
}
const blobs = declarations();
function read(revision, path) {
  const file = revision + ':' + path;
  if (!blobs.has(file)) throw Error('Missing release input: ' + file);
  return blobs.get(file);
}
function sourcesAt(revision) {
  const dir = blobs.has(revision + ':tools/ports/runtime-builds.json') ? 'tools/ports/' : 'launcher/config/';
  return {builds: JSON.parse(read(revision, dir + 'runtime-builds.json')),
    workspace: JSON.parse(read(revision, dir + 'workspace.json')).repositories};
}
const catalog = revision => import('data:text/javascript;base64,' +
  read(revision, 'common/contracts/product-catalog.mjs').toString('base64'));

const [previousCatalog, nextCatalog] = await Promise.all([catalog(base), catalog(head)]);
const {builds: previousConfig, workspace: previousWorkspace} = sourcesAt(base);
const {builds: nextConfig, workspace: nextWorkspace} = sourcesAt(head);
const catalogPaths = new Set([
  "common/contracts/product-catalog.mjs",
  "common/contracts/product-catalog.d.mts",
]);
const crashReporter = "common/browser/runtime-crash-reporter.js";
const crashReporterGames = new Set(["th075", "th12", "th14", "th15"]);
const th03CorePath = path => /^tools\/ports\/th03-native-probe\/(?:build-visual\.ps1|(?:classic|visual)\.cpp|apply[-_][^/]+\.py|[^/]+\.(?:hpp|inc))$/.test(path);
const th03ContractPath = path => path.startsWith("common/contracts/th03/");
const buildDrivers = new Set([
  "tools/ports/runtime-sources.mjs",
  "launcher/lib/runtime-source-plan.mjs",
  "launcher/lib/runtime-build-profiles.mjs",
  "launcher/scripts/build-runtime.mjs",
  "launcher/scripts/build-runtime-candidate.mjs",
]);
const shared = paths.filter(path => sourcePath(path) && (
  (path.startsWith("common/") && !catalogPaths.has(path) && path !== crashReporter && !th03ContractPath(path)) ||
  path.startsWith("tools/build/") || buildDrivers.has(path)
));
// Every multiplayer Runtime compiles or embeds the shared netplay transport.
// Some ports pull it through globbed native sources, so reference tracing alone
// misses them; netplay changes must invalidate every declared multiplayer build.
const netplaySharedChanged = paths.some(path => sourcePath(path) && (
  path.startsWith("common/core/netplay/") ||
  path.startsWith("common/platform/web/netplay/") ||
  path === "common/platform/JournalMemory.hpp" ||
  path.startsWith("common/transport/websocket/WebSocketTransport.") ||
  path.startsWith("common/include/eagler/netplay/") ||
  path === "common/browser/adaptive-peer-route.mjs" ||
  path === "common/tools/sync-adaptive-peer-route.mjs"
));
// Follow shared source references in batches, including transitive headers and
// browser helpers. Unreferenced publication validators do not rebuild games.
const consumers = new Map(), dependencies = new Map();
const sharedSource = path => path.startsWith("common/") || path.startsWith("tools/build/");
for (const path of shared.filter(path => sharedSource(path) && !/\.d\.mts$/.test(path))) {
  const input = path.startsWith('common/families/pc98/pmd-player/') ? 'common/families/pc98/pmd-player/Cargo.toml' : path;
  if (!dependencies.has(input)) dependencies.set(input, new Set());
  dependencies.get(input).add(path);
}
let pending = [...dependencies.keys()];
while (pending.length) {
  const next = new Set(), names = [...new Set(pending.map(path => path.split('/').at(-1)))];
  for (const revision of [base, head]) {
    let matches;
    try { matches = git("grep", "-I", "-F", ...names.flatMap(name => ["-e", name]), revision, "--", "common", "ports", "tools"); }
    catch (error) { if (error.status === 1) continue; throw error; }
    for (const row of matches.trim().split("\n")) {
      const content = row.slice(revision.length + 1), at = content.indexOf(':');
      const file = content.slice(0, at), text = content.slice(at + 1);
      if (!sourcePath(file) || /\.d\.mts$/.test(file)) continue;
      for (const dependency of pending) {
        if (file === dependency || !text.includes(dependency.split('/').at(-1))) continue;
        const origins = dependencies.get(dependency);
        if (file.startsWith("ports/")) {
          for (const origin of origins) {
            if (!consumers.has(origin)) consumers.set(origin, new Set());
            consumers.get(origin).add(file);
          }
        } else if (sharedSource(file)) {
          const before = dependencies.get(file) ?? new Set(), size = before.size;
          for (const origin of origins) before.add(origin);
          dependencies.set(file, before);
          if (before.size !== size) next.add(file);
        }
      }
    }
  }
  pending = [...next];
}
const contractChanged = previousCatalog.HOST_PROTOCOL !== nextCatalog.HOST_PROTOCOL ||
  !isDeepStrictEqual(previousCatalog.PRODUCT_FEATURE_POLICY, nextCatalog.PRODUCT_FEATURE_POLICY);
const buildDefaultsChanged = !isDeepStrictEqual(previousConfig.defaults, nextConfig.defaults);
const recipeInputs = (entry, key) => Object.values(entry?.variants ?? {}).flatMap(variant =>
  ({...entry.sourceBuild, ...variant.sourceBuild})[key] ?? []);
const commonInputs = entry => recipeInputs(entry, "commonInputs").map(path => `common/${path}`);
const declaredCommon = new Set([...Object.values(previousConfig.games), ...Object.values(nextConfig.games)].flatMap(commonInputs));
for (const path of shared.filter(path => path.startsWith("common/formats/"))) {
  if (!declaredCommon.has(path)) throw new Error(`Shared format must declare its Runtime consumers: ${path}`);
}
const languageBuilderChanged = paths.some(path => (
  path === "launcher/scripts/prepare-th06-language-pack.mjs" ||
  path === "launcher/scripts/subset-font.py" ||
  path === "launcher/integrations/thcrap.mjs" ||
  path === "launcher/lib/language-pack-preparation.mjs" ||
  /^launcher\/server\/(?:thcrap|thtk)-/.test(path) && path !== "launcher/server/thcrap-static-pack.mjs"
));
// Assembly and validation tools reuse the published immutable resources.
// Resource declarations and title-specific preparers require new resources.
// A format module can supply a DATA layout without changing its importer.
// Compare the evaluated declarations so codec-only edits keep existing resources.
const contentPackagingChanged = paths.some(path => path === "launcher/lib/content-definition.mjs" ||
  path.startsWith("common/formats/") && path.endsWith(".mjs") ||
  /^launcher\/lib\/[a-z0-9-]+-layout\.mjs$/.test(path));
const publishedGames = siteManifestFile ? JSON.parse(readFileSync(siteManifestFile, "utf8")).games : {};
const unpublishedImports = siteManifestFile && Object.entries(nextCatalog.PRODUCT_GAMES).some(([game, product]) =>
  !publishedGames[game] && product.importOnly && product.testOnly);
let previousContent, nextContent;
if (contentPackagingChanged || unpublishedImports) {
  const {contentAtRevision} = await import('./import-release-content.mjs');
  [previousContent,nextContent] = await Promise.all([contentAtRevision(git,base),contentAtRevision(git,head)]);
}
const removedGames = Object.keys(previousCatalog.PRODUCT_GAMES)
  .filter(game => !Object.hasOwn(nextCatalog.PRODUCT_GAMES, game));
const updates = [];
const deferredUpdates = [];
const releasedFiles = new Set(releaseManifestFile
  ? JSON.parse(readFileSync(releaseManifestFile, "utf8")).files.map(file => file.path)
  : []);
function isPublishedRuntime(entry) {
  return typeof entry === "string" && releasedFiles.has(entry.split("?")[0].replace(/^\.\//, ""));
}
function resourcePolicy(product, content, published) {
  if (!product) return null;
  const {testOnly, buildOptIn, scoreLoadouts, musicRuntime, multiplayer, ...policy} = product;
  // Moving a layout from the content declaration into the catalog does not
  // change the installed DATA when both revisions agree with the live site.
  if (content?.dataLayout && content.dataLayout === published?.gameData?.layout) {
    policy.dataLayout ??= content.dataLayout;
  }
  if (musicRuntime) {
    // These options control startup readiness for the same installed tracks.
    const {requiresCompleteOgg, startupTracks, progressiveMultiplayer, ...musicPolicy} = musicRuntime;
    if (Object.keys(musicPolicy).length) policy.musicRuntime = musicPolicy;
  }
  if (multiplayer) {
    const {resourcePreparation, inputTiming, ...multiplayerPolicy} = multiplayer;
    if (Object.keys(multiplayerPolicy).length) policy.multiplayer = multiplayerPolicy;
  }
  return policy;
}

// A new multiplayer program for an already published import-only beta can reuse
// its DATA. Require the same resource and build isolation as a pinned manual update.
const multiplayerAdditions = Object.keys(publishedGames).filter(game =>
  previousCatalog.PRODUCT_GAMES[game]?.importOnly && !previousCatalog.PRODUCT_GAMES[game].multiplayerRuntime &&
  nextCatalog.PRODUCT_GAMES[game]?.multiplayerRuntime && nextCatalog.PRODUCT_GAMES[game]?.testOnly &&
  isPublishedRuntime(publishedGames[game].runtime) && !publishedGames[game].multiplayerRuntime);
const importGame = requestedImportGame || (multiplayerAdditions.length === 1 ? multiplayerAdditions[0] : null);
if (hostedGame && (!siteManifestFile || importGame || publishedGames[hostedGame] || removedGames.length ||
    !nextCatalog.PRODUCT_GAMES[hostedGame]?.testOnly || nextCatalog.PRODUCT_GAMES[hostedGame]?.importOnly)) {
  throw new Error('Expected one unpublished hosted test game on the selected production base');
}

// A maintainer can prepare a program-only first publication on a pinned base.
// The full-site packager is not run in this lane. Existing public resource
// declarations and every other game's build must match the base.
if (importGame) {
  const old = previousCatalog.PRODUCT_GAMES[importGame], next = nextCatalog.PRODUCT_GAMES[importGame];
  const published = publishedGames[importGame];
  const addingMultiplayer = isPublishedRuntime(published?.runtime) && !published.multiplayerRuntime && next?.multiplayerRuntime;
  const newRoot = `runtime/${importGame}/${addingMultiplayer ? "multiplayer/" : ""}`;
  if (!old?.importOnly || !next?.importOnly || !next.testOnly || !next.localLanguageOptions?.length ||
      (published && !addingMultiplayer) || removedGames.length ||
      paths.includes("launcher/host/lib/site-builder.mjs") ||
      [...releasedFiles].some(file => file.startsWith(newRoot))) {
    throw new Error("Expected a registered import-only beta with an unpublished Runtime on the selected base");
  }
  const { contentAtRevision } = await import("./import-release-content.mjs");
  const [before, after] = await Promise.all([contentAtRevision(git, base), contentAtRevision(git, head)]);
  const { [importGame]: previousContent, ...otherBefore } = before;
  const { [importGame]: selectedContent, ...otherAfter } = after;
  if (!previousContent || !selectedContent?.importIdentity || (published && !isDeepStrictEqual(previousContent, selectedContent)) || !isDeepStrictEqual(otherBefore, otherAfter)) {
    throw new Error("The maintenance candidate must preserve every other game's declared resources");
  }
}

for (const [game, product] of Object.entries(nextCatalog.PRODUCT_GAMES)) {
  const previous = previousConfig.games[game], next = nextConfig.games[game];
  if (!next && !product.importOnly) throw new Error(`${game}: missing Runtime build definition`);
  const gameConfigChanged = !isDeepStrictEqual(previous, next);
  const previousProduct = previousCatalog.PRODUCT_GAMES[game];
  // Once both required variants are published, changing Launcher visibility
  // or the default build selection only requires a frontend refresh.
  const published = publishedGames[game];
  const variantsPublished = isPublishedRuntime(published?.runtime) &&
    (!product.multiplayerRuntime || isPublishedRuntime(published.multiplayerRuntime));
  const productChanged = variantsPublished
    ? !isDeepStrictEqual(resourcePolicy(previousProduct, previousContent?.[game], published),
        resourcePolicy(product, nextContent?.[game], published))
    : !isDeepStrictEqual(previousProduct, product);
  const owners = Object.keys(next?.variants ?? {}).map(variant => {
    const {owner, directory: path} = runtimeSource(game, variant, next, nextWorkspace);
    return { path, moved: path !== previousWorkspace[owner] };
  });
  const ownerMoved = owners.some(owner => owner.moved);
  const ownerChanges = paths.filter(file => sourcePath(file) && owners.some(owner => file.startsWith(`${owner.path}/`)));
  const runtimeAssemblyChanged = paths.some(path => path === `launcher/scripts/prepare-${game}-runtime.mjs` ||
    path.startsWith(`launcher/scripts/assemble-${game}-`) ||
    next?.candidate === 'cmake' && path === 'launcher/scripts/package-cmake-runtime.mjs');
  const contentChanged = paths.some(path => path.startsWith(`launcher/server/${game}-`) ||
    path === `launcher/lib/${game}-content-layout.mjs` ||
    path.startsWith(`launcher/scripts/prepare-${game}-`) && path !== `launcher/scripts/prepare-${game}-runtime.mjs`);
  const recipeInputChanged = [previous, next].some(entry =>
    [...recipeInputs(entry, "workspaceInputs"), ...commonInputs(entry)].some(name => paths.includes(name)));
  const nativeTh03Changed = game === "th03" && paths.some(path => th03CorePath(path) ||
    (th03ContractPath(path) && sourcePath(path)));
  // Formats use the declared consumers above. Other shared inputs can also arrive through transitive includes.
  const sharedRebuild = owners.length > 0 && shared.some(path => !path.startsWith("common/formats/") &&
    (!sharedSource(path) || [...(consumers.get(path) ?? [])].some(file => owners.some(owner => file.startsWith(`${owner.path}/`)))) && (!importGame || ![
    "launcher/lib/runtime-release.mjs", "launcher/scripts/package-runtime-release.mjs",
  ].includes(path)));
  const reporterChanged = crashReporterGames.has(game) && paths.includes(crashReporter);
  const netplayRebuild = netplaySharedChanged && !!product.multiplayerRuntime;
  const nativeInputsChanged = recipeInputChanged || nativeTh03Changed || ownerMoved || gameConfigChanged || contractChanged || buildDefaultsChanged || sharedRebuild || runtimeAssemblyChanged || netplayRebuild;
  const rebuild = ownerChanges.length > 0 || nativeInputsChanged || reporterChanged || game === hostedGame;
  const languageChanged = product.features?.languages === true && languageBuilderChanged;
  // A shared builder update does not introduce an unrelated unpublished title.
  if (siteManifestFile && !published && game !== importGame && game !== hostedGame && !ownerChanges.length && !gameConfigChanged &&
      !productChanged && !contentChanged && !runtimeAssemblyChanged && !netplayRebuild) continue;
  if (importGame && game !== importGame &&
      (rebuild || contentChanged || languageChanged || runtimeAssemblyChanged ||
       !isDeepStrictEqual(previousProduct, product))) {
    throw new Error(`${game}: an unrelated change requires a separate release`);
  }
  // First publication supplies only the program and a declared import identity.
  // Existing published resources continue through their normal migration checks.
  const importIdentity = nextContent?.[game]?.importIdentity;
  const firstImportPublication = !published && product.importOnly === true && product.testOnly === true &&
    product.localLanguageOptions?.length > 0 && product.localLanguageOptions.every(option => option.pack === null) &&
    Number.isSafeInteger(importIdentity?.bytes) && importIdentity.bytes > 0 && /^[a-f0-9]{64}$/.test(importIdentity.sha256);
  const resources = game === hostedGame || (importGame || firstImportPublication ? false : contentChanged || productChanged ||
    !!previousContent && !isDeepStrictEqual(previousContent[game],nextContent[game]) || languageChanged);
  if (hostedGame && game !== hostedGame && (rebuild || resources || runtimeAssemblyChanged)) {
    throw new Error(`${game}: an unrelated game change requires a separate release`);
  }
  let recipe;
  if (variantsPublished && !resources && !nativeInputsChanged && !importGame) {
    if (game === "th12" && reporterChanged && ownerChanges.length === 0) recipe = "crash-reporter";
  }
  if (rebuild || resources || runtimeAssemblyChanged || game === importGame) {
    if (siteManifestFile && !published && previousProduct && product.testOnly && !product.importOnly && game !== hostedGame) {
      deferredUpdates.push({game, reason: 'unpublished game requires approved resource metadata'});
      continue;
    }
    updates.push({
      game,
      rebuild: rebuild || game === "th075" && resources || game === importGame,
      resources,
      testOnly: product.testOnly === true,
      newGame: game === hostedGame || !Object.hasOwn(previousCatalog.PRODUCT_GAMES, game),
      managedImport: product.importOnly === true,
      ...(recipe ? {recipe} : {}),
    });
  }
}

console.log(JSON.stringify({ base, head, updates, removedGames, ...(deferredUpdates.length ? {deferredUpdates} : {}),
  ...(hostedGame ? {hostedAddition: hostedGame} : {}),
  ...(importGame && !publishedGames[importGame] ? {importOnlyAddition: importGame} : {}) }, null, 2));
