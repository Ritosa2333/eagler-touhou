import { createHash } from "node:crypto";
import { openAsBlob } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { resolve } from "node:path";

import { PACKAGE_DESCRIPTOR_SCHEMA, canonicalPackagePayload, validatePackageDescriptor } from "../package/package-descriptor.mjs";
import { verifyOfflinePackageIndex } from "../package/package-zip.mjs";
import { validateCompletionReport } from "./completion-report.mjs";
import { verifyReleaseManifest, verifyReleaseManifestDeclaration } from "./release-manifest.mjs";
import { verifyRuntimeRelease } from "./runtime-release.mjs";
import { RESOURCE_MODE_EXTERNAL } from "./contracts/resource-mode.mjs";
import { RELEASE_CATALOG_FILE, validateReleaseCatalog } from "./contracts/release-catalog.mjs";
import { FORMAL_PACKAGE_GAMES, FORMAL_RELEASE_GAMES } from "./product-selection.mjs";
import { validateSiteManifest } from "./contracts/site-manifest.mjs";

async function requireDirectory(path, label) {
  if (!(await stat(path)).isDirectory()) throw new Error(`release bundle directory missing: ${label}`);
}

async function requireFile(path, label) {
  if (!(await stat(path)).isFile()) throw new Error(`release bundle file missing: ${label}`);
}

// The outer manifest already verified the bytes. Check them against the site
// that was sealed before the final release inventory, without hashing it twice.
async function verifySiteFiles(root, directory, inventory) {
  const site = await verifyReleaseManifestDeclaration(resolve(root, directory));
  const files = new Map(inventory.filter(file => file.path.startsWith(directory + "/")).map(file => [file.path, file]));
  for (const name of ["deployment.json", "release-manifest.json", "checksums.txt"]) files.delete(directory + "/" + name);
  for (const file of site.files) {
    const path = directory + "/" + file.path;
    const actual = files.get(path);
    if (!actual || actual.bytes !== file.bytes || actual.sha256 !== file.sha256) throw new Error("Site file mismatch: " + path);
    files.delete(path);
  }
  if (files.size) throw new Error("Unexpected site file: " + files.keys().next().value);
  return site.files;
}

// Only sealed deliveries have exactly one published Package per declared pointer.
export async function verifySitePackages(root, site, files) {
  const catalog = validateReleaseCatalog(JSON.parse(await readFile(resolve(root, RELEASE_CATALOG_FILE), "utf8")));
  const pointers = new Map();
  const packages = new Map();
  for (const [game, entry] of Object.entries(site.games)) {
    if (!entry.package) continue;
    const { descriptor, revision } = entry.package;
    const published = catalog.games[game];
    if (!published || published.descriptor !== descriptor || published.revision !== revision) {
      throw new Error(`${game}: Release Catalog / Package pointer mismatch`);
    }
    if (pointers.has(descriptor)) throw new Error(`Duplicate site Package: ${descriptor}`);
    pointers.set(descriptor, { game, revision });
  }
  if (Object.keys(catalog.games).length !== pointers.size) throw new Error("Unexpected Release Catalog product");
  for (const { path } of files) {
    const [area, id] = path.split("/", 2);
    if ((area === "runtime" && !Object.hasOwn(site.games, id)) || (area === "games" && !site.games[id]?.package)) {
      throw new Error(`Unexpected site product: ${path}`);
    }
    const expected = pointers.get(path);
    if (!expected && !/(?:^|[./])package\.json$/i.test(path)) continue;
    const value = JSON.parse(await readFile(resolve(root, path), "utf8"));
    if (!expected) {
      if (value?.schema === PACKAGE_DESCRIPTOR_SCHEMA) throw new Error(`Unexpected site Package: ${path}`);
      continue;
    }
    const descriptor = validatePackageDescriptor(value);
    const revision = createHash("sha256").update(canonicalPackagePayload(descriptor)).digest("hex").slice(0, 16);
    if (descriptor.game !== expected.game || descriptor.revision !== expected.revision || revision !== expected.revision) {
      throw new Error(`Site Package mismatch: ${path}`);
    }
    packages.set(expected.game, { path, descriptor });
    pointers.delete(path);
  }
  if (pointers.size) throw new Error("Missing site Package: " + pointers.keys().next().value);
  return { catalog, packages };
}

