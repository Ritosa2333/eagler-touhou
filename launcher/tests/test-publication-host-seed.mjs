import {test} from 'vitest';
import assert from "node:assert/strict";
import { createPublicationHostSeed, createImportOnlyGameEntry, publishedTh13Languages, publishedTh16Languages } from "../lib/publication-host-seed.mjs";
import { PRODUCT_CONTENT } from "../lib/content-definition.mjs";
import { normalizeProductSelection } from "../lib/product-selection.mjs";

test("th13 only offers the verified translation for the original Japanese-only external package", () => {
  const game = {
    package: {descriptor: "th13.package.json", revision: "1e91ee0da7e6ec5c"},
    languages: [], languageOptions: [{id: "ja", title: "日本語", pack: null}],
  };
  const host = {profile: "web-release-runtime-font-raster", shared: {resourceMode: "external"}, games: {th13: game}};
  const path = "/games/th13/language/lang_zh-hans-e6517b4255949f41.zip";
  const file = {bytes: 9013003, sha256: "e6517b4255949f4115da2bb92bd620f785a63d6cd9e1e0e85714c422f2b7919b"};
  const inventory = {[path]: file};
  assert.deepEqual(publishedTh13Languages(host), []);
  assert.deepEqual(publishedTh13Languages(host, {}), []);
  assert.deepEqual(publishedTh13Languages(host, {[path]: {...file, bytes: file.bytes - 1}}), []);
  assert.deepEqual(publishedTh13Languages(host, {[path]: {...file, sha256: file.sha256.slice(0, 16) + "0".repeat(48)}}), []);
  const packs = publishedTh13Languages(host, inventory);
  assert.deepEqual(packs.map(({id, pack}) => [id, pack]), [["lang_zh-hans", {
    url: path.slice(1), ...file, runtimeVersion: "independent", files: 109,
  }]]);
  assert.deepEqual(publishedTh13Languages({...host, shared: {resourceMode: "hosted"}}, inventory), []);
  game.languages = packs;
  assert.deepEqual(publishedTh13Languages(host, inventory), []);
  game.languages = [];
  game.package.revision = "0000000000000000";
  assert.deepEqual(publishedTh13Languages(host, inventory), []);
});

test("only migrate the Japanese-only external th16 release on the official sites", () => {
  const game = {
    package: {descriptor: "th16.package.json", revision: "673939f668c30d7e"},
    languages: [], languageOptions: [{id: "ja", title: "日本語", pack: null}],
  };
  const host = {shared: {resourceMode: "external"}, games: {th16: game}};
  const site = "sha256-39244c220d1d93428fc4adcc3a6b48a22242a8b18570671244e89de254b9674d";
  const packs = publishedTh16Languages(host, site);
  assert.deepEqual(packs.map(item => item.id), ["lang_en", "lang_zh-hans"]);
  assert.deepEqual(publishedTh16Languages(host, "sha256-5ef8b4626dca967cff294417351f8ab8dceefa566b30b042b53104b7dd536da3"), packs);
  assert.deepEqual(publishedTh16Languages(host, "sha256-other"), []);
  assert.deepEqual(publishedTh16Languages({...host, shared: {resourceMode: "hosted"}}, site), []);
  game.languages = packs;
  assert.deepEqual(publishedTh16Languages(host, site), []);
  game.languages = [];
  game.package.revision = "0000000000000000";
  assert.deepEqual(publishedTh16Languages(host, site), []);
});

test("publication host seed", async () => {
/** L0 release/dev isolation contract.
 * Preconditions: static product declarations only. Mutation: none.
 * Proves: publication Host seeds contain no workstation paths or generated identity.
 * Does NOT prove: package construction, Runtime build, or deployment. */




const seed = createPublicationHostSeed("web-release-test");
const th143=createImportOnlyGameEntry('th143','runtime/th143/generation/th143.html',{thprac:true});
assert.equal(th143.gameData.path,'th143.dat');
assert.equal(th143.gameData.bytes,65492098);
assert.equal(th143.gameData.sha256,'71b4b7025d8e0a949423fec16970433bbb1deea4ef0641808bde153822d69918');
assert.deepEqual(th143.languageOptions,[{id:'ja',title:'日本語',pack:null}]);
assert.equal(th143.package,undefined,'first import publication has no downloadable original-game package');
assert.equal(seed.profile, "web-release-test");
assert.deepEqual(Object.keys(seed.games), Object.keys(PRODUCT_CONTENT));
assert.ok(normalizeProductSelection().includes("th14"));
assert.deepEqual(normalizeProductSelection("th14"), ["th14"]);
const selected = createPublicationHostSeed("web-release-test", ["th14"]);
assert.deepEqual(Object.keys(selected.games), ["th14"]);
assert.equal(selected.games.th14.gameData.path, "th14.dat");
assert.throws(() => createPublicationHostSeed("web-release-test", ["unknown"]), /content declaration is missing/);
const serialized = JSON.stringify(seed);
for (const forbidden of ["../", "build-web", "artifacts/", "archive/", "dist/"]) {
  assert.ok(!serialized.includes(forbidden), `publication seed contains local path: ${forbidden}`);
}
for (const [game, entry] of Object.entries(seed.games)) {
  assert.equal(entry.runtime, undefined);
  assert.equal(entry.gameData.bytes, PRODUCT_CONTENT[game].importIdentity?.bytes);
  assert.equal(entry.gameData.sha256, PRODUCT_CONTENT[game].importIdentity?.sha256);
  for (const pack of Object.values(entry.music)) assert.equal(pack.base, undefined);
}
assert.throws(() => createPublicationHostSeed("web-development"), /non-development profile/);
console.log("Publication Host seed isolation: PASS");
});
