import {test} from 'vitest';
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile, stat, utimes, rename } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {createFileIdentityReader} from "../lib/file-identity.mjs";
import {frontendReuseIdentities} from "../lib/react-frontend-artifact.mjs";
import { writeReleaseManifest, verifyReleaseManifest, fileSetIdentity } from "../lib/release-manifest.mjs";

test("release manifest", async () => {
/** L2 artifact test. Preconditions: synthetic local files only. Mutations:
 * rewrite each fixture component in a fresh temporary directory. Proves:
 * identity, inventory and checksum tampering fails. Not source-build proof. */







const track = { bytes: 4, sha256: "a".repeat(64) };
const set = fileSetIdentity(["track.ogg"], [track]);
assert.deepEqual(set.sizes, [4]);
assert.notEqual(set.version, fileSetIdentity(["track.ogg"], [{ ...track, sha256: "b".repeat(64) }]).version);
assert.throws(() => fileSetIdentity(["track.ogg", "track.ogg"], [track, track]), /invalid content set/);
assert.throws(() => fileSetIdentity(["track.ogg"], [{ ...track, bytes: 0 }]), /invalid content identity/);

const root = await mkdtemp(join(tmpdir(), "eagler-release-manifest-"));
try {
const payload = Buffer.from("release fixture");
await writeFile(join(root, "runtime.wasm"), payload);
const deployment = {
  format: "eagler-touhou-deployment/1",
  releaseManifest: "release-manifest.json",
  files: [{
    path: "runtime.wasm",
    bytes: payload.length,
    sha256: createHash("sha256").update(payload).digest("hex"),
  }],
};
const deploymentText = JSON.stringify(deployment);
await writeFile(join(root, "deployment.json"), deploymentText);
const manifest = await writeReleaseManifest(root, {
  profile: "test",
  sources: { fixture: { revision: "synthetic", sha256: "fixture-only" } },
});
assert.equal((await verifyReleaseManifest(root)).releaseId, manifest.releaseId);
for (const [name, replacement, pattern] of [
  ["runtime.wasm", Buffer.from("tampered payload"), /release file mismatch/],
  ["deployment.json", `${deploymentText} `, /deployment identity mismatch/],
  ["checksums.txt", "", /checksum list mismatch/],
  ["release-manifest.json", JSON.stringify({ ...manifest, profile: "tampered" }), /manifest identity mismatch/],
]) {
  const original = await readFile(join(root, name));
  await writeFile(join(root, name), replacement);
  await assert.rejects(() => verifyReleaseManifest(root), pattern);
  await writeFile(join(root, name), original);
}
assert.equal((await verifyReleaseManifest(root)).releaseId, manifest.releaseId);
} finally {
  await rm(root, { recursive: true, force: true });
}
console.log("Release manifest L2: PASS (four tamper cases; fixture cleaned)");
});

test("publication digests invalidate on same-size edits and atomic replacement", async () => {
  const directory = await mkdtemp(join(tmpdir(), "eagler-file-identity-"));
  try {
    const path = join(directory, "runtime.wasm");
    const payload = Buffer.alloc(3 * 1024 * 1024 + 7, 42);
    await writeFile(path, payload);
    const readIdentity = createFileIdentityReader();
    const original = await readIdentity(path);
    assert.deepEqual(original, {bytes: payload.length, sha256: createHash("sha256").update(payload).digest("hex")});
    assert.equal(await readIdentity(path), original, "unchanged files reuse only the digest");
    const times = await stat(path);
    payload[0] = 43;
    await writeFile(path, payload);
    await utimes(path, times.atime, times.mtime);
    const edited = await readIdentity(path);
    assert.notEqual(edited.sha256, original.sha256, "restoring mtime must not hide an edit");
    await writeFile(join(directory, "replacement"), Buffer.alloc(payload.length, 44));
    await rename(join(directory, "replacement"), path);
    assert.notEqual((await readIdentity(path)).sha256, edited.sha256);
    const inherited = await readIdentity(path);
    const trusted = createFileIdentityReader({verifiedIdentities: new Map([[path, inherited]])});
    assert.equal(await trusted(path), inherited);
    await writeFile(path, "truncated inherited program");
    await assert.rejects(trusted(path), /Verified publication input changed/);
    await assert.rejects(readIdentity(directory), /ordinary file/);
    await rm(path);
    await assert.rejects(readIdentity(path), {code: "ENOENT"});
  } finally {await rm(directory, {recursive: true, force: true});}
});

test("frontend reuse excludes every file the overlay can replace", () => {
  const source = join(tmpdir(), "verified-base"), candidate = join(tmpdir(), "frontend-candidate");
  const changed = ["assets/old.js", "assets/new.js", "assets/donation.webp", "host-manifest.json",
    "release-catalog.json", "th16.package.json", "runtime/th08/th08.html"];
  const unchanged = ["runtime/th08/" + "a".repeat(64) + "/shell.mjs", "native/game.zip"];
  const paths = [...changed, ...unchanged];
  const release = {files: paths.map(path => ({path, bytes: 10, sha256: "b".repeat(64)}))};
  const identities = frontendReuseIdentities(release,
    [{packageFiles: ["assets/old.js"]}, {packageFiles: ["assets/new.js"]}], [source, candidate]);
  for (const root of [source, candidate]) {
    for (const path of changed) assert.equal(identities.has(join(root, path)), false, path);
    for (const path of unchanged) assert.deepEqual(identities.get(join(root, path)), {bytes: 10, sha256: "b".repeat(64)});
  }
});
