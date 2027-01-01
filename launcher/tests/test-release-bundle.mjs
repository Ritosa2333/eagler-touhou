import {test} from 'vitest';
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { COMPLETION_FIELDS, COMPLETION_REPORT_SCHEMA } from "../lib/completion-report.mjs";
import { writeSyntheticRuntimeRelease } from "../tests/support/runtime-release-fixture.mjs";
import { writeReleaseManifest } from "../lib/release-manifest.mjs";
import { verifyReleaseBundle } from "../lib/release-bundle-verifier.mjs";
import { FORMAL_PACKAGE_GAMES, FORMAL_RELEASE_GAMES } from "../lib/product-selection.mjs";
import { HOST_PROTOCOL, PRODUCT_GAMES, productRequiresImport } from "../lib/contracts/product-catalog.mjs";
import { SITE_MANIFEST_SCHEMA, importSharedTargets } from "../lib/contracts/site-manifest.mjs";
import { createImportOnlyGameEntry, createPublicationHostSeed } from "../lib/publication-host-seed.mjs";

const packages = Object.fromEntries(FORMAL_PACKAGE_GAMES.map(game => [
  game, { revision: "0".repeat(16), descriptor: `${game}.package.json` },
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
    } else if (resourceMode === "external") entry.package = packages[game];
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
  await mkdir(join(root, "game-package", game));
  await writeFile(join(root, "game-package", game, "package.json"), "{}\n");
  await writeFile(join(root, "offline-zip", `${game}.zip`), game);
  await writeFile(join(root, "external-site", `${game}.package.json`), "{}\n");
}
await writeFile(join(root, "external-site", "release-catalog.json"), JSON.stringify({
  schema: "eagler-touhou/release-catalog/1",
  resourceMode: "external",
  games: packages,
}));
await writeFile(join(root, "external-site", "deployment.json"), JSON.stringify({
  resourceMode: "external",
  files: FORMAL_PACKAGE_GAMES.map(game => ({ path: `${game}.package.json` })),
}));
const completion = Object.fromEntries(COMPLETION_FIELDS.map(field => [field, "pending"]));
completion.IMPLEMENTED = "yes";
completion["BUILD-VERIFIED"] = "yes";
completion["STRUCTURE-VERIFIED"] = "yes";
completion.RELEASED = "no";
await writeFile(join(root, "verification-report.json"), JSON.stringify({ schema: COMPLETION_REPORT_SCHEMA, steps: [], completion }));
await writeFile(join(root, "input-manifest.json"), "{}\n");
async function inventory(directory, files = []) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) await inventory(path, files);
    else {
      const bytes = await readFile(path);
      files.push({ path: relative(root, path).replaceAll("\\", "/"), bytes: bytes.length,
        sha256: createHash("sha256").update(bytes).digest("hex") });
    }
  }
  return files;
}
await writeFile(join(root, "deployment.json"), JSON.stringify({ format: "eagler-touhou-release-bundle/2", games, files: await inventory(root) }));
await writeReleaseManifest(root, {
  profile: "test",
  sources: { fixture: { revision: "test", sha256: "a".repeat(64) } },
  parameters: { games },
});
const result = await verifyReleaseBundle(root);
assert.match(result.releaseId, /^sha256-[a-f0-9]{64}$/);
assert.deepEqual(result.games, games);
assert.equal(result.completion.RELEASED, "no");
const extra = join(root, "offline-zip", "th128.zip");
await writeFile(extra, "unlisted import-only archive");
await assert.rejects(verifyReleaseBundle(root), /Unexpected release file: offline-zip\/th128\.zip/);
await rm(extra);
assert.equal((await verifyReleaseBundle(root)).releaseId, result.releaseId);
} finally {
  await rm(root, { recursive: true, force: true });
}
console.log("Release bundle L2: PASS");
});
