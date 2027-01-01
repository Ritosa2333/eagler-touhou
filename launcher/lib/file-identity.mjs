import { createHash } from "node:crypto";
import { lstat, open, readdir } from "node:fs/promises";
import { resolve } from "node:path";

const unchanged = (a, b) => ["dev", "ino", "size", "mtimeNs", "ctimeNs"].every(key => a[key] === b[key]);

/** Command-local digest reuse. Never persists trust across publications. */
export function createFileIdentityReader({verifiedIdentities = new Map()} = {}) {
  const verified = new Map();
  return async function fileIdentity(path) {
    path = resolve(path);
    const before = await lstat(path, {bigint: true});
    if (!before.isFile()) throw new Error(`Publication input must be an ordinary file: ${path}`);
    // The caller may explicitly inherit immutable bytes from a verified release.
    const inherited = verifiedIdentities.get(path);
    if (inherited) {
      if (before.size !== BigInt(inherited.bytes)) throw new Error(`Verified publication input changed: ${path}`);
      return inherited;
    }
    const cached = verified.get(path);
    if (cached && unchanged(before, cached.info)) return cached.identity;
    const file = await open(path, "r");
    try {
      if (!unchanged(before, await file.stat({bigint: true}))) throw new Error(`Publication input changed: ${path}`);
      const hash = createHash("sha256");
      let bytes = 0;
      const highWaterMark = Math.max(1, Math.min(1024 * 1024, Number(before.size)));
      for await (const chunk of file.createReadStream({autoClose: false, highWaterMark})) {
        bytes += chunk.length;
        hash.update(chunk);
      }
      if (BigInt(bytes) !== before.size || !unchanged(before, await file.stat({bigint: true})) ||
          !unchanged(before, await lstat(path, {bigint: true}))) throw new Error(`Publication input changed: ${path}`);
      const identity = Object.freeze({bytes, sha256: hash.digest("hex")});
      verified.set(path, {info: before, identity});
      return identity;
    } finally {await file.close();}
  };
}

/** Compare a finished publication with its declared files, including its sidecars. */
export async function assertPublicationFileSet(directory, paths, label) {
  const expected = new Set(paths);
  async function walk(path = "") {
    for (const item of await readdir(resolve(directory, path), { withFileTypes: true })) {
      const name = path + item.name;
      if (item.isDirectory()) await walk(name + "/");
      else if (!item.isFile() || !expected.delete(name)) throw new Error(`Unexpected ${label} file: ${name}`);
    }
  }
  await walk();
  if (expected.size) throw new Error(`Missing ${label} files: ${[...expected]}`);
}
