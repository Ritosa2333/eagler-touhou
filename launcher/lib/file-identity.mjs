import { createHash } from "node:crypto";
import { lstat, open } from "node:fs/promises";
import { resolve } from "node:path";

const unchanged = (a, b) => ["dev", "ino", "size", "mtimeNs", "ctimeNs"].every(key => a[key] === b[key]);

/** Command-local digest reuse. Never persists trust across publications. */
export function createFileIdentityReader() {
  const verified = new Map();
  return async function fileIdentity(path) {
    path = resolve(path);
    const before = await lstat(path, {bigint: true});
    if (!before.isFile()) throw new Error(`Publication input must be an ordinary file: ${path}`);
    const cached = verified.get(path);
    if (cached && unchanged(before, cached.info)) return cached.identity;
    const file = await open(path, "r");
    try {
      if (!unchanged(before, await file.stat({bigint: true}))) throw new Error(`Publication input changed: ${path}`);
      const hash = createHash("sha256");
      let bytes = 0;
      for await (const chunk of file.createReadStream({autoClose: false, highWaterMark: 1024 * 1024})) {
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
