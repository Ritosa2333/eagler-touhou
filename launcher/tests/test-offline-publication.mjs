import { test } from "vitest";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { strToU8, zipSync } from "fflate";
import { nodeHostExecutable } from "../lib/node-runtime.mjs";
import { parsePackageZip } from "../package/package-zip.mjs";
import { offlineDescriptor, payload, writeOfflineSite } from "./support/offline-package.mjs";

async function fixture({ onTestFinished }) {
  const root = await mkdtemp(join(tmpdir(), "eagler-offline-publication-"));
  onTestFinished(() => rm(root, { recursive: true, force: true }));
  const site = join(root, "site");
  const archive = join(root, "out.zip");
  const run = (command, args, tz = "Etc/UTC") => spawnSync(nodeHostExecutable(), ["scripts/" + command + ".mjs", ...args], {
    encoding: "utf8", windowsHide: true, env: { ...process.env, TZ: tz },
  });
  return {
    site, archive,
    publish: (game, ...args) => run("package-offline-game", [site, game, archive, ...args]),
    publishDefault: (game, tz) => run("package-offline-game", [site, game, "--deflate"], tz),
    verify: game => run("verify-offline-game-package", [archive, game]),
    read: async () => parsePackageZip(new Blob([await readFile(archive)])),
  };
}

function success(result) {
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

function rejection(result, reason) {
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, reason);
}

for (const game of ["th06", "th075", "thsss"]) {
  test("offline publication and verification round-trip " + game, async context => {
    const { site, publish, read, verify } = await fixture(context);
    await writeOfflineSite(site, [game]);
    for (const deflate of [false, true]) {
      const published = success(publish(game, ...(deflate ? ["--deflate"] : [])));
      const parsed = await read();
      assert.equal(parsed.entries.get("package.json").method, deflate ? 8 : 0);
      assert.equal(await parsed.files.get("entry").blob.text(), "content");
      assert.deepEqual(success(verify(game)), {
        game, revision: published.revision, files: 1, archiveBytes: published.archiveBytes, verified: true,
      });
    }
  });
}

test("republishing a changed source replaces its identity, even at the same length", async context => {
  const { site, publishDefault, publish, read } = await fixture(context);
  await writeOfflineSite(site, ["th06"]);
  const first = success(publishDefault("TH06"));
  assert.equal(dirname(first.output), dirname(site));
  assert.equal(first.method, "DEFLATE");
  const bytes = await readFile(first.output);
  assert.ok(bytes.length > 0);
  const retry = success(publishDefault("th06", "Asia/Tokyo"));
  assert.equal(retry.output, first.output, "unchanged input keeps its archive name across time zones");
  assert.deepEqual(await readFile(retry.output), bytes);
  await writeFile(join(site, "runtime.html"), "changed");
  const second = success(publish("th06"));
  const changed = await read();
  assert.equal(await changed.files.get("entry").blob.text(), "changed");
  assert.equal(changed.descriptor.files.entry.bytes, 7);
  assert.equal(changed.descriptor.files.entry.sha256, createHash("sha256").update("changed").digest("hex"));
  assert.notEqual(second.revision, first.revision);
});

test("both commands reject unknown, multiplayer and import-only IDs before reading files", async context => {
  const { publish, verify } = await fixture(context);
  for (const game of ["th99", "th07mp", "th128", "th143", "hsob"]) {
    rejection(publish(game), /downloadable game/);
    rejection(verify(game), /downloadable game/);
  }
});

test("an independent archive cannot change its game, omit a file or replace declared bytes", async context => {
  const { site, archive, publish, verify } = await fixture(context);
  await writeOfflineSite(site, ["th06"]);
  await writeFile(join(site, "th06.package.json"), JSON.stringify(offlineDescriptor("th07")));
  rejection(publish("th06"), /game mismatch/);
  for (const [game, bytes, reason] of [
    ["th07", payload, /game mismatch/],
    ["th06", null, /missing declared file/],
    ["th06", Buffer.from("short"), /byte length mismatch/],
    ["th06", Buffer.from("changed"), /sha256 mismatch/],
  ]) {
    const entries = { "package.json": strToU8(JSON.stringify(offlineDescriptor(game))) };
    if (bytes) entries["runtime.html"] = bytes;
    await writeFile(archive, zipSync(entries));
    rejection(verify("th06"), reason);
  }
  await writeFile(archive, zipSync({
    "package.json": strToU8(JSON.stringify(offlineDescriptor("th06"))),
    "runtime.html": payload, "th075/runtime.html": payload,
  }));
  rejection(verify("th06"), /undeclared file th075\/runtime\.html/);
});

test("offline verification handles empty members and checks stored payload CRC", async context => {
  const { archive, verify } = await fixture(context);
  const descriptor = offlineDescriptor("th06");
  descriptor.files.empty = {
    source: "empty.dat", target: "/empty.dat", revision: "empty",
    bytes: 0, sha256: createHash("sha256").digest("hex"),
  };
  descriptor.base.files.push("empty");
  for (const level of [9, 0]) {
    const zip = Buffer.from(zipSync({
      "package.json": strToU8(JSON.stringify(descriptor)),
      "runtime.html": payload, "empty.dat": new Uint8Array(),
    }, { level }));
    await writeFile(archive, zip);
    assert.equal(success(verify("th06")).files, 2);
    if (level === 0) {
      const offset = zip.indexOf(payload);
      assert.ok(offset >= 0);
      zip[offset] ^= 1;
      await writeFile(archive, zip);
      rejection(verify("th06"), /runtime.html: ZIP CRC32 mismatch/);
    }
  }
});
