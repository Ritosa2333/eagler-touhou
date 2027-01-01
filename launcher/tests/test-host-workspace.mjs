import {test} from 'vitest';
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFile, mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PRODUCT_CONTENT } from "../lib/content-definition.mjs";
import { nodeHostExecutable } from "../lib/node-runtime.mjs";
import { HOST_WORKSPACE_GAMES, inspectHostWorkspace, hostWorkspacePaths } from "../lib/host-workspace.mjs";
import { writeOfflineSite } from "./support/offline-package.mjs";
import { writeSyntheticRuntimeRelease } from "../tests/support/runtime-release-fixture.mjs";

test("mixed sites need original inputs and Import ZIPs for downloadable games only", async ({onTestFinished}) => {
  const root = await mkdtemp(join(tmpdir(), "eagler-host-import-"));
  onTestFinished(() => rm(root, { recursive: true, force: true }));
  const games = ["th06", "th075", "th128"];
  const layout = hostWorkspacePaths(root, games);
  await writeSyntheticRuntimeRelease(layout.runtimeRelease, { requiredGames: games });
  for (const game of ["th06", "th075"]) {
    await mkdir(layout.games[game], { recursive: true });
    for (const file of PRODUCT_CONTENT[game].original.files) await writeFile(join(layout.games[game], file), "original");
  }
  const checked = await inspectHostWorkspace(root, { games, music: "midi" });
  assert.deepEqual(Object.keys(checked.games), games);
  assert.deepEqual(checked.packageGames, ["th06", "th075"]);
  for (const site of [layout.site, layout.importSite]) {
    await mkdir(site, { recursive: true });
    for (const file of ["deployment.json", "release-manifest.json", "checksums.txt"]) await writeFile(join(site, file), "{}");
  }
  await writeOfflineSite(layout.site, checked.packageGames);
  const archive = game => join(layout.importPackages, game + ".zip");
  const publish = (game, ...args) => {
    const result = spawnSync(nodeHostExecutable(), [
      "scripts/package-offline-game.mjs", layout.site, game, archive(game), ...args,
    ], { encoding: "utf8", windowsHide: true });
    assert.equal(result.status, 0, result.stderr);
  };
  publish("th06");
  const inspect = (...args) => spawnSync(nodeHostExecutable(), [
    "scripts/inspect-host.mjs", "--root=" + root, "--post-import=1", "--music=midi", "--games=" + games.join(","),
    ...args,
  ], { encoding: "utf8", windowsHide: true });
  const missing = inspect();
  assert.match(missing.stdout, /TH075 Import ZIP\s+MISSING/);
  assert.equal(missing.status, 1);
  await writeFile(join(layout.importPackages, "th075.zip"), "");
  const empty = inspect("--json=1");
  assert.equal(empty.status, 1);
  assert.deepEqual(JSON.parse(empty.stdout).outputs.packages, { th06: true, th075: false });
  await copyFile(archive("th06"), archive("th075"));
  const wrong = inspect("--json=1");
  assert.equal(wrong.status, 1, "A ZIP for another game cannot satisfy this slot");
  assert.deepEqual(JSON.parse(wrong.stdout).outputs.packages, { th06: true, th075: false });
  publish("th075", "--deflate");
  await copyFile(archive("th06"), archive("th128"));
  const extra = inspect("--json=1");
  assert.equal(extra.status, 1, "Import-only games cannot have downloadable ZIPs");
  assert.deepEqual(JSON.parse(extra.stdout).outputs.unexpectedPackages, ["th128.zip"]);
  await rm(archive("th128"));
  const complete = inspect();
  assert.match(complete.stdout, /TH075 Import ZIP\s+READY/);
  assert.doesNotMatch(complete.stdout, /TH128 Import ZIP|generated outputs are incomplete/);
  const ready = inspect("--json=1");
  assert.equal(ready.status, 0, ready.stderr);
  assert.deepEqual(JSON.parse(ready.stdout).outputs, {
    site: true, importSite: true, ready: true, packages: { th06: true, th075: true },
  });
});

