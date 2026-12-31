#!/usr/bin/env node
import {reactAppShellMatchesSite} from '../lib/react-app-shell-deployment.mjs';
import {assertReactFrontendEnvironment} from '../compat/frontend-environment.mjs';
assertReactFrontendEnvironment();
import {writeLegacySiteManifestAlias} from '../compat/site-manifest.mjs';
import { HOST_RUNTIME_FEATURE_IDS, PRODUCT_GAMES } from "../lib/contracts/product-catalog.mjs";
import { PRODUCT_CONTENT } from "../lib/content-definition.mjs";
import { addPublishedTh128Languages, createImportOnlyGameEntry, publishedTh13Languages, publishedTh16Languages } from "../lib/publication-host-seed.mjs";
import { createHash, randomUUID } from "node:crypto";
import { constants as fsConstants } from "node:fs";
import { copyFile, cp, lstat, mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { frontendReuseIdentities, assertReactFrontendGameCoverage, reactFrontendArtifactDirectory, readReactFrontendArtifact } from "../lib/react-frontend-artifact.mjs";
import { resolveRuntimeGenerationWorkerSource } from "../lib/contracts-build.mjs";
import { run } from "../host/lib/process.mjs";
import { isDeepStrictEqual } from "node:util";
import { sourceIdentity, verifyReleaseManifestDeclaration, writeReleaseManifest } from "../lib/release-manifest.mjs";
import { normalizeSiteUrl, writeSiteMetadata } from "../lib/site-metadata.mjs";
import { PRIVATE_FRONTEND_ASSETS, privateFrontendAssetSource } from "../lib/private-frontend-assets.mjs";
import { writeAppShellRetirementWorker } from "../lib/app-shell-retirement.mjs";
import { createFileIdentityReader } from "../lib/file-identity.mjs";

// Windows scanners can briefly hold a freshly verified directory open. Retry
// only those transient sharing failures; every other failure retains rollback.
async function renamePublicationDirectory(source, target) {
  for (let attempt = 0; ; attempt++) {
    try {return await rename(source, target);}
    catch (error) {
      if (process.platform !== "win32" || !["EPERM", "EBUSY"].includes(error.code) || attempt >= 20) throw error;
      await new Promise(resolveWait => setTimeout(resolveWait, 100 * Math.min(attempt + 1, 5)));
    }
  }
}

const project = resolve(fileURLToPath(new URL("..", import.meta.url)));
const values = process.argv.slice(2);
const refreshFrontend = values.includes("--frontend");
const verifiedBaseOption = values.find(value => value.startsWith("--verified-base="));
const enableAppShell = values.includes("--enable-app-shell");
const siteUrlOption = values.find(value => value.startsWith("--site-url="));
const artworkOption = values.find(value => value.startsWith("--artwork-dir="));
const sharedOption = values.find(value => value.startsWith("--shared-overrides="));
const runtimeOption = values.find(value => value.startsWith("--runtime-release="));
const resourcesOption = values.find(value => value.startsWith("--game-resources="));
const externalInventoryOption = values.find(value => value.startsWith("--external-resource-inventory="));
const publishTh128Languages = values.includes("--publish-th128-languages");
const th128LanguagePacksOption = values.find(value => value.startsWith("--th128-language-packs="));
const th128OriginalPackage = values.find(value => value.startsWith("--th128-original-package="));
const rootValue = values.find(value => !value.startsWith("--"));
if (!rootValue || values.some(value => value !== rootValue && value !== "--frontend" && value !== "--enable-app-shell" &&
    value !== "--publish-th128-languages" &&
    ![siteUrlOption, artworkOption, sharedOption, runtimeOption, resourcesOption, externalInventoryOption, verifiedBaseOption, th128LanguagePacksOption, th128OriginalPackage].includes(value))) {
  throw new Error("usage: node scripts/refresh-deployment-app-shell.mjs <deployment-root> [--frontend] [--enable-app-shell] [--site-url=https://example.com/] [--artwork-dir=<path>] [--shared-overrides=<json>] [--runtime-release=<path>] [--game-resources=<path>] [--external-resource-inventory=<json>] [--publish-th128-languages] [--th128-language-packs=<json>] [--th128-original-package=<json>]");
}
if (enableAppShell && (!refreshFrontend || !siteUrlOption)) throw new Error("--enable-app-shell requires --frontend and an explicit --site-url");
const root = resolve(rootValue);
const artworkRoot = artworkOption ? resolve(artworkOption.slice("--artwork-dir=".length)) : null;
if (artworkRoot && !refreshFrontend) throw new Error("--artwork-dir requires --frontend");
if (runtimeOption && !refreshFrontend) throw new Error("--runtime-release requires --frontend");
if (resourcesOption && !runtimeOption) throw new Error("--game-resources requires --runtime-release");

const deploymentBytes = await readFile(resolve(root, "deployment.json"));
const deployment = JSON.parse(deploymentBytes);
if (deployment.format !== "eagler-touhou-deployment/1" || !Array.isArray(deployment.files)) {
  throw new Error("invalid deployment manifest");
}
const reactTarget = deployment.frontend?.kind === "react";
if (!reactTarget) throw new Error("Retired UI deployments require fresh React packaging; in-place old UI refresh is unavailable");
const { freezeHostRuntimes, publishRuntimeManifest, readRuntimeManifest, verifyRuntimePublication, verifyRuntimeGenerationDirectory, writeRuntimeGeneration } = await import("../lib/runtime-generations.mjs");
const { buildAppShell } = await import("../lib/app-shell-build.mjs");
const { runtimeAppShellPaths } = await import("../lib/app-shell-validation.mjs");
const { hostArtworkFiles } = await import("../lib/host-artwork.mjs");
const { RUNTIME_GENERATION_FILE, RUNTIME_MANIFEST_FILE, parseRuntimeGenerationPath } = await import("../lib/contracts/runtime-generations.mjs");
const { SITE_MANIFEST_FILE, isLegacyTh13Publication, validateSiteManifest } = await import("../lib/contracts/site-manifest.mjs");
let hostManifest = validateSiteManifest(JSON.parse(await readFile(resolve(root, SITE_MANIFEST_FILE), "utf8")));
const reuseRuntime = Boolean(verifiedBaseOption);
if (reuseRuntime && (!refreshFrontend || runtimeOption || resourcesOption || artworkOption || externalInventoryOption || hostManifest.shared.resourceMode !== "external")) {
  throw new Error("Verified base reuse requires a frontend-only External publication");
}
const siteUrl = normalizeSiteUrl(siteUrlOption?.slice("--site-url=".length) || deployment.siteUrl);
let previousArtifact = null, selectedArtifact = null, frontend = null;
if (reactTarget) {
  previousArtifact = await readReactFrontendArtifact({directory: root,
    verifyBrowserModules: !reuseRuntime,
    metadata: deployment.frontend.validationMetadata, expectedMountPath: deployment.frontend.mountPath,
    publicationFiles: deployment.files.map(item => item.path)});
  if ((previousArtifact.appShell === null) !== (deployment.appShell === null)) throw new Error("React deployment App Shell permission does not match its artifact");
  selectedArtifact = refreshFrontend ? await readReactFrontendArtifact({
    verifyBrowserModules: !reuseRuntime,
    directory: reactFrontendArtifactDirectory({project}), expectedMountPath: previousArtifact.mountPath,
  }) : previousArtifact;
  assertReactFrontendGameCoverage(selectedArtifact, Object.keys(hostManifest.games));
  if (enableAppShell && (previousArtifact.appShell !== null || selectedArtifact.appShell === null)) throw new Error("--enable-app-shell requires a disabled deployment and an enabled selected artifact");
  if (!enableAppShell && !isDeepStrictEqual(selectedArtifact.appShell, previousArtifact.appShell)) {
    throw new Error("React refresh must preserve the deployment's App Shell permission and isolated origin/mount");
  }
  const selectedSite = siteUrl ? new URL(siteUrl) : null;
  if (selectedSite && selectedSite.pathname !== selectedArtifact.mountPath) throw new Error("site URL does not match the React frontend artifact mount");
  if (!reactAppShellMatchesSite(selectedArtifact.appShell, selectedSite)) throw new Error("React refresh site URL must match the exact isolated origin and mount");
  if (!refreshFrontend && !sharedOption && siteUrl !== normalizeSiteUrl(deployment.siteUrl)) {
    throw new Error("React site URL changes require --frontend or explicit site-local overrides");
  }
  if (!(await lstat(root)).isDirectory()) throw new Error("React refresh requires an ordinary preparation directory, not a live publication symlink");
}

// Same sibling staging and mkdir-lock patterns as the existing publication
// tools. The target stays untouched until the candidate passes its verifier.
const token = randomUUID();
const candidate = reactTarget ? resolve(dirname(root), `.${basename(root)}.refresh-candidate-${token}`) : null;
const backup = reactTarget ? resolve(dirname(root), `.${basename(root)}.refresh-previous-${token}`) : null;
const lock = reactTarget ? resolve(dirname(root), `.${basename(root)}.refresh-lock`) : null;
const appRoot = candidate || root;
const swPath = resolve(appRoot, "app-shell-sw.js");
const deploymentPath = resolve(appRoot, "deployment.json");
const hostManifestPath = resolve(appRoot, SITE_MANIFEST_FILE);
let originalFiles = null, selectedFiles = null, previousRelease = null, ownsLock = false;
const externalPayloads = new Set();
let fileIdentity = createFileIdentityReader();
const runtimeManifest = await readRuntimeManifest(root, {optional: true});
const retainedGenerations = runtimeManifest && new Set(runtimeManifest.groups.flatMap(group =>
  [group.current, ...group.previous].map(generation => group.root + generation.generation)));
function retainedPath(path) {
  const parsed = parseRuntimeGenerationPath(path);
  return !retainedGenerations || !parsed || retainedGenerations.has(parsed.root + parsed.generation);
}

async function inventoryTree(directory, {sidecars = false, retainedOnly = resolve(directory) === root} = {}, prefix = "", files = []) {
  for (const item of await readdir(directory, {withFileTypes: true})) {
    if (item.name === ".tmp") {
      if (reactTarget && !item.isDirectory()) throw new Error(`React refresh temporary path must be an ordinary directory: ${prefix}.tmp`);
      continue;
    }
    const path = prefix + item.name;
    if (retainedOnly && !retainedPath(item.isDirectory() ? `${path}/${RUNTIME_GENERATION_FILE}` : path)) {
      if (item.isDirectory()) {
        const archive = resolve(directory, item.name);
        let descriptor;
        try {descriptor = JSON.parse(await readFile(resolve(archive, RUNTIME_GENERATION_FILE), "utf8"));}
        catch (error) {
          // File-based cleanup of older publications can leave empty folders.
          // Only an entirely empty, unreferenced tree can omit its descriptor.
          if (error.code !== "ENOENT" || (await readdir(archive, {recursive: true, withFileTypes: true}))
            .some(entry => !entry.isDirectory())) throw error;
          continue;
        }
        if (descriptor.generation !== item.name) throw new Error(`Runtime archive directory identity mismatch: ${path}`);
      }
      continue;
    }
    if (item.isDirectory()) await inventoryTree(resolve(directory, item.name), {sidecars, retainedOnly}, path + "/", files);
    else if (sidecars || !["deployment.json", "release-manifest.json", "checksums.txt"].includes(path)) {
      if (!item.isFile()) throw new Error(`Non-file in publication: ${path}`);
      files.push({path, ...await fileIdentity(resolve(directory, item.name))});
    }
  }
  return prefix ? files : files.sort((a, b) => a.path.localeCompare(b.path, "en"));
}
async function artifactIdentities(artifact) {
  const files = [];
  for (const path of artifact.packageFiles) files.push({path, ...await fileIdentity(artifact.resolveSource(path))});
  return files;
}

try {
let externalInventory;
if (reactTarget) {
  await mkdir(lock); ownsLock = true;
  if (!(await readFile(resolve(root, "deployment.json"))).equals(deploymentBytes)) throw new Error("deployment changed while preparing refresh");
  previousRelease = await verifyReleaseManifestDeclaration(root);
  if (reuseRuntime) {
    if (previousRelease.releaseId !== verifiedBaseOption.slice("--verified-base=".length) || !runtimeManifest) throw new Error("Verified publication base mismatch");
    const verifiedIdentities = frontendReuseIdentities(previousRelease, [previousArtifact, selectedArtifact], [root, appRoot]);
    fileIdentity = createFileIdentityReader({verifiedIdentities});
  }
  if (!isDeepStrictEqual(previousRelease.parameters?.frontend, {kind: "react", mountPath: previousArtifact.mountPath})) {
    throw new Error("deployment frontend does not match Release Manifest provenance");
  }
  originalFiles = await inventoryTree(root, {sidecars: true});
  const observed = new Map(originalFiles.map(item => [item.path, item]));
  const declared = new Set(previousRelease.files.map(item => item.path));
  // The existing publisher may have added retained immutable generations and
  // rewritten only the Runtime pointer. Every other previously owned file is
  // still required to match its release identity; arbitrary edits are not a
  // license to regenerate their hashes.
  for (const item of previousRelease.files) {
    if (!retainedPath(item.path)) continue;
    if ((reuseRuntime || item.path !== RUNTIME_MANIFEST_FILE) && !isDeepStrictEqual(observed.get(item.path), item)) {
      throw new Error(`refresh source file differs from Release Manifest: ${item.path}`);
    }
  }
  await verifyRuntimePublication(root, hostManifest, {verifyGenerations: !reuseRuntime});
  const checked = new Set();
  for (const item of originalFiles) {
    if (declared.has(item.path) || ["deployment.json", "release-manifest.json", "checksums.txt"].includes(item.path)) continue;
    const parsed = parseRuntimeGenerationPath(item.path);
    if (!parsed) throw new Error(`unowned refresh source file: ${item.path}`);
    const generation = parsed.root + parsed.generation;
    if (!checked.has(generation)) {
      const descriptor = JSON.parse(await readFile(resolve(root, generation, RUNTIME_GENERATION_FILE), "utf8"));
      if (descriptor.generation !== parsed.generation) throw new Error(`Runtime archive directory identity mismatch: ${generation}`);
      await verifyRuntimeGenerationDirectory(root, parsed.root, descriptor);
      checked.add(generation);
    }
  }
  if (refreshFrontend) selectedFiles = await artifactIdentities(selectedArtifact);
  if (externalInventoryOption) {
    if (hostManifest.shared.resourceMode !== "external") throw new Error("Resource inventory requires an External site");
    const file = resolve(externalInventoryOption.slice("--external-resource-inventory=".length));
    externalInventory = JSON.parse(await readFile(file, "utf8"));
    for (const { path, bytes, sha256 } of originalFiles) {
      if (!/^(?:games|shared|language|language-updates)\//.test(path)) continue;
      const external = externalInventory["/" + path];
      if (external?.bytes !== bytes || external.sha256 !== sha256) throw new Error(`No matching download node file for ${path}`);
      externalPayloads.add(resolve(root, path));
    }
  }
  await cp(root, candidate, {recursive: true, dereference: false, errorOnExist: true, force: false,
    mode: fsConstants.COPYFILE_FICLONE,
    filter: source => basename(source) !== ".tmp" && !externalPayloads.has(source) &&
      retainedPath(relative(root, source).replaceAll("\\", "/") + `/${RUNTIME_GENERATION_FILE}`) &&
      retainedPath(relative(root, source).replaceAll("\\", "/"))});
  await mkdir(resolve(candidate, ".tmp"));
}

if (sharedOption) {
  const overrides = JSON.parse(await readFile(resolve(sharedOption.slice("--shared-overrides=".length)), "utf8"));
  const allowed = new Set(["netplayRelay", "netplayRelayFallbacks", "netplayTelemetry", "testBuild"]);
  if (!overrides || typeof overrides !== "object" || Array.isArray(overrides) ||
      Object.keys(overrides).some(key => !allowed.has(key) || overrides[key] === undefined)) {
    throw new Error("Invalid site-local Runtime publication overrides");
  }
  for (const [key, value] of Object.entries(overrides)) {
    if (value === null) delete hostManifest.shared[key];
    else hostManifest.shared[key] = value;
  }
  hostManifest = validateSiteManifest(hostManifest);
}

const addedArtwork = new Set();
let runtimeUpdate;
if (runtimeOption) {
  const { RUNTIME_RELEASE_SCHEMA, verifyRuntimeRelease } = await import("../lib/runtime-release.mjs");
  const input = resolve(runtimeOption.slice("--runtime-release=".length));
  const manifestBytes = await readFile(resolve(input, "runtime-release.json"));
  const games = Object.keys(JSON.parse(manifestBytes).games ?? {});
  if (!games.length) throw new Error("Runtime update has no games");
  const runtimeRelease = await verifyRuntimeRelease(input, { requiredGames: games });
  if (runtimeRelease.schema !== RUNTIME_RELEASE_SCHEMA) throw new Error("Runtime updates require an immutable generation");
  const {assertTh075ResourceParameters} = await import('../lib/th075-resource-parameters.mjs');
  await assertTh075ResourceParameters({site: appRoot, runtime: input, previous: hostManifest.games.th075,
    next: runtimeRelease.games.th075, resources: resourcesOption?.slice('--game-resources='.length)});
  if (resourcesOption) {
    const { RELEASE_CATALOG_FILE, validateReleaseCatalog } = await import("../lib/contracts/release-catalog.mjs");
    const inventory = externalInventory;
    const resources = resolve(resourcesOption.slice("--game-resources=".length));
    const additions = validateSiteManifest(JSON.parse(await readFile(resolve(resources, SITE_MANIFEST_FILE), "utf8")));
    const catalogPath = resolve(appRoot, RELEASE_CATALOG_FILE);
    const catalog = validateReleaseCatalog(JSON.parse(await readFile(catalogPath, "utf8")));
    if (hostManifest.shared.resourceMode !== "external" || additions.shared.resourceMode !== "hosted") {
      throw new Error("New game resources require Hosted metadata for an External site");
    }
    const {assertOriginalResourceUpdate, originalMigration, sharedFontIds} = await import('../lib/original-resource-update.mjs');
    for (const [game, entry] of Object.entries(additions.games)) {
      if (originalMigration(game) && Object.hasOwn(hostManifest.games,game) && Object.hasOwn(runtimeRelease.games,game)) {
        if (!externalInventoryOption) throw Error('Original resource migration requires verified inventory');
        const previous=hostManifest.games[game];
        const before=JSON.parse(await readFile(resolve(appRoot,previous.package.descriptor),'utf8'));
        const descriptorBytes=await readFile(resolve(resources,entry.package.descriptor));
        const descriptor=JSON.parse(descriptorBytes);
        const sharedFonts=sharedFontIds(game).length ? JSON.parse(await readFile(resolve(appRoot,hostManifest.games.th13.package.descriptor),'utf8')).files : undefined;
        assertOriginalResourceUpdate({game,previous,next:entry,before,descriptor,runtime:runtimeRelease.games[game],inventory,sharedFonts});
        await writeFile(resolve(appRoot,entry.package.descriptor),descriptorBytes);
        hostManifest.games[game]=entry;catalog.games[game]=entry.package;
        continue;
      }
      if (game === "th075" && Object.hasOwn(hostManifest.games, game) && Object.hasOwn(runtimeRelease.games, game)) {
        if (entry.gameData.path === 'th075.resources.json') {
          if (!externalInventoryOption) throw Error('th075: independent resources require verified external inventory');
          const {assertTh075ResourceUpdate} = await import('../lib/th075-resource-parameters.mjs');
          const descriptorBytes = await assertTh075ResourceUpdate({site: appRoot, resources,
            previous: hostManifest.games[game], entry, runtime: runtimeRelease.games[game]});
          const approved = JSON.parse(await readFile(resolve(resources, 'resource-inventory.json'), 'utf8'));
          for (const file of Object.values(JSON.parse(descriptorBytes).files)) {
            if (!isDeepStrictEqual(approved['/' + file.source], inventory['/' + file.source])) {
              throw Error('th075: supplied inventory differs from approved resource inventory');
            }
          }
          await writeFile(resolve(appRoot, entry.package.descriptor), descriptorBytes);
          hostManifest.games[game] = entry;
          catalog.games[game] = entry.package;
          continue;
        }
        const {validatePackageDescriptor} = await import('../package/package-descriptor.mjs');
        const old = hostManifest.games[game];
        const previous = old.th075MultiplayerAssets;
        const next = entry.th075MultiplayerAssets;
        const updatedFields = new Set(['package', 'gameData', 'languages', 'languageOptions', 'th075MultiplayerAssets']);
        const retained = value => Object.fromEntries(Object.entries(value).filter(([key]) => !updatedFields.has(key)));
        if (!previous || !next || !/^assets\/th075mp\/[a-f0-9]{64}\.json$/.test(next.path) ||
            next.path !== `assets/th075mp/${next.sha256}.json` ||
            !isDeepStrictEqual(retained(entry), retained(old)) || !externalInventoryOption ||
            !/^th075-[a-f0-9]{16}\.package\.json$/.test(entry.package?.descriptor ?? '')) {
          throw new Error("th075: resource update requires verified immutable metadata");
        }
        const oldBytes = await readFile(resolve(appRoot, previous.path));
        const nextBytes = await readFile(resolve(resources, next.path));
        const before = JSON.parse(oldBytes);
        const after = JSON.parse(nextBytes);
        const table = JSON.parse(await readFile(resolve(resources, 'data-index.json'), 'utf8'));
        const records = new Map(table.files.map(file => [file.path, file]));
        if (createHash("sha256").update(oldBytes).digest("hex") !== previous.sha256 ||
            createHash("sha256").update(nextBytes).digest("hex") !== next.sha256 ||
            after.gameplayIdentity !== before.gameplayIdentity || table.gameplayIdentity !== after.gameplayIdentity ||
            !isDeepStrictEqual(after.files, before.files.filter(file => file.path !== '/fonts/original-glyphs.bin')) ||
            table.files.some(file => file.path.startsWith('/fonts/')) ||
            after.files.some(file => !file.path.endsWith('.ogg') && (file.path.startsWith('/fonts/') ||
              file.bytes !== records.get(file.path)?.bytes || file.sha256 !== records.get(file.path)?.sha256))) {
          throw new Error("th075: font-file resource index changes gameplay or includes a glyph bank");
        }
        const descriptorBytes = await readFile(resolve(resources, entry.package.descriptor));
        const descriptor = validatePackageDescriptor(JSON.parse(descriptorBytes));
        if (descriptor.game !== game || descriptor.revision !== entry.package.revision ||
            descriptor.runtimeRequirement?.dataLayout !== runtimeRelease.games[game].dataLayout ||
            descriptor.files['shared:unifont.otf']?.target !== '/unifont.otf' ||
            !descriptor.base.files.includes('shared:unifont.otf') ||
            Object.values(descriptor.files).some(file => inventory['/' + file.source]?.bytes !== file.bytes ||
              inventory['/' + file.source]?.sha256 !== file.sha256)) {
          throw new Error('th075: Package resources disagree with the verified external inventory');
        }
        await writeFile(resolve(appRoot, entry.package.descriptor), descriptorBytes);
        await mkdir(dirname(resolve(appRoot, next.path)), {recursive: true});
        await copyFile(resolve(resources, next.path), resolve(appRoot, next.path));
        deployment.files.push({path: next.path, ...await fileIdentity(resolve(appRoot, next.path))});
        hostManifest.games[game] = entry;
        catalog.games[game] = entry.package;
        continue;
      }
      if (Object.hasOwn(hostManifest.games, game)) {
        const {assertPackageIdentityRepair} = await import('../lib/package-identity-repair.mjs');
        const bytes = await assertPackageIdentityRepair({site: appRoot, resources, game,
          previous: hostManifest.games[game], entry});
        await writeFile(resolve(appRoot, entry.package.descriptor), bytes);
        hostManifest.games[game] = entry;
        catalog.games[game] = entry.package;
        continue;
      }
      if (!Object.hasOwn(runtimeRelease.games, game) ||
          entry.package?.descriptor !== `${game}.package.json`) {
        throw new Error(`${game}: expected Hosted metadata for a new Runtime`);
      }
      if (!externalInventoryOption) throw new Error(`${game}: first publication requires verified resource inventory`);
      const {validatePackageDescriptor, canonicalPackagePayload} = await import('../package/package-descriptor.mjs');
      const descriptorBytes = await readFile(resolve(resources, entry.package.descriptor));
      const descriptor = validatePackageDescriptor(JSON.parse(descriptorBytes));
      const product = PRODUCT_GAMES[game];
      const data = descriptor.files[product.package.dataFileId];
      if (descriptor.game !== game || descriptor.revision !== entry.package.revision ||
          descriptor.runtimeRequirement?.protocol !== runtimeRelease.protocol || descriptor.runtimeRequirement?.target !== game ||
          descriptor.revision !== createHash('sha256').update(canonicalPackagePayload(descriptor)).digest('hex').slice(0, 16) ||
          descriptor.runtimeRequirement?.dataLayout !== runtimeRelease.games[game].dataLayout ||
          descriptor.runtimeRequirement?.dataFile !== product.package.dataFileId ||
          data?.target !== product.package.dataTarget || data.bytes !== entry.gameData.bytes || data.sha256 !== entry.gameData.sha256) {
        throw new Error(`${game}: first publication resources disagree with its Runtime or DATA identity`);
      }
      for (const file of Object.values(descriptor.files).flatMap(file => [file, ...(file.parts || [])])) {
        if ((!file.source.startsWith(`games/${game}/`) && !file.source.startsWith('shared/')) ||
            !isDeepStrictEqual(inventory['/' + file.source], {bytes:file.bytes, sha256:file.sha256})) {
          throw new Error(`${game}: first publication resource is missing from verified inventory: ${file.source}`);
        }
      }
      await writeFile(resolve(appRoot, entry.package.descriptor), descriptorBytes);
      hostManifest.games[game] = entry;
      catalog.games[game] = entry.package;
    }
    assertReactFrontendGameCoverage(selectedArtifact, Object.keys(hostManifest.games));
    await writeFile(catalogPath, `${JSON.stringify(validateReleaseCatalog(catalog), null, 2)}\n`);
  }
  const copied = new Set();
  for (const [game, update] of Object.entries(runtimeRelease.games)) {
    const product = PRODUCT_GAMES[game];
    if (!hostManifest.games[game] && product?.importOnly && product.localLanguageOptions) {
      const features = Object.fromEntries(HOST_RUNTIME_FEATURE_IDS.map(feature => [feature, update.features[feature] === true]));
      hostManifest.games[game] = createImportOnlyGameEntry(game, `${update.runtime.root}/${game}.html?hosted=1`, features);
      assertReactFrontendGameCoverage(selectedArtifact, [game]);
    }
    if (product.cardArtwork) {
      const path = `assets/${product.cardArtwork}`;
      if (!deployment.files.some(file => file.path === path)) {
        const source = PRODUCT_CONTENT[game].hostPreparation?.artwork?.bundledSource;
        if (!source) throw new Error(`${game}: missing bundled host artwork`);
        const target = resolve(appRoot, path);
        await mkdir(dirname(target), {recursive: true});
        await copyFile(resolve(project, source), target);
        deployment.files.push({path, ...await fileIdentity(target)});
        addedArtwork.add(product.cardArtwork);
      }
    }
    const host = hostManifest.games[game];
    if (!host || host.gameData.layout !== update.dataLayout ||
        Object.keys(update.features).some(key => host.features?.[key] === true && !update.features[key])) {
      throw new Error(`${game}: updated Runtime requires repackaging its game resources`);
    }
    for (const field of ["runtime", "multiplayerRuntime"]) {
      const next = update[field];
      const addingMultiplayer = field === "multiplayerRuntime" && next && !host[field] &&
        product?.multiplayerRuntime && (product.importOnly ? product.localLanguageOptions :
          product.testOnly && host.package?.descriptor && PRODUCT_CONTENT[game]?.dataLayout === update.dataLayout);
      if (!addingMultiplayer && Boolean(next) !== Boolean(host[field])) throw new Error(`${game}: Runtime variant changed`);
      if (!next) continue;
      if (!copied.has(next.root)) {
        const runtimeRoot = next.root.slice(0, -(next.generation.length));
        const generated = await writeRuntimeGeneration({
          site: appRoot, root: runtimeRoot, source: resolve(input, next.root),
          entry: `${game}.html`, names: Object.keys(next.files), expected: next.files,
        });
        if (generated.generation !== next.generation) throw new Error(`${game}: Runtime generation mismatch`);
        copied.add(next.root);
      }
      const url = new URL(addingMultiplayer ? host.runtime : host[field], "https://runtime.invalid/");
      url.pathname = `/${next.root}/${game}.html`;
      url.searchParams.delete("v");
      host[field] = url.pathname.slice(1) + url.search;
    }
  }
  hostManifest = validateSiteManifest(hostManifest);
  runtimeUpdate = { manifestSha256: createHash("sha256").update(manifestBytes).digest("hex"), games };
}

const th128Compatibility = hostManifest.games.th128?.offlineCompatibility;
if (th128Compatibility) th128Compatibility.requiredShared = [...PRODUCT_GAMES.th128.requiredShared];
if (publishTh128Languages || th128LanguagePacksOption) {
  const packs = th128LanguagePacksOption
    ? JSON.parse(await readFile(resolve(th128LanguagePacksOption.slice("--th128-language-packs=".length)), "utf8"))
    : undefined;
  hostManifest = validateSiteManifest(addPublishedTh128Languages(hostManifest, packs));
}
if (th128OriginalPackage) {
  const { RELEASE_CATALOG_FILE, validateReleaseCatalog } = await import("../lib/contracts/release-catalog.mjs");
  const { validatePackageDescriptor } = await import("../package/package-descriptor.mjs");
  const path = resolve(th128OriginalPackage.slice("--th128-original-package=".length));
  const bytes = await readFile(path);
  const descriptor = validatePackageDescriptor(JSON.parse(bytes));
  const host = hostManifest.games.th128;
  const data = descriptor.files[descriptor.runtimeRequirement?.dataFile];
  if (descriptor.game !== "th128" || descriptor.runtimeRequirement?.dataLayout !== host.gameData.layout ||
      data?.sha256 !== host.gameData.sha256 || data.bytes !== host.gameData.bytes ||
      descriptor.components.ogg?.files?.length !== 10 || descriptor.components.language) {
    throw new Error("TH12.8 original Package must match the published DAT and contain the original soundtrack");
  }
  const catalogPath = resolve(appRoot, RELEASE_CATALOG_FILE);
  const catalog = validateReleaseCatalog(JSON.parse(await readFile(catalogPath, "utf8")));
  const published = { descriptor: "th128.package.json", revision: descriptor.revision };
  host.package = published;
  catalog.games.th128 = published;
  await writeFile(resolve(appRoot, published.descriptor), bytes);
  await writeFile(catalogPath, `${JSON.stringify(validateReleaseCatalog(catalog), null, 2)}\n`);
  hostManifest = validateSiteManifest(hostManifest);
}

const languageUpdates = new Map();
if (refreshFrontend && isLegacyTh13Publication(hostManifest) && !reuseRuntime) {
  const { directoryFeatureAttestation } = await import("../lib/runtime-release.mjs");
  const host = hostManifest.games.th13;
  async function features(runtime, root) {
    const entry = parseRuntimeGenerationPath(runtime.split("?")[0]);
    if (entry?.root !== root || entry.file !== "th13.html") return {};
    return directoryFeatureAttestation("th13", resolve(appRoot, root, entry.generation));
  }
  const solo = await features(host.runtime, "runtime/th13/");
  if (solo.thprac) host.features.thprac = true;
  const packs = publishedTh13Languages(hostManifest, externalInventory);
  if (packs.length && solo.languages && (!host.multiplayerRuntime ||
      (await features(host.multiplayerRuntime, "runtime/th13/multiplayer/")).languages)) {
    languageUpdates.set("th13", packs);
  }
}
const th16Languages = refreshFrontend ? publishedTh16Languages(hostManifest, previousRelease.releaseId) : [];
if (th16Languages.length) languageUpdates.set("th16", th16Languages);
for (const [game, languages] of languageUpdates) {
  const { RELEASE_CATALOG_FILE, validateReleaseCatalog } = await import("../lib/contracts/release-catalog.mjs");
  const { canonicalPackagePayload, validatePackageDescriptor } = await import("../package/package-descriptor.mjs");
  const { assertLanguagePublicationConsistency } = await import("../lib/language-publication-contract.mjs");
  const host = hostManifest.games[game];
  const catalogPath = resolve(appRoot, RELEASE_CATALOG_FILE);
  const catalog = validateReleaseCatalog(JSON.parse(await readFile(catalogPath, "utf8")));
  const path = resolve(appRoot, host.package.descriptor);
  const descriptor = validatePackageDescriptor(JSON.parse(await readFile(path, "utf8")));
  const revision = () => createHash("sha256").update(canonicalPackagePayload(descriptor)).digest("hex").slice(0, 16);
  if (descriptor.game !== game || descriptor.revision !== host.package.revision ||
      revision() !== descriptor.revision || descriptor.components.language ||
      descriptor.files[descriptor.runtimeRequirement.dataFile].sha256 !== host.gameData.sha256 ||
      !isDeepStrictEqual(catalog.games[game], host.package)) throw new Error(`${game}: unexpected base package`);
  const entries = languages.map(({id, title, pack}) => {
    const file = `language:${id}`;
    descriptor.files[file] = {
      source: pack.url, target: `/__eagler/language/${id}.zip`,
      revision: pack.sha256.slice(0, 16), bytes: pack.bytes, sha256: pack.sha256,
    };
    return {id, title, file};
  });
  descriptor.components.language = {type: "language", entries};
  descriptor.revision = revision();
  host.languages = languages;
  host.languageOptions.push(...languages);
  host.package.revision = descriptor.revision;
  catalog.games[game] = host.package;
  assertLanguagePublicationConsistency(game, host, descriptor);
  hostManifest = validateSiteManifest(hostManifest);
  await writeFile(path, `${JSON.stringify(validatePackageDescriptor(descriptor), null, 2)}\n`);
  await writeFile(catalogPath, `${JSON.stringify(validateReleaseCatalog(catalog), null, 2)}\n`);
}

if (refreshFrontend) delete hostManifest.shared.originMigration;

// Source/deployment preparation, not a hot in-place server update. Migrate any
// legacy loose code as one verified generation before rebuilding the shell.
if (reuseRuntime) await publishRuntimeManifest(appRoot, runtimeManifest.groups, {verifyGenerations: false});
else await freezeHostRuntimes(appRoot, hostManifest);
await writeFile(hostManifestPath, `${JSON.stringify(hostManifest, null, 2)}\n`);
  await writeLegacySiteManifestAlias(appRoot, hostManifest);
await verifyRuntimePublication(appRoot, hostManifest, {verifyGenerations: !reuseRuntime});
const runtimePaths = runtimeAppShellPaths(hostManifest);
const inventoryPaths = new Set(deployment.files.map(item => item.path));
const availableHostArtwork = hostArtworkFiles(Object.keys(hostManifest.games)).filter(name =>
  inventoryPaths.has(`assets/${name}`));

const temporaryRoot = resolve(dirname(swPath), ".tmp");
// React's temporary directory was exclusively created before Runtime freezing;
// never inherit or follow a temporary symlink when preparing the worker.
if (reactTarget) {
  if (!(await lstat(temporaryRoot)).isDirectory()) throw new Error("React refresh candidate temporary path is not an ordinary directory");
} else await mkdir(temporaryRoot, { recursive: true });
const temporary = resolve(temporaryRoot, `app-shell-sw-${process.pid}-${randomUUID()}.js`);
try {
  if (refreshFrontend) {
    const packageFiles = selectedArtifact?.packageFiles || frontend.FRONTEND_PACKAGE_FILES;
    const resolveSource = selectedArtifact ? path => selectedArtifact.resolveSource(path) : frontend.resolveFrontendPackageSource;
    if (reactTarget) {
      const nextOwned = new Set(packageFiles);
      for (const path of previousArtifact.packageFiles) if (!nextOwned.has(path)) await rm(resolve(appRoot, path));
      deployment.frontend.validationMetadata = selectedArtifact.metadata;
    }
    const inventory = new Map(deployment.files.map(item => [item.path, item]));
    for (const path of packageFiles) {
      const target = resolve(appRoot, path);
      await mkdir(dirname(target), { recursive: true });
      await copyFile(resolveSource(path), target);
      const bytes = await readFile(target);
      const identity = { path, bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") };
      const current = inventory.get(path);
      if (current) Object.assign(current, identity);
      else {
        deployment.files.push(identity);
        inventory.set(path, identity);
      }
    }
    for (const asset of PRIVATE_FRONTEND_ASSETS) {
      const source = privateFrontendAssetSource(asset.target);
      let bytes;
      try { bytes = await readFile(source); }
      catch (error) { if (error?.code === "ENOENT") continue; throw error; }
      const target = resolve(appRoot, asset.target);
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, bytes);
      const identity = {
        path: asset.target,
        bytes: bytes.length,
        sha256: createHash("sha256").update(bytes).digest("hex"),
      };
      const current = inventory.get(asset.target);
      if (current) Object.assign(current, identity);
      else {
        deployment.files.push(identity);
        inventory.set(asset.target, identity);
      }
    }
    if (artworkRoot) {
      for (const name of availableHostArtwork) {
        const path = `assets/${name}`;
        const target = resolve(appRoot, path);
        try { await copyFile(resolve(artworkRoot, name), target); }
        catch (error) {
          if (error.code === "ENOENT" && addedArtwork.has(name)) continue;
          throw error;
        }
        const bytes = await readFile(target);
        Object.assign(inventory.get(path), {
          bytes: bytes.length,
          sha256: createHash("sha256").update(bytes).digest("hex"),
        });
      }
    }
    deployment.files.sort((left, right) => left.path.localeCompare(right.path, "en"));
    const metadataPaths = await writeSiteMetadata(appRoot, siteUrl);
    for (const path of metadataPaths) {
      const bytes = await readFile(resolve(appRoot, path));
      Object.assign(inventory.get(path), { bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") });
    }
    if (siteUrl) deployment.siteUrl = siteUrl;
  } else if (sharedOption && siteUrlOption) {
    await writeSiteMetadata(appRoot, siteUrl);
    deployment.siteUrl = siteUrl;
  }
  const result = reactTarget && !selectedArtifact.appShell ? null : await buildAppShell({
    quiet: true,
    globDirectory: appRoot,
    swDest: temporary,
    additionalGlobPatterns: availableHostArtwork.map(name => `assets/${name}`),
    deferredPaths: runtimePaths,
    deferredPathPrefixes: ["runtime/"],
    ...(reactTarget ? {shellFiles: selectedArtifact.shellFiles,
      workerContractSource: await readFile(await resolveRuntimeGenerationWorkerSource(), "utf8")} : {}),
  });
  if (result?.contract.entries.some(path => path.startsWith("runtime/"))) throw new Error("Runtime leaked into Launcher precache");
  if (result) await rename(temporary, swPath);
  else await writeAppShellRetirementWorker(swPath);

  const bytes = await readFile(swPath);
  const identity = bytes ? {
    bytes: bytes.length,
    sha256: createHash("sha256").update(bytes).digest("hex"),
  } : null;
  const inventoryEntry = deployment.files.find(item => item.path === "app-shell-sw.js");
  if (result && !inventoryEntry) throw new Error("deployment inventory does not own app-shell-sw.js");
  if (result) Object.assign(inventoryEntry, identity);
  // Regenerate the complete inventory: migration adds immutable directories and
  // removes old mutable files. Never carry a stale path/hash from the old tree.
  deployment.files = await inventoryTree(appRoot);
  deployment.generatedAt = new Date().toISOString();
  deployment.appShell = result?.contract ?? null;
  await writeFile(deploymentPath, `${JSON.stringify(deployment, null, 2)}\n`);

  if (deployment.releaseManifest === "release-manifest.json") {
    const { WORKSPACE_REPOSITORIES } = await import("../lib/workspace-layout.mjs");
    const previous = previousRelease || JSON.parse(await readFile(resolve(root, "release-manifest.json"), "utf8"));
    const sources = { ...previous.sources };
    if (refreshFrontend) {
      try {
        sources[WORKSPACE_REPOSITORIES.launcher] = await sourceIdentity(project);
      } catch {
        const provenance = JSON.parse(await readFile(resolve(project, "self-host-provenance.json"), "utf8"));
        if (provenance.schema !== "eagler-touhou/self-host-bundle-provenance/1" ||
            provenance.launcherRepository !== WORKSPACE_REPOSITORIES.launcher ||
            !provenance.launcherSource || typeof provenance.launcherSource !== "object") {
          throw new Error("cannot identify Launcher source for refreshed release provenance");
        }
        sources[WORKSPACE_REPOSITORIES.launcher] = provenance.launcherSource;
      }
    }
    await writeReleaseManifest(appRoot, {
      profile: previous.profile,
      sources,
      parameters: { ...previous.parameters, ...(runtimeUpdate ? { runtimeUpdate } : {}) },
    });
  }

  if (reactTarget) {
    if (selectedFiles && !isDeepStrictEqual(selectedFiles, await artifactIdentities(selectedArtifact))) throw new Error("React frontend artifact changed during refresh");
    // Runtime files can be reused, but a changed language catalog needs full site verification.
    await run(process.execPath, [resolve(project, "scripts/verify-server-build.mjs"), appRoot,
      ...(reuseRuntime && !languageUpdates.size ? [`--verified-runtime-base=${root}`] : [])], {capture: true});
    if (!isDeepStrictEqual(originalFiles, await inventoryTree(root, {sidecars: true}))) throw new Error("deployment changed while preparing refresh");
    await renamePublicationDirectory(root, backup);
    try {await renamePublicationDirectory(candidate, root);}
    catch (error) {
      try {await renamePublicationDirectory(backup, root);}
      catch (restoreError) {
        throw new Error(`refresh replacement and rollback failed (${String(error)} | ${String(restoreError)}); original deployment retained at ${backup}`,
          {cause: new AggregateError([error, restoreError])});
      }
      throw error;
    }
    await rm(backup, {recursive: true});
  }
  console.log(JSON.stringify({
    refreshed: true,
    reusedRuntime: reuseRuntime,
    frontend: refreshFrontend,
    artwork: Boolean(artworkRoot),
    buildId: result?.buildId ?? null,
    precache: result?.count ?? 0,
    runtimeFiles: runtimePaths.length,
    appShellWorker: identity,
  }));
} finally {
  await rm(temporary, { force: true });
}
} finally {
  if (candidate) await rm(candidate, {recursive: true, force: true});
  if (ownsLock) await rm(lock, {recursive: true});
}
