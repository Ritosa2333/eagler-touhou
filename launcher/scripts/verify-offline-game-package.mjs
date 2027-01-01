#!/usr/bin/env node
import { createHash } from "node:crypto";
import { openAsBlob } from "node:fs";
import { resolve } from "node:path";
import { FORMAL_PACKAGE_GAMES } from "../lib/product-selection.mjs";
import { verifyOfflinePackageIndex } from "../package/package-zip.mjs";
import { verifyStoredZipEntry } from "../package/stored-zip.mjs";

const input = process.argv[2] ? resolve(process.argv[2]) : null;
const expectedGame = String(process.argv[3] || "").toLowerCase();
if (!input || !FORMAL_PACKAGE_GAMES.includes(expectedGame)) {
  throw new Error("usage: node scripts/verify-offline-game-package.mjs <package.zip> <downloadable game>");
}

const archive = await openAsBlob(input);
const { descriptor, entries } = await verifyOfflinePackageIndex(archive, expectedGame);
for (const [fileId, declaration] of Object.entries(descriptor.files)) {
  const hash = createHash("sha256");
  await verifyStoredZipEntry(archive, entries.get(declaration.source), chunk => { hash.update(chunk); });
  const sha256 = hash.digest("hex");
  if (sha256 !== declaration.sha256) throw new Error(`${expectedGame}: sha256 mismatch for ${fileId}`);
}
console.log(JSON.stringify({
  game: expectedGame,
  revision: descriptor.revision,
  files: Object.keys(descriptor.files).length,
  archiveBytes: archive.size,
  verified: true,
}));