// release.mjs copies each hosted descriptor and its declared files verbatim.
async function verifyPackageArchives(root, inventory, packages, enabled) {
  const files = new Map(inventory.map(file => [file.path, file]));
  for (const game of enabled ? FORMAL_PACKAGE_GAMES : []) {
    const hosted = packages.get(game);
    if (!hosted) throw new Error(`${game}: missing Hosted Package`);
    const copies = new Map(Object.values(hosted.descriptor.files).map(file => [file.source, file.source]));
    copies.set("package.json", hosted.path);
    for (const [name, source] of copies) {
      const path = `game-package/${game}/${name}`;
      const actual = files.get(path), expected = files.get("hosted-site/" + source);
      if (!actual || !expected || actual.bytes !== expected.bytes || actual.sha256 !== expected.sha256) {
        throw new Error(`Package copy mismatch: ${path}`);
      }
      files.delete(path);
    }
    const archive = `offline-zip/${game}.zip`;
    if (!files.delete(archive)) throw new Error(`${game}: missing offline ZIP`);
    await verifyOfflinePackageIndex(await openAsBlob(resolve(root, archive)), game);
  }
  for (const path of files.keys()) {
    if (path.startsWith("game-package/") || path.startsWith("offline-zip/")) throw new Error(`Unexpected release archive: ${path}`);
  }
}

export async function verifyReleaseBundle(root) {
  const target = resolve(root);
  const manifest = await verifyReleaseManifest(target, { exactFiles: true });
  const deployment = JSON.parse(await readFile(resolve(target, "deployment.json"), "utf8"));
  if (deployment.format !== "eagler-touhou-release-bundle/2") throw new Error("invalid release bundle deployment manifest");
  const games = [...FORMAL_RELEASE_GAMES];
  if (JSON.stringify(deployment.games) !== JSON.stringify(games)) {
    throw new Error("formal release bundle must contain every registered product in canonical order");
  }
  if (JSON.stringify(manifest.parameters?.games) !== JSON.stringify(games)) {
    throw new Error("Release Manifest game selection does not match release bundle");
  }
  const packageArchives = manifest.parameters?.packageArchives !== false;
  for (const directory of ["hosted-site", "external-site", "import-site", "runtime-release",
    ...(packageArchives ? ["game-package", "offline-zip"] : [])]) {
    await requireDirectory(resolve(target, directory), directory);
  }
  const externalRoot = resolve(target, "external-site");
  const externalDeployment = JSON.parse(await readFile(resolve(externalRoot, "deployment.json"), "utf8"));
  if (externalDeployment.resourceMode !== RESOURCE_MODE_EXTERNAL) throw new Error("release bundle external-site has the wrong resource mode");
  if (!Array.isArray(externalDeployment.files) || externalDeployment.files.some(file =>
    file.path?.startsWith("games/") || file.path?.startsWith("shared/"))) {
    throw new Error("release bundle external-site contains game/shared payloads");
  }
  for (const directory of ["hosted-site", "external-site", "import-site"]) {
    const files = await verifySiteFiles(target, directory, manifest.files);
    const site = validateSiteManifest(JSON.parse(await readFile(resolve(target, directory, "site-manifest.json"), "utf8")));
    if (`${site.shared.resourceMode}-site` !== directory) throw new Error(`${directory}: Site Manifest resource mode mismatch`);
    const { catalog, packages } = await verifySitePackages(resolve(target, directory), site, files);
    if (directory === "external-site" && JSON.stringify(Object.keys(catalog.games)) !== JSON.stringify(FORMAL_PACKAGE_GAMES)) {
      throw new Error("release bundle external-site must publish every downloadable Package Descriptor");
    }
    if (directory === "hosted-site") await verifyPackageArchives(target, manifest.files, packages, packageArchives);
    if (JSON.stringify(Object.keys(site.games)) !== JSON.stringify(games)) {
      throw new Error(`${directory}: Site Manifest does not cover the formal release`);
    }
  }
  await verifyRuntimeRelease(resolve(target, "runtime-release"), { requiredGames: games });
  for (const file of ["input-manifest.json", "deployment.json", "verification-report.json", "checksums.txt", "release-manifest.json"]) {
    await requireFile(resolve(target, file), file);
  }
  const report = validateCompletionReport(JSON.parse(await readFile(resolve(target, "verification-report.json"), "utf8")));
  if (report.completion.RELEASED !== "no") throw new Error("local release candidate must not claim publication");
  return { releaseId: manifest.releaseId, games, completion: report.completion };
}
