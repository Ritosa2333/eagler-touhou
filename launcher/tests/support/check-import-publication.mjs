// Run in a separate Node process. Only this process injects Windows rename failures.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { basename, dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { writeOfflineSite } from "./offline-package.mjs";

const project = process.argv[2];
const load = path => import(pathToFileURL(resolve(project, path)).href);
const { hostWorkspacePaths } = await load("lib/host-workspace.mjs");
const { publishImportPackages } = await load("host/lib/import-packages.mjs");
const layout = hostWorkspacePaths(resolve(project, "workspace"), ["th06", "th075", "th128"]);
const publish = () => publishImportPackages(project, layout);
const current = layout.importPackages;
const temporary = resolve(layout.dist, ".tmp");
const previous = resolve(temporary, "import.previous");
const second = resolve(layout.site, "th075.package.json");
const contents = async directory => {
  assert.deepEqual((await fs.readdir(directory)).sort(), ["th06.zip", "th075.zip"]);
  return Promise.all(layout.packageGames.map(game => fs.readFile(resolve(directory, game + ".zip"))));
};

await writeOfflineSite(layout.site, ["th06", "th075"]);
await publish();
const original = await contents(current);
assert.ok(original.every(bytes => bytes.includes("content")));

// A direct repack to an existing path can run out of space mid-write.
const write = fs.writeFile;
const argv = process.argv;
try {
  process.argv = [process.execPath, "package-offline-game.mjs", layout.site, "th06", resolve(current, "th06.zip")];
  fs.writeFile = async (path, bytes, options) => {
    if (dirname(path) !== current) return write(path, bytes, options);
    await write(path, bytes.subarray(0, 64), options);
    throw Object.assign(new Error("short write"), { code: "ENOSPC" });
  };
  syncBuiltinESMExports();
  await assert.rejects(load("scripts/package-offline-game.mjs"), { code: "ENOSPC" });
} finally {
  fs.writeFile = write;
  process.argv = argv;
  syncBuiltinESMExports();
}
assert.deepEqual(await contents(current), original);

// Fail the second packer after staging a different, valid first archive.
await fs.writeFile(resolve(layout.site, "runtime.html"), "changed");
const descriptor = await fs.readFile(second);
await fs.rm(second);
await assert.rejects(publish, /exited with code/);
assert.deepEqual(await contents(current), original);
assert.deepEqual(await fs.readdir(temporary), []);
await fs.writeFile(second, descriptor);

const rename = fs.rename;
let blockRestore = false;
let attempts = 0;
fs.rename = async (from, to) => {
  if (to === current && (basename(from).startsWith("import.staging-") || blockRestore)) {
    attempts++;
    throw Object.assign(new Error("destination busy"), { code: "EBUSY" });
  }
  return rename(from, to);
};
syncBuiltinESMExports();
try {
  await assert.rejects(publish, { code: "EBUSY" });
  assert.ok(attempts > 1);
  assert.deepEqual(await contents(current), original);
  assert.deepEqual(await fs.readdir(temporary), []);

  // If restoring is blocked too, a fresh invocation must recover before packing.
  blockRestore = true;
  await assert.rejects(publish, /Previous import packages retained/);
  assert.deepEqual(await contents(previous), original);
} finally {
  fs.rename = rename;
  syncBuiltinESMExports();
}
await fs.rm(second);
await assert.rejects(publish, /exited with code/);
assert.deepEqual(await contents(current), original);
await fs.writeFile(second, descriptor);
await publish();
assert.ok((await contents(current)).every(bytes => bytes.includes("changed")));
assert.deepEqual(await fs.readdir(temporary), []);

const importOnly = hostWorkspacePaths(layout.root, ["th128", "th143", "hsob"]);
await publishImportPackages(project, importOnly);
assert.deepEqual(await fs.readdir(current), []);
assert.deepEqual(await fs.readdir(temporary), []);