test("host workspace", async () => {
const root = await mkdtemp(join(tmpdir(), "eagler-host-workspace-"));
try {
const layout = hostWorkspacePaths(root);
assert.equal(layout.config, join(root, "eagler-touhou.config.json"));
assert.equal(layout.runtimeRelease, join(root, "runtime-release"));
assert.equal(layout.games.th06, join(root, "games", "th06"));
assert.equal(layout.site, join(root, "dist", "site"));
assert.equal(layout.importSite, join(root, "dist", "import-site"));
assert.equal(layout.importPackages, join(root, "dist", "import"));
await writeSyntheticRuntimeRelease(layout.runtimeRelease);
for (const game of HOST_WORKSPACE_GAMES) await mkdir(layout.games[game], { recursive: true });
const put = async path => { await mkdir(join(path, ".."), { recursive: true }); await writeFile(path, Buffer.from([1])); };
const singleRoot = join(root, 'single-game');
const single = hostWorkspacePaths(singleRoot, 'th07');
await writeSyntheticRuntimeRelease(single.runtimeRelease, {requiredGames: ['th07']});
for (const name of PRODUCT_CONTENT.th07.original.files) await put(join(single.games.th07, name));
assert.deepEqual(Object.keys((await inspectHostWorkspace(singleRoot, {games: 'th07', music: 'midi'})).games), ['th07']);
await assert.rejects(() => inspectHostWorkspace(singleRoot, {music: 'midi'}), /every default game/);
await assert.rejects(() => inspectHostWorkspace(singleRoot, {games: 'th06', music: 'midi'}), /requested games/);
for (const game of HOST_WORKSPACE_GAMES) {
  for (const name of PRODUCT_CONTENT[game].original.files) await put(join(layout.games[game], name));
}

const midiOnly = await inspectHostWorkspace(root, { music: "midi" });
assert.deepEqual(midiOnly.music, ["midi"]);
await assert.rejects(() => inspectHostWorkspace(root), /TH06 OGG source bgm[\\/]th06_01\.wav not found/);

for (const game of ["th06", "th07", "th08"]) {
  for (const name of PRODUCT_CONTENT[game].original.oggSourceFiles) await put(join(layout.games[game], name));
}
await assert.rejects(() => inspectHostWorkspace(root), /TH075 OGG source th075bgm\.dat not found/);
for (const name of PRODUCT_CONTENT.th075.original.oggSourceFiles) await put(join(layout.games.th075, name));
await assert.rejects(() => inspectHostWorkspace(root), /TH09 OGG source thbgm\.dat not found/);
const th09Alternative = PRODUCT_CONTENT.th09.original.preparedAlternative;
for (const marker of th09Alternative.markerFiles) await put(join(layout.games.th09, th09Alternative.directory, marker));
await assert.rejects(() => inspectHostWorkspace(root), /TH10 OGG source thbgm\.dat not found/);
const alternative = PRODUCT_CONTENT.th10.original.preparedAlternative;
for (const marker of alternative.markerFiles) await put(join(layout.games.th10, alternative.directory, marker));
// TH11 ships the prepared /music OGG set; either the retail thbgm.dat or the
// prepared content markers satisfy the self-host workspace declaration.
const th11Alternative = PRODUCT_CONTENT.th11.original.preparedAlternative;
for (const marker of th11Alternative.markerFiles) await put(join(layout.games.th11, th11Alternative.directory, marker));
await assert.rejects(() => inspectHostWorkspace(root), /TH12 OGG source thbgm\.dat not found/);
const th12Alternative = PRODUCT_CONTENT.th12.original.preparedAlternative;
for (const marker of th12Alternative.markerFiles) await put(join(layout.games.th12, th12Alternative.directory, marker));
await assert.rejects(() => inspectHostWorkspace(root), /TH14 OGG source thbgm\.dat not found/);
const th14Alternative = PRODUCT_CONTENT.th14.original.preparedAlternative;
for (const marker of th14Alternative.markerFiles) await put(join(layout.games.th14, th14Alternative.directory, marker));
await assert.rejects(() => inspectHostWorkspace(root), /TH15 OGG source thbgm\.dat not found/);
const th15Alternative = PRODUCT_CONTENT.th15.original.preparedAlternative;
for (const marker of th15Alternative.markerFiles) await put(join(layout.games.th15, th15Alternative.directory, marker));
await assert.rejects(() => inspectHostWorkspace(root), /TH17 OGG source thbgm\.dat not found/);
const th17Alternative = PRODUCT_CONTENT.th17.original.preparedAlternative;
for (const marker of th17Alternative.markerFiles) await put(join(layout.games.th17, th17Alternative.directory, marker));
// TH05 is prepared-only: the Host workspace consumes complete DATA, OGG, and
// artwork inputs because its native source producer is not part of this repo.
const th05Prepared = PRODUCT_CONTENT.th05.original.preparedAlternative;
for (const marker of th05Prepared.markerFiles) await put(join(layout.games.th05, th05Prepared.directory, marker));
// TH20 streams retail thbgm.dat directly; the self-host workspace still requires
// the declared BGM source input.
for (const name of PRODUCT_CONTENT.th20.original.oggSourceFiles) await put(join(layout.games.th20, name));
const full = await inspectHostWorkspace(root);
assert.deepEqual(full.music, ["midi", "ogg"]);
assert.equal(full.runtimeReleaseSchema, "eagler-touhou/runtime-release/2");
assert.equal(full.games.th08, layout.games.th08);
assert.equal(full.games.th10, layout.games.th10);
assert.equal(full.hostConfig.present, false);
assert.equal(full.warnings.length, 2);
await writeFile(layout.config, JSON.stringify({
  schema: "eagler-touhou/host-config/1",
  netplay: { relay: "wss://relay.example.com/eagler-netplay/" },
  externalImportSource: { url: "https://downloads.example.com/packages", hint: "test" },
}));
const configured = await inspectHostWorkspace(root);
assert.equal(configured.hostConfig.present, true);
assert.equal(configured.hostConfig.netplay.relay, "wss://relay.example.com/eagler-netplay/");
assert.equal(configured.warnings.length, 1, "configured WS/external source leaves only the unverified TURN warning");
console.log(JSON.stringify({ hostWorkspace: "PASS", games: Object.keys(full.games), music: full.music }));
} finally {
  await rm(root, { recursive: true, force: true });
}
});
