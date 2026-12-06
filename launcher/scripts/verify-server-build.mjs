import {verifyLegacySiteManifestAlias} from '../compat/site-manifest.mjs';
import {reactAppShellMatchesSite} from '../lib/react-app-shell-deployment.mjs';
import { verifyRuntimePublication } from "../lib/runtime-generations.mjs";
import { RUNTIME_GENERATION_FILE, RUNTIME_MANIFEST_FILE, parseRuntimeGenerationPath } from "../lib/contracts/runtime-generations.mjs";
import { createHash } from "node:crypto";
import { readFile, readdir, stat } from "node:fs/promises";
import { basename, dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { parse as parseHtml } from "parse5";
import { canonicalPackagePayload, validatePackageDescriptor } from "../package/package-descriptor.mjs";
import {validateResourceIndex} from '../lib/contracts/th075-content.mjs';
import { PRODUCT_GAMES, productRequiresImport } from "../lib/contracts/product-catalog.mjs";
import { runtimeFileNames } from "../lib/runtime-release.mjs";
import { RELEASE_CATALOG_FILE, releaseCatalogEntryUrl, validateReleaseCatalog } from "../lib/contracts/release-catalog.mjs";
import { SITE_MANIFEST_FILE, validateSiteManifest } from "../lib/contracts/site-manifest.mjs";
import {originalResourceFileIds} from '../lib/contracts/resource-mode.mjs';
import { extractGameDataLayout } from "../lib/runtime-data-layout.mjs";
import { assertRuntimeDataShell } from "../lib/runtime-data-provider.mjs";
import { verifyReleaseManifestDeclaration } from "../lib/release-manifest.mjs";
import { createFileIdentityReader } from "../lib/file-identity.mjs";
import {
  RESOURCE_MODE_EXTERNAL,
  RESOURCE_MODE_HOSTED,
  RESOURCE_MODE_IMPORT,
  normalizeResourceMode,
} from "../lib/contracts/resource-mode.mjs";
import { BUILD_AUTHORITY_PUBLICATION, classifyBuildProfile } from "../lib/build-profile.mjs";
import { hostArtworkFiles } from "../lib/host-artwork.mjs";
import { assertAppShellContract } from "../lib/app-shell-validation.mjs";
import { APP_SHELL_RETIREMENT_WORKER } from "../lib/app-shell-retirement.mjs";
import { frontendReuseIdentities, assertReactFrontendSyntax, assertReactFrontendGameCoverage, readReactFrontendArtifact } from "../lib/react-frontend-artifact.mjs";
import { STATIC_APP_SHELL_FILES } from "../lib/frontend-static-manifest.mjs";
import { browserModuleClosure } from "../lib/browser-module-graph.mjs";
import { normalizeSiteUrl } from "../lib/site-metadata.mjs";
import { assertLanguagePublicationConsistency } from "../lib/language-publication-contract.mjs";
import { isSiteOwnedSharedFont } from "../lib/external-resource-routing.mjs";

const workspace = fileURLToPath(new URL("../..", import.meta.url));
const root = resolve(process.argv[2] || workspace, process.argv[2] ? "" : "dist/eagler-touhou-server");
const verifiedBaseOption = process.argv.slice(3).find(value => value.startsWith("--verified-runtime-base="));
const verifiedBase = verifiedBaseOption ? resolve(verifiedBaseOption.slice("--verified-runtime-base=".length)) : null;
const inheritedRelease = verifiedBase ? await verifyReleaseManifestDeclaration(verifiedBase) : null;
async function omittedData(descriptor, id) {
  if (!games.shared.gameDataImportOnly || !originalResourceFileIds(descriptor).includes(id)) return false;
  const exists=await stat(resolve(root,descriptor.files[id].source)).then(()=>true,error=>{if(error.code==='ENOENT')return false;throw error;});
  if (exists) throw Error(`${descriptor.game}: import-only original resource was published: ${id}`);
  return true;
}
const deployment = JSON.parse(await readFile(resolve(root, "deployment.json"), "utf8"));
if (deployment.format !== "eagler-touhou-deployment/1" || !Array.isArray(deployment.files)) throw new Error("invalid deployment manifest");
let releaseIdentity = null;
if (deployment.releaseManifest != null) {
  if (deployment.releaseManifest !== "release-manifest.json") throw new Error("invalid release manifest path");
  releaseIdentity = await verifyReleaseManifestDeclaration(root);
}
if (typeof deployment.profile !== "string" || !deployment.profile || releaseIdentity?.profile !== deployment.profile) {
  throw new Error("deployment profile does not match Release Manifest");
}
const inferredAuthority = classifyBuildProfile(deployment.profile);
if (!inferredAuthority || (deployment.authority != null && deployment.authority !== inferredAuthority)) {
  throw new Error("deployment profile authority is invalid");
}
// The verified deployment owns its frontend identity. The verifier's process
// environment cannot switch a published site to a different artifact graph.
if (deployment.betaPrograms || releaseIdentity?.parameters?.betaPrograms) throw new Error("Separate beta program publications are retired");
if (deployment.frontend?.kind !== "react") throw new Error("Current publications must use the React frontend");
if (typeof deployment.frontend.mountPath !== "string" ||
    !deployment.frontend.validationMetadata) throw new Error("invalid deployment frontend identity");
const reactFrontend = await readReactFrontendArtifact({directory: root,
  verifyBrowserModules: !verifiedBase,
  metadata: deployment.frontend.validationMetadata, expectedMountPath: deployment.frontend.mountPath});
const inheritedFiles = inheritedRelease ? frontendReuseIdentities(inheritedRelease, [reactFrontend], [root]) : new Map();
const provenance = {kind: "react", mountPath: reactFrontend.mountPath};
if (!isDeepStrictEqual(releaseIdentity?.parameters?.frontend, provenance)) {
  throw new Error("deployment frontend does not match Release Manifest provenance");
}
const selectedSite = deployment.siteUrl ? new URL(normalizeSiteUrl(deployment.siteUrl)) : null;
if (selectedSite && selectedSite.pathname !== reactFrontend.mountPath) throw new Error("site URL does not match the React frontend artifact mount");
if (!reactAppShellMatchesSite(reactFrontend.appShell, selectedSite)) {
  throw new Error("React App Shell deployment does not match its exact isolated origin and mount");
}
if ((reactFrontend.appShell === null) !== (deployment.appShell === null)) {
  throw new Error("React App Shell deployment does not match its artifact permission");
}
const declaredResourceMode = deployment.resourceMode || "hosted";
const resourceMode = normalizeResourceMode(declaredResourceMode);
if (!resourceMode) throw new Error("invalid deployment resourceMode");
const games = validateSiteManifest(JSON.parse(await readFile(resolve(root, SITE_MANIFEST_FILE), "utf8")));
if (verifiedBase) {
  const previous = validateSiteManifest(JSON.parse(await readFile(resolve(verifiedBase, SITE_MANIFEST_FILE), "utf8")));
  if (resourceMode !== RESOURCE_MODE_EXTERNAL || !isDeepStrictEqual(games.games, previous.games) || !games.shared.runtimeManifest) {
    throw new Error("Verified Runtime reuse changed game metadata or resource mode");
  }
}
await verifyLegacySiteManifestAlias(root, games);
const gameIds = Object.keys(games.games);
assertReactFrontendGameCoverage(reactFrontend, gameIds);
if (!gameIds.length || gameIds.some(game => !Object.hasOwn(PRODUCT_GAMES, game))) {
  throw new Error("Site Manifest contains no products or an unregistered product");
}
const preloadGames = gameIds.filter(game => PRODUCT_GAMES[game].dataProvider === "emscripten-preload");
if (!deployment.files.some(item => item.path === "site.webmanifest")) throw new Error("Home Screen Web App manifest missing from deployment");
if (!reactFrontend.appShell) {
  if (!deployment.files.some(item => item.path === "app-shell-sw.js") ||
      await readFile(resolve(root, "app-shell-sw.js"), "utf8") !== APP_SHELL_RETIREMENT_WORKER) {
    throw new Error("disabled React App Shell must publish its canonical retirement worker");
  }
} else if (!deployment.files.some(item => item.path === "app-shell-sw.js")) throw new Error("App Shell Service Worker missing from deployment");
if (!deployment.files.some(item => item.path === "migrate.html")) throw new Error("origin migration page missing from deployment");
if (!deployment.files.some(item => item.path === "about.html")) throw new Error("about page missing from deployment");
if (!deployment.files.some(item => item.path === "faq.html")) throw new Error("FAQ page missing from deployment");
if (!deployment.files.some(item => item.path === "content/FIRST_USE_NOTICE.html")) throw new Error("content/FIRST_USE_NOTICE.html missing from deployment");
if (!deployment.files.some(item => item.path === "content/MULTIPLAYER.html")) throw new Error("content/MULTIPLAYER.html missing from deployment");
for (const font of ["yatra-one-latin.woff2", "chill-round-gothic-site-medium.woff2", "chill-round-gothic-site-bold.woff2", "chill-round-gothic-site-heavy.woff2"]) {
  if (!deployment.files.some(item => item.path === `assets/fonts/${font}`)) throw new Error(`UI font missing from deployment: ${font}`);
}
if (reactFrontend.appShell) assertAppShellContract(deployment.appShell, games, {shellFiles: reactFrontend.shellFiles});
if (games.shared.runtimeManifest) {
  await verifyRuntimePublication(root, games, {verifyGenerations: !verifiedBase});
  const bytes = await readFile(resolve(root, RUNTIME_MANIFEST_FILE));
  if (deployment.appShell && deployment.appShell.runtimeManifest?.sha256 !== createHash("sha256").update(bytes).digest("hex")) {
    throw new Error("App Shell Runtime Manifest identity mismatch");
  }
}
function programPath(entry, name) {
  const pathname = new URL(entry.runtime, "https://eagler.invalid/").pathname.slice(1);
  return resolve(root, dirname(pathname), name);
}
function versionedRuntime(url) {
  const parsed = new URL(url, "https://eagler.invalid/");
  return games.shared.runtimeManifest ? !!parseRuntimeGenerationPath(parsed.pathname.slice(1))
    : parsed.searchParams.has("v");
}
if (deployment.appShell) {
  const appShellWorker = await readFile(resolve(root, "app-shell-sw.js"), "utf8");
  if (!appShellWorker.includes(deployment.appShell.buildId)) {
    throw new Error("App Shell Service Worker does not match deployment App Shell contract");
  }
}

const knownHostUiPaths = new Set(hostArtworkFiles(Object.keys(PRODUCT_GAMES)).map(name => `assets/${name}`));
const selectedArtwork = hostArtworkFiles(gameIds);
const inventoryPaths = new Set();
const fileIdentity = createFileIdentityReader({verifiedIdentities: inheritedFiles});
for (const item of deployment.files) {
  if (item.path.includes("..") || item.path.startsWith("/")) throw new Error(`unsafe inventory path: ${item.path}`);
  if (inventoryPaths.has(item.path)) throw new Error(`duplicate inventory path: ${item.path}`);
  inventoryPaths.add(item.path);
  const inherited = inheritedFiles.get(resolve(root, item.path));
  if (inherited && (inherited.bytes !== item.bytes || inherited.sha256 !== item.sha256)) {
    throw new Error(`Verified publication identity changed: ${item.path}`);
  }
  const path = resolve(root, item.path);
  const identity = await fileIdentity(path);
  if (identity.bytes !== item.bytes || identity.sha256 !== item.sha256) throw new Error(`inventory mismatch: ${item.path}`);
  if (knownHostUiPaths.has(item.path)) {
    const bytes = await readFile(path);
    if (item.path.endsWith(".webp") && (bytes.length < 16 || bytes.subarray(0, 4).toString("ascii") !== "RIFF" || bytes.subarray(8, 12).toString("ascii") !== "WEBP")) {
      throw new Error(`invalid WebP host artwork: ${item.path}`);
    }
    if (item.path.endsWith(".ico") && (bytes.length < 22 || !bytes.subarray(0, 4).equals(Buffer.from([0, 0, 1, 0])))) {
      throw new Error(`invalid ICO host artwork: ${item.path}`);
    }
  }
}
if (inferredAuthority === BUILD_AUTHORITY_PUBLICATION) {
  for (const name of selectedArtwork) {
    const path = `assets/${name}`;
    if (!inventoryPaths.has(path)) throw new Error(`required host artwork missing from deployment: ${path}`);
  }
}
for (const path of deployment.appShell?.entries ?? []) {
  if (path === "./") continue;
  if (!inventoryPaths.has(path)) {
    throw new Error(`App Shell contract references file outside deployment inventory: ${path}`);
  }
}

async function walk(directory, files = []) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = resolve(directory, entry.name);
    if (entry.isDirectory()) await walk(path, files); else files.push(path);
  }
  return files;
}
const sidecars = new Set(["deployment.json", ...(deployment.releaseManifest ? ["release-manifest.json", "checksums.txt"] : [])]);
const actualPaths = new Set((await walk(root))
  .map(path => relative(root, path).replaceAll("\\", "/"))
  .filter(path => !sidecars.has(path)));
