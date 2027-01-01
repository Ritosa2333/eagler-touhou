import {test} from 'vitest';
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { zipSync } from "fflate";
import { COMPLETION_FIELDS, COMPLETION_REPORT_SCHEMA } from "../lib/completion-report.mjs";
import { canonicalPackagePayload } from "../package/package-descriptor.mjs";
import { offlineDescriptor, payload } from "./support/offline-package.mjs";
import { writeSyntheticRuntimeRelease } from "../tests/support/runtime-release-fixture.mjs";
import { writeReleaseManifest } from "../lib/release-manifest.mjs";
import { verifyReleaseBundle } from "../lib/release-bundle-verifier.mjs";
import { FORMAL_PACKAGE_GAMES, FORMAL_RELEASE_GAMES } from "../lib/product-selection.mjs";
import { HOST_PROTOCOL, PRODUCT_GAMES, productRequiresImport } from "../lib/contracts/product-catalog.mjs";
import { SITE_MANIFEST_SCHEMA, importSharedTargets } from "../lib/contracts/site-manifest.mjs";
import { createImportOnlyGameEntry, createPublicationHostSeed } from "../lib/publication-host-seed.mjs";

const descriptors = Object.fromEntries(FORMAL_PACKAGE_GAMES.map(game => {
  const descriptor = offlineDescriptor(game);
  descriptor.files.entry.source = `games/${game}/runtime.html`;
  descriptor.files.entry.revision = descriptor.files.entry.sha256.slice(0, 16);
  descriptor.revision = createHash("sha256").update(canonicalPackagePayload(descriptor)).digest("hex").slice(0, 16);
  return [game, descriptor];
}));
const packages = Object.fromEntries(FORMAL_PACKAGE_GAMES.map(game => [
  game, { revision: descriptors[game].revision, descriptor: `${game}.package.json` },
]));

function siteManifest(resourceMode, games) {
  const site = createPublicationHostSeed("web-validation-release", games);
  site.schema = SITE_MANIFEST_SCHEMA;
  site.shared = { resourceMode };
  if (resourceMode === "hosted") {
    Object.assign(site.shared, { vanillaFont: "shared/msgothic.ttc", unicodeFont: "shared/unifont.otf" });
  }
  const hash = "a".repeat(64);
  for (const [game, entry] of Object.entries(site.games)) {
    const runtime = `runtime/${game}/${game}.html?hosted=1`;
    if (productRequiresImport(game) && PRODUCT_GAMES[game].localLanguageOptions) {
      site.games[game] = createImportOnlyGameEntry(game, runtime, entry.features);
      continue;
    }
    entry.runtime = runtime;
    entry.music = { midi: { files: [] } };
    entry.gameData = {
      bytes: 1, sha256: hash, version: "sha256-" + hash, layout: "sha256-" + hash, ...entry.gameData,
    };
    if (resourceMode === "import" || productRequiresImport(game)) {
      entry.offlineCompatibility = {
        schema: "eagler-touhou/offline-game-pack/1",
        runtimeCompatibility: { protocol: HOST_PROTOCOL, dataLayout: entry.gameData.layout, versionSource: "offline-pack" },
        requiredShared: importSharedTargets(game),
        languages: { source: "offline-pack", baseline: ["ja"] },
      };
    } else entry.package = packages[game];
  }
  return site;
}

