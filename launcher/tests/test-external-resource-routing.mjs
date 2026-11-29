import {test} from 'vitest';
import assert from "node:assert/strict";
import {
  isSiteOwnedSharedFont,
  validateExternalResourceFinalUrl,
  validateExternalResourceRedirect,
} from "../lib/external-resource-routing.mjs";

test('site-owned shared fonts require known mounts and matching publication identities', () => {
  const sha256 = 'a'.repeat(64);
  const file = {source: 'assets/fonts/ume-gothic-aaaaaaaaaaaaaaaa.ttc', target: '/msgothic.ttc', bytes: 100, sha256, revision: sha256.slice(0,16)};
  const owned = {path: file.source, bytes: file.bytes, sha256};
  assert.equal(isSiteOwnedSharedFont(file, owned, ['/msgothic.ttc']), true);
  assert.equal(isSiteOwnedSharedFont(file, owned), true);
  assert.equal(isSiteOwnedSharedFont(file, undefined, ['/msgothic.ttc']), false);
  assert.equal(isSiteOwnedSharedFont(file, {...owned, sha256: 'b'.repeat(64)}, ['/msgothic.ttc']), false);
  assert.equal(isSiteOwnedSharedFont(file, owned, []), false);
  assert.equal(isSiteOwnedSharedFont({...file, target: '/th12.dat'}, owned, ['/msgothic.ttc']), false);
  assert.equal(isSiteOwnedSharedFont({...file, source: 'assets/fonts/game.dat'}, {...owned, path: 'assets/fonts/game.dat'}, ['/msgothic.ttc']), false);
});

test("external resource routing", async () => {
const request = "https://play.example.com/games/th08/th08.data?v=revision";
assert.equal(
  validateExternalResourceRedirect(request, {
    status: 307,
    location: "https://asset.example.com/games/th08/th08.data?v=revision",
  }).href,
  "https://asset.example.com/games/th08/th08.data?v=revision",
);
assert.equal(
  validateExternalResourceFinalUrl(request, "https://asset.example.com/games/th08/th08.data?v=revision").href,
  "https://asset.example.com/games/th08/th08.data?v=revision",
);

assert.throws(() => validateExternalResourceRedirect(request, {
  status: 308,
  location: "https://asset.example.com/games/th08/th08.data?v=revision",
}), /expected 307/);
assert.throws(() => validateExternalResourceRedirect(request, {
  status: 307,
  location: "https://asset.example.com/games/th07/th07.data?v=revision",
}), /preserve the Package path and query/);
assert.throws(() => validateExternalResourceRedirect(request, {
  status: 307,
  location: "https://asset.example.com/games/th08/th08.data?v=other",
}), /preserve the Package path and query/);
assert.throws(() => validateExternalResourceRedirect(request, {
  status: 307,
  location: "https://play.example.com/games/th08/th08.data?v=revision",
}), /different HTTPS Origin/);
assert.throws(() => validateExternalResourceFinalUrl(
  request,
  "http://asset.example.com/games/th08/th08.data?v=revision",
), /different HTTPS Origin/);

console.log("External resource routing contract: PASS");
});