for (const path of actualPaths) if (!inventoryPaths.has(path)) throw new Error(`file missing from inventory: ${path}`);
for (const path of inventoryPaths) if (!actualPaths.has(path)) throw new Error(`inventory file missing: ${path}`);

const migrationHtml = await readFile(resolve(root, "migrate.html"), "utf8");
if (!migrationHtml.includes('const PROTOCOL = "eagler-touhou/origin-migration/1";') ||
    !migrationHtml.includes('source.protocol = "http:";') ||
    !migrationHtml.includes('openHttp.onclick = () => {') ||
    !migrationHtml.includes('location.href = sourceLink.href;') ||
    !migrationHtml.includes('pageTitle.textContent = heading;')) {
  throw new Error("origin migration page is missing the HTTPS -> HTTP migration entry contract");
}
if (/<script\b[^>]+src=/i.test(migrationHtml) || /<link\b[^>]+stylesheet/i.test(migrationHtml)) {
  throw new Error("origin migration page must remain self-contained");
}

async function verifyHtmlReferences(relativeHtmlPath) {
  const htmlPath = resolve(root, relativeHtmlPath);
  const document = parseHtml(await readFile(htmlPath, "utf8"));
  function* references(node) {
    for (const attribute of node.attrs || []) {
      if (attribute.name === "src" || attribute.name === "href") yield attribute.value;
    }
    for (const child of node.childNodes || []) yield* references(child);
    if (node.content) yield* references(node.content);
  }
  // Parse real attributes: React hydration payloads can contain escaped markup
  // and inline code containing src/href, neither of which loads a resource.
  for (const value of references(document)) {
      if (!value || /^(?:data:|https?:|mailto:|#)/i.test(value)) continue;
      const pathname = value.split(/[?#]/, 1)[0];
      if (!pathname) continue;
      if (reactFrontend && pathname.startsWith("/") && !pathname.startsWith(reactFrontend.mountPath)) {
        throw new Error(`HTML resource escapes React frontend mount: ${relativeHtmlPath} -> ${value}`);
      }
      const target = pathname.startsWith("/")
        ? resolve(root, pathname.slice(reactFrontend?.mountPath.length ?? 1))
        : resolve(dirname(htmlPath), pathname);
      let info;
      try { info = await stat(target); } catch {
        const targetRelative = relative(root, target).replaceAll("\\", "/");
        if (knownHostUiPaths.has(targetRelative)) continue;
        throw new Error(`missing HTML resource: ${relativeHtmlPath} -> ${value}`);
      }
      if (!info.isFile() && !info.isDirectory()) throw new Error(`invalid HTML resource: ${relativeHtmlPath} -> ${value}`);
  }
}
const htmlPaths = ["index.html", "migrate.html", "about.html", "faq.html", "en.html"];
for (const game of verifiedBase ? [] : gameIds) {
  const entry = games.games[game];
  for (const runtime of [entry.runtime, entry.multiplayerRuntime].filter(Boolean)) {
    const pathname = new URL(runtime, "https://eagler.invalid/").pathname.slice(1);
    htmlPaths.push(pathname);
  }
}
for (const htmlPath of htmlPaths) await verifyHtmlReferences(htmlPath);

const releaseCatalog = validateReleaseCatalog(JSON.parse(await readFile(resolve(root, RELEASE_CATALOG_FILE), "utf8")));
// The validated Site Manifest can register a Package for an import-first title.
// Such packages receive the same pointer, identity and payload checks below.
const downloadableGames = gameIds.filter(game => !productRequiresImport(game) || games.games[game].package != null);
for (const game of gameIds.filter(game => !downloadableGames.includes(game))) {
  if (releaseCatalog.games[game] || [...inventoryPaths].some(path => path.startsWith(`games/${game}/`))) {
    throw new Error(`${game}: import-only content must not be published`);
  }
}
if (games.profile !== deployment.profile) throw new Error("Site Manifest profile does not match deployment");
if (games.protocol !== "eagler-touhou/1") throw new Error("invalid host protocol");
if (normalizeResourceMode(games.shared?.resourceMode || "hosted") !== resourceMode) throw new Error("host/deployment resourceMode mismatch");
for (const game of gameIds.filter(id => !verifiedBase && PRODUCT_GAMES[id].runtimeFileLayout === "directory")) {
  const product = PRODUCT_GAMES[game];
  const entry = games.games[game];
  const variants = [["normal", entry.runtime]];
  if (entry.multiplayerRuntime && entry.multiplayerRuntime !== entry.runtime) variants.push(["multiplayer", entry.multiplayerRuntime]);
  for (const [variant, url] of variants) {
    if (!versionedRuntime(url)) throw new Error(`unversioned directory Runtime: ${game}/${variant}`);
    const runtimeRoot = dirname(programPath({runtime:url}, `${game}.html`));
    let files;
    if (games.shared.runtimeManifest) {
      const descriptor = JSON.parse(await readFile(resolve(runtimeRoot, RUNTIME_GENERATION_FILE), "utf8"));
      files = Object.fromEntries(descriptor.files.map(file => [file.path, file]));
    } else {
      const metadata = JSON.parse(await readFile(resolve(runtimeRoot, "runtime-files.json"), "utf8"));
      if (metadata.schema !== "eagler-touhou/runtime-directory/1") throw new Error(`${game}: invalid Runtime directory manifest`);
      files = metadata.files;
    }
    for (const name of runtimeFileNames(game, files, variant)) {
      const actual = await fileIdentity(resolve(runtimeRoot, name)), expected = files[name];
      if (actual.bytes !== expected.bytes || actual.sha256 !== expected.sha256) throw new Error(`${game}: stale Runtime asset: ${name}`);
    }
    const shell = await readFile(resolve(runtimeRoot, `${game}.html`), "utf8");
    assertRuntimeDataShell(shell, game, variant);
  }
  const identity = entry.gameData;
  const dataPath = product.package.dataTarget.slice(1);
  if (!Number.isSafeInteger(identity?.bytes) || identity.bytes <= 0 || !/^[a-f0-9]{64}$/.test(identity.sha256) ||
      identity.path !== dataPath || identity.version !== `sha256-${identity.sha256}`) throw new Error(`${game}: invalid DATA identity`);
  if (!product.musicCapabilities.midi && entry.music?.midi?.supported !== false) {
    throw new Error(`${game}: Site Manifest exposes unsupported MIDI capability`);
  }
  if(game==='th075'){
    for(const page of [entry.runtime,entry.multiplayerRuntime]){
      const path=new URL(page,'https://site.invalid/').pathname.slice(1);
      if(!/th075Resources\s*:\s*1/.test(await readFile(resolve(root,dirname(path),'shell.mjs'),'utf8')))throw Error('th075: Runtime cannot read independent resources');
    }
  }
  if (resourceMode === RESOURCE_MODE_HOSTED && !games.shared.gameDataImportOnly && !productRequiresImport(game)) {
    const descriptor = product.dataProvider === 'original-files' ? JSON.parse(await readFile(resolve(root, entry.package.descriptor), 'utf8')) : null;
    const bytes = await readFile(descriptor ? resolve(root, descriptor.files[descriptor.runtimeRequirement.dataFile].source) : resolve(root, "games", game, dataPath));
    if (bytes.length !== identity.bytes || createHash("sha256").update(bytes).digest("hex") !== identity.sha256) throw new Error(`${game}: DATA identity mismatch`);
  } else if (resourceMode === RESOURCE_MODE_IMPORT || productRequiresImport(game)) {
    const requiredShared = entry.offlineCompatibility?.requiredShared;
    const expectedShared = PRODUCT_GAMES[game].requiredShared || [];
    if (entry.offlineCompatibility?.runtimeCompatibility?.dataLayout !== identity.layout ||
        !Array.isArray(requiredShared) || requiredShared.length !== expectedShared.length ||
        expectedShared.some(target => !requiredShared.includes(target))) {
      throw new Error(`${game}: invalid import-only compatibility`);
    }
    for (const pack of Object.values(entry.music || {})) {
      if (pack?.base != null) throw new Error(`${game}: import manifest must not expose a music base URL`);
    }
  }
}
const siteLanguagePacks = new Map();
if (resourceMode === RESOURCE_MODE_HOSTED) {
  for (const key of ["vanillaFont", "unicodeFont"]) {
    if (typeof games.shared?.[key] !== "string" || !games.shared[key].includes("?v=")) throw new Error(`versioned shared ${key} missing`);
    await stat(resolve(root, games.shared[key].split("?")[0]));
  }
} else if (resourceMode === RESOURCE_MODE_IMPORT) {
  if (games.shared?.vanillaFont != null || games.shared?.unicodeFont != null) throw new Error(`${resourceMode} manifest must not expose runtime font URLs`);
  const updates = deployment.runtimeUpdates || [];
  if (!Array.isArray(updates)) throw new Error("invalid runtime update declarations");
  const publishedPayloads = [...inventoryPaths].filter(path => path.startsWith("games/") || path.startsWith("shared/"));
  if (updates.length || publishedPayloads.length || Object.keys(releaseCatalog.games).length) {
    throw new Error("import deployment must not publish game/shared payloads, Runtime updates, or releases");
  }
} else {
  if (games.shared?.vanillaFont != null || games.shared?.unicodeFont != null) {
    throw new Error("external manifest must not expose direct runtime font URLs");
  }
  const publishedPayloads = [...inventoryPaths].filter(path => path.startsWith("games/") || path.startsWith("shared/"));
  for (const language of games.games.th075?.languages || []) {
    const pack = language.pack;
    const url = new URL(pack?.url || "", "https://eagler.invalid/");
    const path = url.pathname.slice(1);
    if (url.origin === "https://eagler.invalid" && /^games\/th075\/language\/[A-Za-z0-9_-]+\.zip$/.test(path)) {
      const owned = deployment.files.find(file => file.path === path);
      if (owned) {
        if (owned.bytes !== pack.bytes || owned.sha256 !== pack.sha256) throw new Error("site language pack inventory mismatch");
        siteLanguagePacks.set(path, {...pack, fileId: `language:${language.id}`});
      }
    }
  }
  if (publishedPayloads.some(path => !siteLanguagePacks.has(path))) throw new Error("external deployment must not bundle game/shared payloads");
  if (Object.keys(releaseCatalog.games).sort().join(",") !== [...downloadableGames].sort().join(",")) {
    throw new Error("external deployment must publish every selected Package Descriptor");
  }
}
const fallback = games.shared?.gameDataFallback;
if (!fallback && resourceMode !== RESOURCE_MODE_IMPORT) {
  console.warn("OPERATOR WARNING: Site Manifest has no gameDataFallback; configure the fallback download link before publication.");
}
if (fallback != null && (typeof fallback !== "object" || typeof fallback.url !== "string" || !/^https:\/\//.test(fallback.url) ||
    (fallback.hint != null && typeof fallback.hint !== "string"))) {
  throw new Error("invalid optional gameDataFallback in server package");
}
const netplayRelay = games.shared?.netplayRelay;
if (netplayRelay != null) {
  let relay;
  try { relay = new URL(netplayRelay); }
  catch { throw new Error("invalid optional netplayRelay in server package"); }
  if (!/^wss?:$/.test(relay.protocol)) throw new Error("invalid optional netplayRelay in server package");
}
const sharedFontMounts = resourceMode === RESOURCE_MODE_HOSTED
  ? [games.shared.vanillaFont, games.shared.unicodeFont]
    .map(value => `/${basename(new URL(value, "https://eagler.invalid/").pathname)}`)
  : [];
if (!verifiedBase) await assertReactFrontendSyntax(reactFrontend, sharedFontMounts);
for (const game of preloadGames) {
  const product = PRODUCT_GAMES[game];
  const dataFileId = product.package.dataFileId;
  const dataTarget = product.package.dataTarget;
  const dataPath = dataTarget.slice(1);
  const entry = games.games?.[game];
  if (resourceMode === RESOURCE_MODE_IMPORT) {
    if (!entry?.music?.midi || typeof entry.runtime !== "string" || !versionedRuntime(entry.runtime)) {
      throw new Error(`invalid ${resourceMode} game entry: ${game}`);
    }
    if (typeof entry.gameData?.version !== "string" || !/^sha256-[a-f0-9]{64}$/i.test(entry.gameData.version) ||
        typeof entry.gameData?.layout !== "string" || !/^sha256-[a-f0-9]{64}$/i.test(entry.gameData.layout) ||
        entry.gameData?.path !== dataPath || !Number.isInteger(entry.gameData?.bytes) || entry.gameData.bytes <= 0 ||
        !/^[a-f0-9]{64}$/i.test(entry.gameData?.sha256 || "")) {
      throw new Error(`invalid ${resourceMode} game data identity: ${game}`);
    }
    const compatibility = entry.offlineCompatibility;
    if (compatibility?.schema !== "eagler-touhou/offline-game-pack/1" ||
        compatibility.runtimeCompatibility?.protocol !== games.protocol ||
        compatibility.runtimeCompatibility?.dataLayout !== entry.gameData.layout ||
        compatibility.runtimeCompatibility?.versionSource !== "offline-pack" ||
        !Array.isArray(compatibility.requiredShared) ||
        !["/msgothic.ttc", "/unifont.otf"].every(target => compatibility.requiredShared.includes(target)) ||
        compatibility.languages?.source !== "offline-pack" ||
        !Array.isArray(compatibility.languages?.baseline) || !compatibility.languages.baseline.includes("ja")) {
      throw new Error(`invalid ${resourceMode} offline compatibility metadata: ${game}`);
    }
    for (const pack of Object.values(entry.music || {})) {
      if (pack?.base != null) throw new Error(`${resourceMode} manifest must not expose music base URL: ${game}`);
    }
    if (!Array.isArray(entry.languageOptions) || !entry.languageOptions.some(language => language?.id === "ja" && language.pack == null)) {
      throw new Error(`missing ${game.toUpperCase()} ${resourceMode} language baseline`);
    }
    if (typeof entry.features?.thprac !== "boolean") throw new Error(`missing ${game.toUpperCase()} thprac capability`);
    continue;
  }
  if (resourceMode === RESOURCE_MODE_EXTERNAL) continue;
  if (!entry?.music?.midi || typeof entry.runtime !== "string" || !versionedRuntime(entry.runtime)) throw new Error(`invalid game entry: ${game}`);
  const runtimeVersion = new URL(entry.runtime, "https://eagler.invalid/").searchParams.get("v");
  const runtimeHtml = await readFile(programPath(entry, `${game}.html`), "utf8");
  const runtimeScript = await readFile(programPath(entry, `${game}.js`), "utf8");
  const runtimeData = games.shared.gameDataImportOnly ? null : await readFile(resolve(root, "games", game, dataPath));
  const dataSha256 = runtimeData ? createHash("sha256").update(runtimeData).digest("hex") : entry.gameData.sha256;
  const runtimeLayout = extractGameDataLayout(runtimeScript, game);
  if (!runtimeHtml.includes("invalid shared resource")) throw new Error(`runtime shared resource validation missing: ${game}`);
  for (const mount of sharedFontMounts) {
    if (!runtimeHtml.includes(`"${mount}"`) && !runtimeHtml.includes(`'${mount}'`)) {
      throw new Error(`runtime shared font mount mismatch: ${game} -> ${mount}`);
    }
  }
  const versionedScript = new RegExp(`<script\\b[^>]*\\bsrc=["']?${game}\\.js\\?v=${runtimeVersion}(?:["'\\s>])`, "i");
  if (!games.shared.runtimeManifest && (!runtimeVersion || !versionedScript.test(runtimeHtml))) throw new Error(`unversioned runtime script: ${game}`);
  if (entry.gameData?.path !== dataPath || runtimeData && entry.gameData?.bytes !== runtimeData.length ||
      String(entry.gameData?.sha256 || "").toLowerCase() !== dataSha256 || entry.gameData?.version !== `sha256-${dataSha256}` ||
      entry.gameData?.layout !== runtimeLayout.layout || entry.gameData?.bytes !== runtimeLayout.bytes) {
    throw new Error(`gameData identity mismatch: ${game}`);
  }
  for (const extension of ["html", "js", "wasm"]) {
    await stat(programPath(entry, `${game}.${extension}`));
  }
  if (!games.shared.gameDataImportOnly) await stat(resolve(root, "games", game, dataPath));
  for (const [mode, pack] of Object.entries(entry.music)) {
    if (!Array.isArray(pack.files)) throw new Error(`invalid ${game}/${mode} pack`);
    if (mode !== "midi" && (typeof pack.version !== "string" || pack.version.length < 8)) throw new Error(`unversioned ${game}/${mode} pack`);
    const musicIdentities = [];
    for (const file of pack.files) {
      const path = resolve(root, pack.base, file);
      const bytes = await readFile(path);
      musicIdentities.push({ bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") });
    }
    if (mode === "ogg") {
      if (!Array.isArray(pack.sizes) || !Array.isArray(pack.sha256) || pack.sizes.length !== pack.files.length || pack.sha256.length !== pack.files.length) {
        throw new Error(`invalid ${game}/ogg content identity`);
      }
      for (let i = 0; i < pack.files.length; i++) {
        if (pack.sizes[i] !== musicIdentities[i].bytes || String(pack.sha256[i]).toLowerCase() !== musicIdentities[i].sha256) {
          throw new Error(`${game}/ogg identity mismatch: ${pack.files[i]}`);
        }
      }
      const setHash = createHash("sha256")
        .update(JSON.stringify(pack.files.map((file, index) => [file, pack.sizes[index], pack.sha256[index]])))
        .digest("hex");
      if (pack.version !== `sha256-${setHash}`) throw new Error(`${game}/ogg set version mismatch`);
    }
  }
  if (entry.languages) {
    if (!Array.isArray(entry.languages)) throw new Error(`invalid ${game.toUpperCase()} language catalog`);
    for (const language of entry.languages) {
      if (typeof language?.id !== "string" || !language.pack?.url || !/^[a-f0-9]{16,64}$/i.test(language.pack.sha256 || "") ||
          !Number.isInteger(language.pack.bytes) || typeof language.pack.runtimeVersion !== "string") {
        throw new Error(`invalid ${game.toUpperCase()} language pack: ${language?.id}`);
      }
      const url = new URL(language.pack.url, "https://eagler.invalid/");
      const path = url.pathname.slice("/".length);
      const entryInfo = deployment.files.find(item => item.path === path);
      if (!entryInfo || entryInfo.bytes !== language.pack.bytes || entryInfo.sha256 !== language.pack.sha256) {
        throw new Error(`${game.toUpperCase()} language pack inventory mismatch: ${language.id}`);
      }
    }
  }
  if (!Array.isArray(entry.languageOptions) || entry.languageOptions.length === 0) throw new Error(`missing ${game.toUpperCase()} selectable language list`);
  const selectableIds = new Set();
  for (const language of entry.languageOptions) {
    if (typeof language?.id !== "string" || selectableIds.has(language.id)) throw new Error(`invalid ${game.toUpperCase()} selectable language: ${language?.id}`);
    selectableIds.add(language.id);
    if (language.id === "ja") {
      if (language.pack != null) throw new Error(`${game.toUpperCase()} built-in Japanese must not have a download pack`);
      continue;
    }
    const packaged = entry.languages?.find(item => item.id === language.id);
    if (!packaged || packaged.pack?.sha256 !== language.pack?.sha256) throw new Error(`${game.toUpperCase()} selectable language was not packaged: ${language.id}`);
  }
  if (typeof entry.features?.thprac !== "boolean") throw new Error(`missing ${game.toUpperCase()} thprac capability`);

  const published = releaseCatalog.games?.[game];
  if (!published || typeof published.revision !== "string" || typeof published.descriptor !== "string") {
    throw new Error(`missing ${game.toUpperCase()} Release Catalog entry`);
  }
  if (!entry.package || entry.package.revision !== published.revision || entry.package.descriptor !== published.descriptor) {
    throw new Error(`${game.toUpperCase()} legacy Package pointer diverges from Release Catalog`);
  }
  const descriptorHref = releaseCatalogEntryUrl(`https://eagler.invalid/${RELEASE_CATALOG_FILE}`, releaseCatalog, game);
  const descriptorUrl = new URL(descriptorHref);
  const descriptorPath = descriptorUrl.pathname.slice(1);
  const descriptor = JSON.parse(await readFile(resolve(root, descriptorPath), "utf8"));
  validatePackageDescriptor(descriptor);
  if (descriptor.game !== game || descriptor.revision !== published.revision) {
    throw new Error(`${game.toUpperCase()} Package Descriptor identity mismatch`);
  }
  const calculatedPackageRevision = createHash("sha256")
    .update(canonicalPackagePayload(descriptor)).digest("hex").slice(0, 16);
  if (descriptor.revision !== calculatedPackageRevision) {
    throw new Error(`${game.toUpperCase()} Package revision does not identify its descriptor`);
  }
  if (descriptor.runtimeRequirement?.dataFile !== dataFileId || descriptor.files?.[dataFileId]?.target !== dataTarget ||
      !descriptor.base?.files?.includes(dataFileId)) {
    throw new Error(`${game.toUpperCase()} Package DATA ownership does not match product declaration`);
  }
  for (const [fileId, file] of Object.entries(descriptor.files)) {
    if (await omittedData(descriptor,fileId)) continue;
    const path = resolve(root, file.source);
    const bytes = await readFile(path);
    const revision = createHash("sha256").update(bytes).digest("hex").slice(0, 16);
    if (file.bytes != null && file.bytes !== bytes.length) throw new Error(`${game.toUpperCase()} Package byte mismatch: ${fileId}`);
    if (file.revision !== revision) throw new Error(`${game.toUpperCase()} Package file revision mismatch: ${fileId}`);
  }
}

if (resourceMode === RESOURCE_MODE_EXTERNAL) {
  for (const game of downloadableGames) {
    const entry = games.games[game];
    const published = releaseCatalog.games[game];
    if (!published || !entry.package || entry.package.revision !== published.revision ||
        entry.package.descriptor !== published.descriptor) {
      throw new Error(`${game}: external Package pointer diverges from Release Catalog`);
    }
    const descriptorPath = new URL(releaseCatalogEntryUrl(
      `https://eagler.invalid/${RELEASE_CATALOG_FILE}`, releaseCatalog, game)).pathname.slice(1);
    const descriptor = validatePackageDescriptor(JSON.parse(await readFile(resolve(root, descriptorPath), "utf8")));
    const revision = createHash("sha256").update(canonicalPackagePayload(descriptor)).digest("hex").slice(0, 16);
    if (descriptor.game !== game || descriptor.revision !== published.revision || descriptor.revision !== revision) {
      throw new Error(`${game}: external Package Descriptor identity mismatch`);
    }
    assertLanguagePublicationConsistency(game, entry, descriptor);
    for (const [fileId, file] of Object.entries(descriptor.files)) {
      if (isSiteOwnedSharedFont(file, deployment.files.find(item => item.path === file.source), PRODUCT_GAMES[game].requiredShared)) continue;
      if (!/^(?:games|shared)\//.test(file.source)) {
        throw new Error(`${game}: external Package source is outside redirect-owned routes: ${fileId}`);
      }
      if (inventoryPaths.has(file.source)) {
        const localLanguage = siteLanguagePacks.get(file.source);
        if (game !== "th075" || localLanguage?.fileId !== fileId || localLanguage.bytes !== file.bytes ||
            localLanguage.sha256.slice(0, 16) !== file.revision) throw new Error(`${game}: external payload was bundled: ${fileId}`);
      }
      if (!Number.isSafeInteger(file.bytes) || file.bytes <= 0 || !/^[a-f0-9]{16}$/i.test(file.revision || "")) {
        throw new Error(`${game}: invalid external Package file identity: ${fileId}`);
      }
    }
  }
}

if (resourceMode === RESOURCE_MODE_HOSTED) {
  for (const game of downloadableGames.filter(id => PRODUCT_GAMES[id].runtimeFileLayout === "directory")) {
    const product = PRODUCT_GAMES[game];
    const entry = games.games[game];
    const dataFileId = product.package.dataFileId;
    const dataTarget = product.package.dataTarget;
    const oggPack = entry.music?.ogg;
    if (oggPack) {
      if (oggPack.mount !== product.package.musicMounts.ogg || !Array.isArray(oggPack.files) ||
          !Array.isArray(oggPack.sizes) || !Array.isArray(oggPack.sha256) ||
          oggPack.sizes.length !== oggPack.files.length || oggPack.sha256.length !== oggPack.files.length ||
          typeof oggPack.base !== "string" || !oggPack.base) {
        throw new Error(`${game}: invalid hosted OGG content identity`);
      }
      const oggSet = [];
      for (let index = 0; index < oggPack.files.length; index++) {
        const file = oggPack.files[index];
        const bytes = await readFile(resolve(root, oggPack.base, file));
        const sha256 = createHash("sha256").update(bytes).digest("hex");
        if (oggPack.sizes[index] !== bytes.length || String(oggPack.sha256[index]).toLowerCase() !== sha256) {
          throw new Error(`${game}: hosted OGG identity mismatch: ${file}`);
        }
        oggSet.push([file, bytes.length, sha256]);
      }
      const oggSetHash = createHash("sha256").update(JSON.stringify(oggSet)).digest("hex");
      if (oggPack.version !== `sha256-${oggSetHash}`) throw new Error(`${game}: hosted OGG set version mismatch`);
    }

    if (!Array.isArray(entry.languageOptions) ||
        !entry.languageOptions.some(language => language?.id === "ja" && language.pack == null)) {
      throw new Error(`${game}: missing hosted Japanese language baseline`);
    }
    for (const [feature, enabled] of Object.entries(entry.features || {})) {
      if (enabled === true && PRODUCT_GAMES[game].features[feature] !== true) {
        throw new Error(`${game}: Host enables unsupported product feature ${feature}`);
      }
    }

    const published = releaseCatalog.games?.[game];
    if (!published || entry.package?.revision !== published.revision || entry.package?.descriptor !== published.descriptor) {
      throw new Error(`${game}: Release Catalog / Package pointer mismatch`);
    }
    const descriptorHref = releaseCatalogEntryUrl(`https://eagler.invalid/${RELEASE_CATALOG_FILE}`, releaseCatalog, game);
    const descriptorPath = new URL(descriptorHref).pathname.slice(1);
    const descriptor = validatePackageDescriptor(JSON.parse(await readFile(resolve(root, descriptorPath), "utf8")));
    const calculatedRevision = createHash("sha256").update(canonicalPackagePayload(descriptor)).digest("hex").slice(0, 16);
    if (descriptor.game !== game || descriptor.revision !== published.revision || descriptor.revision !== calculatedRevision) {
      throw new Error(`${game}: Package Descriptor identity mismatch`);
    }
    const descriptorOggFiles = descriptor.components?.ogg?.files;
    const oggOwnershipValid = games.shared.gameDataImportOnly || (oggPack
      ? Array.isArray(descriptorOggFiles) && descriptorOggFiles.length === oggPack.files.length
      : descriptorOggFiles === undefined);
    const requiredSharedTargets = new Set(product.requiredShared || []);
    const baseTargets = new Set((descriptor.base?.files || []).map(fileId => descriptor.files?.[fileId]?.target));
    if (descriptor.runtimeRequirement?.dataFile !== dataFileId || descriptor.files?.[dataFileId]?.target !== dataTarget ||
        !descriptor.base?.files?.includes(dataFileId) || [...requiredSharedTargets].some(target => !baseTargets.has(target)) ||
        !oggOwnershipValid) {
      throw new Error(`${game}: Package Descriptor base/OGG ownership mismatch`);
    }
    if(game==='th075'){
      if(descriptor.runtimeRequirement.th075Resources!==1)throw Error('th075: independent resource Package is required');
      if(!games.shared.gameDataImportOnly){
        const index=validateResourceIndex(JSON.parse(await readFile(resolve(root,descriptor.files[dataFileId].source),'utf8')));
        for(const file of index.files){
          const declaration=Object.values(descriptor.files).find(row=>row.target===file.path);
          if(!declaration||declaration.sha256!==file.sha256||declaration.bytes!==file.bytes)throw Error('th075: Package and index differ');
        }
      }
    }
    for (const [fileId, file] of Object.entries(descriptor.files)) {
      if (await omittedData(descriptor,fileId)) continue;
      const bytes = await readFile(resolve(root, file.source));
      const revision = createHash("sha256").update(bytes).digest("hex").slice(0, 16);
      if (file.bytes != null && file.bytes !== bytes.length) throw new Error(`${game}: Package byte mismatch: ${fileId}`);
      if (file.revision !== revision) throw new Error(`${game}: Package file revision mismatch: ${fileId}`);
    }
  }
}
console.log(JSON.stringify({ valid: true, resourceMode, files: deployment.files.length, music: deployment.music }));