test("release bundle", async () => {
const root = await mkdtemp(join(tmpdir(), "eagler-release-bundle-"));
try {
const games = [...FORMAL_RELEASE_GAMES];
for (const directory of ["hosted-site", "external-site", "import-site", "runtime-release", "game-package", "offline-zip"]) {
  await mkdir(join(root, directory));
}
await writeSyntheticRuntimeRelease(join(root, "runtime-release"));
for (const mode of ["hosted", "external", "import"]) {
  await writeFile(join(root, mode + "-site", "site-manifest.json"), JSON.stringify(siteManifest(mode, games)));
}
for (const game of FORMAL_PACKAGE_GAMES) {
  await mkdir(join(root, "hosted-site", "games", game), {recursive: true});
  await writeFile(join(root, "hosted-site", descriptors[game].files.entry.source), payload);
  const source = descriptors[game].files.entry.source;
  const descriptor = Buffer.from(JSON.stringify(descriptors[game]));
  await mkdir(join(root, "game-package", game, "games", game), {recursive: true});
  await writeFile(join(root, "game-package", game, "package.json"), descriptor);
  await writeFile(join(root, "game-package", game, source), payload);
  await writeFile(join(root, "offline-zip", `${game}.zip`),
    zipSync({"package.json": descriptor, [source]: payload}, {level: game === "th06" ? 9 : 0}));
  for (const mode of ["hosted", "external"]) {
    await writeFile(join(root, mode + "-site", packages[game].descriptor), JSON.stringify(descriptors[game]));
  }
}
for (const mode of ["hosted", "external", "import"]) {
  const directory = join(root, mode + "-site");
  await writeFile(join(directory, "release-catalog.json"), JSON.stringify({
    schema: "eagler-touhou/release-catalog/1",
    games: mode === "import" ? {} : packages,
  }));
  await seal(directory, {resourceMode: mode});
}
const completion = Object.fromEntries(COMPLETION_FIELDS.map(field => [field, "pending"]));
completion.IMPLEMENTED = "yes";
completion["BUILD-VERIFIED"] = "yes";
completion["STRUCTURE-VERIFIED"] = "yes";
completion.RELEASED = "no";
await writeFile(join(root, "verification-report.json"), JSON.stringify({ schema: COMPLETION_REPORT_SCHEMA, steps: [], completion }));
await writeFile(join(root, "input-manifest.json"), "{}\n");
async function inventory(directory, base = directory, files = []) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (directory === base && ["deployment.json", "release-manifest.json", "checksums.txt"].includes(entry.name)) continue;
    const path = join(directory, entry.name);
    if (entry.isDirectory()) await inventory(path, base, files);
    else {
      const bytes = await readFile(path);
      files.push({ path: relative(base, path).replaceAll("\\", "/"), bytes: bytes.length,
        sha256: createHash("sha256").update(bytes).digest("hex") });
    }
  }
  return files;
}
async function seal(directory, deployment, parameters) {
  await writeFile(join(directory, "deployment.json"), JSON.stringify({...deployment, files: await inventory(directory)}));
  await writeReleaseManifest(directory, {
    profile: "test",
    sources: { fixture: { revision: "test", sha256: "a".repeat(64) } },
    parameters,
  });
}
async function packAndVerify(packageArchives) {
  await seal(root, {format: "eagler-touhou-release-bundle/2", games}, {games, packageArchives});
  return verifyReleaseBundle(root);
}
const result = await packAndVerify();
assert.match(result.releaseId, /^sha256-[a-f0-9]{64}$/);
assert.deepEqual(result.games, games);
assert.equal(result.completion.RELEASED, "no");
await assert.rejects(packAndVerify(false), /Unexpected release archive/);
const zip = join(root, "offline-zip", "th06.zip");
const original = await readFile(zip);
await writeFile(zip, await readFile(join(root, "offline-zip", "th15.zip")));
await assert.rejects(packAndVerify(), /th06: package game mismatch: th15/);
await writeFile(zip, original);
assert.equal((await packAndVerify()).releaseId, result.releaseId);
const extra = join(root, "offline-zip", "th128.zip");
await writeFile(extra, "unlisted import-only archive");
await assert.rejects(verifyReleaseBundle(root), /Unexpected release file: offline-zip\/th128\.zip/);
await assert.rejects(packAndVerify(), /Unexpected release archive: offline-zip\/th128\.zip/);
await rm(extra);
const copy = join(root, "game-package", "th06", descriptors.th06.files.entry.source);
await writeFile(copy, "changed");
await assert.rejects(packAndVerify(), /Package copy mismatch: game-package\/th06\//);
await writeFile(copy, payload);
assert.equal((await packAndVerify()).releaseId, result.releaseId);
// The final inventory must not promote changes made after a site was verified.
for (const mode of ["hosted", "external", "import"]) {
  const folder = join(root, mode + "-site", "games", "th06");
  await mkdir(folder, {recursive: true});
  const path = join(folder, "draft.dat");
  await writeFile(path, "unlisted");
  await assert.rejects(packAndVerify(), /Unexpected site file: .*games\/th06\/draft\.dat/);
  await rm(path);
}
const descriptor = join(root, "external-site", "th15.package.json");
await writeFile(descriptor, JSON.stringify(descriptors.th15).replace('"th15"', '"th06"'));
await assert.rejects(packAndVerify(), /Site file mismatch: external-site\/th15\.package\.json/);
await writeFile(descriptor, JSON.stringify(descriptors.th15));
assert.equal((await packAndVerify()).releaseId, result.releaseId);
// Re-inventorying both levels must not redirect a download to another game.
for (const mode of ["external", "import"]) {
  const directory = join(root, mode + "-site");
  const path = join(directory, "release-catalog.json");
  const original = await readFile(path);
  const catalog = JSON.parse(original);
  if (mode === "external") [catalog.games.th06, catalog.games.th15] = [catalog.games.th15, catalog.games.th06];
  else catalog.games.th06 = packages.th06;
  await writeFile(path, JSON.stringify(catalog));
  await seal(directory, {resourceMode: mode});
  await assert.rejects(packAndVerify(), /Release Catalog/);
  await writeFile(path, original);
  await seal(directory, {resourceMode: mode});
}
// A second, fully inventoried Package still needs a matching product pointer.
const hosted = join(root, "hosted-site");
await mkdir(join(hosted, "notes"));
await writeFile(join(hosted, "notes", "language.package.json"), JSON.stringify({schema: "eagler-touhou/th128-language/1"}));
await seal(hosted, {resourceMode: "hosted"});
await packAndVerify();
const extraPackage = join(hosted, "notes", "th15.package.json");
await writeFile(extraPackage, JSON.stringify(descriptors.th15));
await seal(hosted, {resourceMode: "hosted"});
await assert.rejects(packAndVerify(), /Unexpected site Package: notes\/th15/);
await rm(extraPackage);
await writeFile(join(hosted, "th06.package.json"), JSON.stringify(descriptors.th15));
await seal(hosted, {resourceMode: "hosted"});
await assert.rejects(packAndVerify(), /Site Package mismatch: th06/);
} finally {
  await rm(root, { recursive: true, force: true });
}
console.log("Release bundle L2: PASS");
});
