import {test} from 'vitest';
import assert from "node:assert/strict";
import {
  APP_SHELL_CONTRACT_SCHEMA,
  assertAppShellContract,
  createAppShellContract,
  deploymentAppShellPatterns,
  isRepositoryAppShellInput,
  runtimeAppShellPaths,
} from "../lib/app-shell-policy.mjs";
import { APP_SHELL_FILES, FRONTEND_PACKAGE_FILES } from "../lib/frontend-manifest.mjs";

const catalog = {
  games: {
    th06: {
      runtime: "runtime/th06/th06.html?hosted=1&v=a",
      multiplayerRuntime: "runtime/th06/multiplayer/th06.html?hosted=1&v=b",
    },
    th07: {
      runtime: "runtime/th07/th07.html?hosted=1&v=c",
    },
  },
};

test("the deployment adds artwork but keeps games and retired pages out of the shell", () => {
  assert.deepEqual(deploymentAppShellPatterns({
    games: ["th06", "th07"],
    hostArtwork: ["th06-card.webp"],
  }), ["assets/th06-card.webp"]);

  assert.equal(isRepositoryAppShellInput("src/app-shell-sw.js"), true);
  assert.equal(isRepositoryAppShellInput("app.js"), false);
  assert.equal(isRepositoryAppShellInput("runtime/th07/th07.js"), false);
  assert.equal(FRONTEND_PACKAGE_FILES.includes("app-shell-sw.js"), false,
    "generated Service Worker must never be a repository-owned frontend source file");
  assert.equal(FRONTEND_PACKAGE_FILES.includes("migrate.html"), false,
    "retired origin migration must not be published");
  assert.equal(APP_SHELL_FILES.includes("migrate.html"), false,
    "origin migration must bypass the App Shell cache");
  assert.equal(FRONTEND_PACKAGE_FILES.includes("legacy-mount-retirement-sw.js"), true,
    "former Service Worker scope must have a published retirement script");
  assert.equal(APP_SHELL_FILES.includes("legacy-mount-retirement-sw.js"), false,
    "retirement worker must not enter the current App Shell cache");
});

test("a version 1 shell must include the ordinary and multiplayer programs", () => {
  const runtimePaths = [
    ...["th06.html", "th06.js", "th06.wasm", "manifest.json"].flatMap(file => [
      `runtime/th06/${file}`,
      `runtime/th06/multiplayer/${file}`,
    ]),
    ...["th07.html", "th07.js", "th07.wasm", "manifest.json"].map(file => `runtime/th07/${file}`),
  ];
  assert.deepEqual(new Set(runtimeAppShellPaths(catalog)), new Set(runtimePaths));

  const oldContract = {
    schema: "eagler-touhou/app-shell/1",
    buildId: "a".repeat(20),
    entries: ["./", ...APP_SHELL_FILES, ...runtimePaths],
  };
  assert.doesNotThrow(() => assertAppShellContract(oldContract, catalog));
  for (const missing of ["runtime/th07/th07.wasm", "runtime/th06/multiplayer/th06.wasm"]) {
    const entries = oldContract.entries.filter(path => path !== missing);
    assert.throws(() => assertAppShellContract({ ...oldContract, entries }, catalog), /omits Runtime/);
  }
});

test("a hosted version 2 shell identifies the runtime manifest without precaching games", () => {
  const runtimeManifest = { path: "runtime-manifest.json", sha256: "c".repeat(64) };
  const published = { ...catalog, shared: { runtimeManifest: runtimeManifest.path } };
  const shell = createAppShellContract({
    buildId: "b".repeat(20),
    manifestEntries: ["./", ...APP_SHELL_FILES].map(url => ({ url, revision: "0".repeat(32) })),
    runtimeManifest,
  });
  assert.equal(shell.schema, APP_SHELL_CONTRACT_SCHEMA);
  assert.deepEqual(shell.runtimeManifest, runtimeManifest);
  assert.doesNotThrow(() => assertAppShellContract(shell, published));
  assert.throws(() => assertAppShellContract({ ...shell, runtimeManifest: null }, published), /omits the Runtime Manifest identity/);
  for (const extra of ["runtime/th07/th07.wasm", "runtime/th06/multiplayer/manifest.json", runtimeManifest.path]) {
    const entries = [...shell.entries, extra];
    assert.throws(() => assertAppShellContract({ ...shell, entries }, published), /Runtime files\/pointer must not enter shell precache/);
  }
});
