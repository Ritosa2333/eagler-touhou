import { runtimeGenerationId, runtimeScriptReferences, verifyRuntimeGenerationDirectory } from "./runtime-generations.mjs";
import { RUNTIME_GENERATION_FILE } from "./contracts/runtime-generations.mjs";
import { createHash } from "node:crypto";
import { readdir, readFile, stat } from "node:fs/promises";
import { relative, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { PRODUCT_CONTENT } from "./content-definition.mjs";
import { HOST_PROTOCOL, PRODUCT_FEATURE_IDS, PRODUCT_GAMES, multiplayerProductIdForGame, runtimeAssetNames, sdlProgramFiles } from "./contracts/product-catalog.mjs";
import { extractGameDataLayout } from "./runtime-data-layout.mjs";
import { assertRuntimeDataShell } from "./runtime-data-provider.mjs";
import { assertRuntimeProtocolSources } from "./runtime-protocol-shell.mjs";
import { normalizeProductSelection } from "./product-selection.mjs";
import {loadCompiledContract} from './contracts/load-compiled-contract.mjs';
import {assertRuntimeFontAsset} from './contracts/runtime-fonts.mjs';

const {hasSdlRuntimeContract, inspectSdlRuntime} = await loadCompiledContract('sdl-runtime-identity');

export async function verifyRuntimeProgram(root, game, variant, files) {
  if (!hasSdlRuntimeContract(game)) return;
  const shared = sharesRuntime(game);
  const {wasm, loader} = shared ? {wasm: game + '.wasm', loader: game + '.mjs'}
    : sdlProgramFiles(game, path => Object.hasOwn(files, path));
  const multiplayer = variant === 'multiplayer';
  const context = game + '/' + variant + ': ';
  const read = async name => {
    const bytes = await readFile(resolve(root, name));
    if (files[name]?.bytes !== bytes.length || files[name].sha256 !== createHash('sha256').update(bytes).digest('hex')) {
      throw Error(context + 'Wrong executable identity for ' + name);
    }
    return bytes;
  };
  const [binary, glue, shell, metadata] = await Promise.all([wasm, loader, 'shell.mjs', 'manifest.json'].map(read));
  const manifest = JSON.parse(metadata);
  if (manifest.game !== game || manifest.protocol !== HOST_PROTOCOL) throw Error(context + 'Wrong runtime manifest');
  // Older shared TH09 packages predate the loader attestation. Once declared,
  // both digests must match, even if the directory inventory was rebuilt.
  const legacyShared = shared && !Object.hasOwn(manifest, 'execution');
  if (!legacyShared &&
      (files[wasm].sha256 !== manifest.execution?.sha256 || files[loader].sha256 !== manifest.execution?.loaderSha256)) {
    throw Error(context + 'Wrong runtime manifest or executable identity');
  }
  // TH09 chooses the mode at launch. Its handshake comes from version.json
  // even in older releases with separate normal and multiplayer directories.
  if (shared) {
    const version = JSON.parse(await read('version.json'));
    if (version.game !== game || version.build !== files[wasm].sha256.slice(0, 24)) {
      throw Error(context + 'Web Runtime game build does not match its execution');
    }
  } else {
    const product = multiplayer ? multiplayerProductIdForGame(game) : game;
    if ((manifest.product ?? game) !== product || manifest.profile !== (multiplayer ? 'multiplayer' : 'production') ||
        (manifest.variant ?? 'normal') !== variant || (manifest.features?.multiplayer ?? false) !== multiplayer) {
      throw Error(context + 'Wrong runtime manifest');
    }
    // Older TH10 shells use this override for the handshake. Native peers
    // always derive the same words from the WebAssembly digest.
    if (game === 'th10' && multiplayer && manifest.buildIdentity &&
        (typeof manifest.buildIdentity !== 'string' || manifest.buildIdentity.toLowerCase() !== files[wasm].sha256)) {
      throw Error(context + 'Multiplayer build identity does not match its execution');
    }
  }
  // TH075 and TH09 resolve the Wasm beside the Emscripten loader.
  // TH08 and TH10 fetch it in the shell and pass its bytes to the factory.
  const references = runtimeScriptReferences(shell.toString('utf8'));
  const isWasm = ref => /\.wasm(?:[?#]|$)/.test(ref.specifier);
  const fetched = references.filter(ref => ref.kind === 'fetch' && isWasm(ref));
  const wasmBindings = new Set();
  const urls = runtimeScriptReferences(glue.toString('utf8'), {wasmBindings})
    .filter(ref => ref.kind === 'URL' && isWasm(ref));
  const linked = shared || game === 'th075'
    ? !fetched.length && urls.length === 1 && [wasm, './' + wasm].includes(urls[0].specifier)
    : fetched.length === 1 && fetched[0].specifier === './' + wasm;
  if (!references.some(ref => ref.kind === 'ImportDeclaration' && ref.specifier === './' + loader) ||
      !linked) {
    throw Error(context + 'Runtime shell does not reference the selected program');
  }
  const profile = shared ? 'shared' : multiplayer ? 'multiplayer' : 'sdl3';
  const program = inspectSdlRuntime(binary, game, profile, manifest.features);
  if (!legacyShared) {
    // The shell may supply the bytes itself. The loader still binds the game,
    // practice and room entry points, independently of both file digests.
    const api = name => /^(?:th075|th09|sdl|graphics|application|practice|multiplayer|eagler_room_hud)_/.test(name);
    const expected = WebAssembly.Module.exports(program.wasm)
      .filter(item => item.kind === 'function' && api(item.name)).map(item => item.name);
    if (!isDeepStrictEqual(new Set(expected), new Set([...wasmBindings].filter(api)))) {
      throw Error(context + 'Runtime loader bindings do not match the executable');
    }
  }
}

export const LEGACY_RUNTIME_RELEASE_SCHEMA = "eagler-touhou/runtime-release/1";
export const RUNTIME_RELEASE_SCHEMA = "eagler-touhou/runtime-release/2";

const SHA256 = /^[a-f0-9]{64}$/i;
const LAYOUT = /^sha256-[a-f0-9]{64}$/i;

function isCanonicalRelativePath(value) {
  if (typeof value !== "string" || !value || value.startsWith("/") || value.includes("\\") || value.includes(":")) return false;
  const parts = value.split("/");
  return parts.every(part => part && part !== "." && part !== "..");
}

export function sharesRuntime(game) {
  const product = PRODUCT_GAMES[game];
  return !!product?.multiplayerRuntime && product.multiplayerRuntime === product.runtime;
}

export function assertSharedRuntimeShell(html, game) {
  if (/<meta\b[^>]*\bname=["']eagler-runtime-variant["']/i.test(html)) {
    throw new Error(`${game}: shared Runtime shell must take its mode at launch`);
  }
}

export function runtimeStem(game) {
  return game;
}

// Directory ports declare the features of the actual code build in their
// packaged manifest. Both direct site packaging and Runtime Release packaging
// must consume the same declaration instead of assuming a particular C++ adapter.
export async function directoryFeatureAttestation(game, build) {
  const manifest = JSON.parse(await readFile(resolve(build, "manifest.json"), "utf8"));
  if (manifest.game !== game || manifest.protocol !== "eagler-touhou/1") {
    throw new Error(`${game}: invalid directory Runtime manifest`);
  }
  return Object.fromEntries(["thprac", "languages", "focusHitbox"].map(feature => {
    const value = manifest.features?.[feature];
    if (value != null && typeof value !== "boolean") {
      throw new Error(`${game}: invalid directory Runtime feature attestation: ${feature}`);
    }
    return [feature, value === true];
  }));
}

// A directory runtime remains a closed, hash-identified code/resource set. It does
// not relax the old Emscripten contract or allow original EXE/DAT/DLL content.
export function runtimeFileNames(game, files, variant = "normal", {published = false} = {}) {
  const product = PRODUCT_GAMES[game], stem = runtimeStem(game);
  if (!files || typeof files !== "object" || Array.isArray(files)) throw new Error(`${game}: missing Runtime file identities`);
  const names = Object.keys(files);
  for(const name of names)assertRuntimeFontAsset(name);
  if (product?.runtimeFileLayout !== "directory") {
    const expected = [`${stem}.html`, `${stem}.js`, `${stem}.wasm`];
    if (JSON.stringify(names) !== JSON.stringify(expected)) throw new Error(`${game}: Runtime file set must be HTML/JS/WASM only`);
    return names;
  }
  const required = runtimeAssetNames(game, variant, path => Object.hasOwn(files, path));
  // Published th13 generations used this adapter before the context split.
  // New Runtime packages must supply the current adapter.
  const requiredFiles = published && game === 'th13' && !Object.hasOwn(files, 'context-attributes.mjs') &&
    Object.hasOwn(files, 'low-latency-canvas.mjs')
    ? required.map(name => name === 'context-attributes.mjs' ? 'low-latency-canvas.mjs' : name) : required;
  if (names.length > 2048 || requiredFiles.some(name => !Object.hasOwn(files, name))) throw new Error(`${game}: incomplete directory Runtime`);
  for (const name of names) {
    if (game === 'th128' && variant === 'multiplayer' && /^ports\/th128-mp\/site\/palettes\/cirno-0[1-6]\.bin$/.test(name)) continue;
    if (game === 'th03' && /^bgm\/akyu\/[0-9]{2}\.opus$/.test(name)) continue;
    if (product.runtimeFileTree === true && isCanonicalRelativePath(name) &&
        /^(?:[a-z0-9._-]+\/)*[a-z0-9._-]+\.(?:html|js|mjs|css|wasm|json|txt|png|jpe?g|webp|gif)$/i.test(name)) continue;
    if (!isCanonicalRelativePath(name) || !(
      name === `${stem}.html` || name === `${stem}.js` || name === "manifest.json" || name === "runtime-crash-reporter.js" ||
      /^[a-z0-9._-]+\.mjs$/i.test(name) ||
      /^[a-z0-9._-]+\.css$/i.test(name) ||
      /^[a-z0-9._-]+\.wasm$/i.test(name) ||
      /^[a-z0-9._-]+\.json$/i.test(name) ||
      (game === "th12" && name === "native-tables.bin") ||
      /^fonts\/[a-z0-9._-]+\.(?:bin|ttf|ttc|otf|woff2?)$/i.test(name)
    )) throw new Error(`${game}: forbidden directory Runtime file: ${name}`);
  }
  return names;
}

export function validateRuntimeReleaseManifest(manifest, { requiredGames } = {}) {
  if (!manifest || ![RUNTIME_RELEASE_SCHEMA, LEGACY_RUNTIME_RELEASE_SCHEMA].includes(manifest.schema) || manifest.protocol !== "eagler-touhou/1") {
    throw new Error("invalid Runtime Release manifest");
  }
  const required = new Set(normalizeProductSelection(requiredGames));
  const registered = Object.keys(PRODUCT_GAMES).filter(game => required.has(game) || Object.hasOwn(manifest.games ?? {}, game));
  if (!manifest.games || JSON.stringify(Object.keys(manifest.games)) !== JSON.stringify(registered)) {
    throw new Error(requiredGames === undefined
      ? "Runtime Release must contain every default game and selected opt-in games in canonical order"
      : "Runtime Release must contain the requested games in canonical order");
  }
  for (const game of registered) {
    const product = PRODUCT_GAMES[game];
    const entry = manifest.games[game];
    if (!entry || entry.dataProvider !== product.dataProvider || !LAYOUT.test(entry.dataLayout || "")) {
      throw new Error(`${game}: invalid Runtime Release data contract`);
    }
    if (!entry.runtime || typeof entry.runtime !== "object") throw new Error(`${game}: normal Runtime is missing`);
    const variants = [["runtime", entry.runtime]];
    if (product.multiplayerRuntime) {
      if (!entry.multiplayerRuntime || typeof entry.multiplayerRuntime !== "object") {
        throw new Error(`${game}: multiplayer Runtime is missing`);
      }
      if (entry.multiplayerRuntime.root === entry.runtime.root) {
        if (!sharesRuntime(game) || !isDeepStrictEqual(entry.multiplayerRuntime, entry.runtime)) {
          throw new Error(`${game}: invalid shared Runtime identity`);
        }
      } else {
        variants.push(["multiplayerRuntime", entry.multiplayerRuntime]);
      }
    } else if (entry.multiplayerRuntime != null) {
      throw new Error(`${game}: unexpected multiplayer Runtime`);
    }
    for (const [variant, runtime] of variants) {
      if (!isCanonicalRelativePath(runtime.root)) {
        throw new Error(`${game} ${variant}: invalid Runtime root`);
      }
      const expectedNames = runtimeFileNames(game, runtime.files, variant === "multiplayerRuntime" ? "multiplayer" : "normal");
      if (manifest.schema === RUNTIME_RELEASE_SCHEMA) {
        const expectedRoot = `runtime/${game}/${variant === "multiplayerRuntime" ? "multiplayer/" : ""}`;
        const files = expectedNames.map(path => ({ path, ...runtime.files[path] }));
        const generation = runtimeGenerationId(`${runtimeStem(game)}.html`, files);
        if (runtime.generation !== generation || runtime.root !== expectedRoot + generation) {
          throw new Error(`${game} ${variant}: invalid immutable Runtime root or generation`);
        }
      }
      for (const name of expectedNames) {
        const file = runtime.files[name];
        if (!file || !Number.isSafeInteger(file.bytes) || file.bytes <= 0 || !SHA256.test(file.sha256 || "")) {
          throw new Error(`${game} ${variant}: invalid identity for ${name}`);
        }
      }
    }
    if (entry.features == null || typeof entry.features !== "object") throw new Error(`${game}: Runtime feature attestation is missing`);
    for (const key of PRODUCT_FEATURE_IDS) {
      if (typeof entry.features[key] !== "boolean") throw new Error(`${game}: invalid Runtime feature ${key}`);
    }
  }
  return manifest;
}

export async function verifyRuntimeRelease(root, options) {
  const base = resolve(root);
  const manifest = validateRuntimeReleaseManifest(JSON.parse(await readFile(resolve(base, "runtime-release.json"), "utf8")), options);
  const expectedFiles = new Set(["runtime-release.json"]);
  for (const [game, entry] of Object.entries(manifest.games)) {
    const product = PRODUCT_GAMES[game];
    const variants = [["normal", entry.runtime], ...(entry.multiplayerRuntime && entry.multiplayerRuntime.root !== entry.runtime.root ? [["multiplayer", entry.multiplayerRuntime]] : [])];
    let normalLayout = null;
    for (const [variant, runtime] of variants) {
      const stem = runtimeStem(game);
      if (manifest.schema === RUNTIME_RELEASE_SCHEMA) {
        const groupRoot = runtime.root.slice(0, runtime.root.lastIndexOf("/") + 1);
        await verifyRuntimeGenerationDirectory(base, groupRoot, {
          generation: runtime.generation, entry: `${stem}.html`,
          files: Object.entries(runtime.files).map(([path, file]) => ({ path, ...file }))
            .sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0),
        });
        expectedFiles.add(`${runtime.root}/${RUNTIME_GENERATION_FILE}`);
      }
      const htmlSource = await readFile(resolve(base, runtime.root, `${stem}.html`), "utf8");
      assertRuntimeDataShell(htmlSource, game, variant);
      if (entry.multiplayerRuntime?.root === entry.runtime.root) assertSharedRuntimeShell(htmlSource, game);
      const protocolSources = [{ name: `${stem}.html`, source: htmlSource }];
      if (product.runtimeFileLayout === "directory") {
        for (const name of runtimeFileNames(game, runtime.files, variant)) {
          if (!/\.(?:html|m?js)$/i.test(name) || name === `${stem}.html`) continue;
          protocolSources.push({ name, source: await readFile(resolve(base, runtime.root, name), "utf8") });
        }
      }
      assertRuntimeProtocolSources(protocolSources, game, variant);
      for (const [name, identity] of Object.entries(runtime.files)) {
        const rel = `${runtime.root}/${name}`;
        expectedFiles.add(rel);
        const path = resolve(base, runtime.root, name);
        const info = await stat(path);
        if (!info.isFile() || info.size !== identity.bytes) throw new Error(`${game}: Runtime Release size mismatch: ${runtime.root}/${name}`);
        const bytes = await readFile(path);
        const sha256 = createHash("sha256").update(bytes).digest("hex");
        if (sha256 !== identity.sha256) throw new Error(`${game}: Runtime Release hash mismatch: ${runtime.root}/${name}`);
      }
      await verifyRuntimeProgram(resolve(base, runtime.root), game, variant, runtime.files);
      if (entry.dataProvider === "emscripten-preload") {
        const runtimeScript = await readFile(resolve(base, runtime.root, `${stem}.js`), "utf8");
        const layout = extractGameDataLayout(runtimeScript, game);
        if (layout.layout !== entry.dataLayout) {
          throw new Error(`${game} ${variant}: Runtime Release DATA layout does not match Runtime JS`);
        }
        if (normalLayout && (layout.layout !== normalLayout.layout || layout.bytes !== normalLayout.bytes)) {
          throw new Error(`${game}: normal and multiplayer Runtime DATA layouts differ`);
        }
        if (variant === "normal") normalLayout = layout;
      }
    }
    if (entry.dataProvider === "retail-memory" || entry.dataProvider === "original-files") {
      const declaredLayout = PRODUCT_CONTENT[game]?.dataLayout;
      if (!declaredLayout || entry.dataLayout !== declaredLayout) {
        throw new Error(`${game}: Runtime Release DATA layout does not match declared content`);
      }
    }
    if (product.features.focusHitbox && normalLayout) {
      const hasFocusHitbox = normalLayout.files.some(([path]) => path === "/eagler-hitbox.png");
      if (entry.features.focusHitbox !== hasFocusHitbox) {
        throw new Error(`${game}: focusHitbox capability does not match Runtime DATA layout`);
      }
    }
  }

  const actualFiles = new Set();
  async function walk(directory) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const path = resolve(directory, entry.name);
      const rel = relative(base, path).replaceAll("\\", "/");
      if (!isCanonicalRelativePath(rel)) throw new Error(`Runtime Release contains invalid path: ${rel}`);
      if (entry.isSymbolicLink()) throw new Error(`Runtime Release must not contain symlinks: ${rel}`);
      if (entry.isDirectory()) await walk(path);
      else if (entry.isFile()) actualFiles.add(rel);
      else throw new Error(`Runtime Release contains unsupported filesystem entry: ${rel}`);
    }
  }
  await walk(base);
  const unexpected = [...actualFiles].filter(path => !expectedFiles.has(path)).sort();
  const missing = [...expectedFiles].filter(path => !actualFiles.has(path)).sort();
  if (unexpected.length || missing.length) {
    throw new Error(`Runtime Release file set mismatch${unexpected.length ? `; unexpected=${unexpected.join(",")}` : ""}${missing.length ? `; missing=${missing.join(",")}` : ""}`);
  }
  return manifest;
}
