// Bundle the browser host into the directory runtime eagler-touhou accepts.
// esbuild minifies every hand-written module and the Emscripten loader into
// one shell.mjs. The game and runtime stay in THSSS.Browser.wasm.
//
//   dotnet publish THSSS.Browser/THSSS.Browser.csproj -c Release
//   npm install
//   npm run stage:eagler

import {installRuntime} from '../../../tools/build/install-runtime.mjs';
import * as esbuild from "esbuild";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, symlinkSync } from "node:fs";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { cardName, checkOutput, runtimePaths, verifyRuntime } from "../scripts/runtime-directory.mjs";

const browser = dirname(fileURLToPath(import.meta.url));
const repo = resolve(browser, "..");
const {publish, output} = runtimePaths();
const wwwroot = resolve(browser, "wwwroot");
// Pre-converted Launcher card (README/card-artwork.png → README/thsss-card.webp).
const cardArtwork = resolve(repo, "README", "thsss-card.webp");
const allowed = name =>
  name === "thsss.html" || name === "manifest.json" ||
  /^[a-z0-9._-]+\.mjs$/i.test(name) ||
  /^[a-z0-9._-]+\.css$/i.test(name) ||
  /^[a-z0-9._-]+\.wasm$/i.test(name) ||
  /^[a-z0-9._-]+\.json$/i.test(name) ||
  /^fonts\/[a-z0-9._-]+\.(?:bin|woff2?)$/i.test(name);

const sha256 = bytes => createHash("sha256").update(bytes).digest("hex");

const payload = new Map();
const files = {};
function put(name, bytes) {
  if (!allowed(name)) throw new Error(`staged name is not a directory runtime file: ${name}`);
  if (Object.hasOwn(files, name)) throw new Error(`duplicate staged file: ${name}`);
  payload.set(name, bytes);
  files[name] = { bytes: bytes.length, sha256: sha256(bytes) };
}

async function text(path) {
  return readFile(path, "utf8");
}

function stripMap(source) {
  return source.replaceAll(/^[ \t]*\/\/# sourceMappingURL=.*\r?\n?/gm, "");
}

function bundleSources(moduleJs) {
  const requireLine = 'nodeCrypto = require("node:crypto");';
  if (!moduleJs.includes(requireLine)) throw new Error("Emscripten loader no longer requires node:crypto");
  // The call sits in a Node-only branch. Leaving require() would become an
  // import of a module the browser runtime is not allowed to reference.
  moduleJs = moduleJs.replace(requireLine, "nodeCrypto = undefined;");

  let main = stripMap((sources.main).replaceAll("\r\n", "\n"));
  const shaderImport = 'import { putRuntimeFile } from "./runtime-files.mjs";';
  if (!main.includes(shaderImport)) throw new Error("main.js no longer imports the runtime file helper");
  main = main.replace(shaderImport, `import { shaderSource } from "./shaders.mjs";\n${shaderImport}`);
  const shaderLoader = `async function loadShader(path) {
  const response = await fetch(new URL(path, document.baseURI));
  if (!response.ok) {
    throw new Error("Missing shader " + path);
  }
  return response.text();
}`;
  const embeddedLoader = `async function loadShader(path) {
  const name = path.slice(path.lastIndexOf("/") + 1);
  const text = shaderSource[name];
  if (typeof text !== "string") throw new Error("Missing shader " + path);
  return text;
}`;
  if (!main.includes(shaderLoader)) throw new Error("main.js shader loader changed; update the stager");
  main = main.replace(shaderLoader, embeddedLoader);
  return { moduleJs, main };
}

const sources = {};
const wasm = await readFile(resolve(publish, "THSSS.Browser.wasm"));
if (wasm.length < 4 || wasm[0] !== 0 || wasm[1] !== 0x61 || wasm[2] !== 0x73 || wasm[3] !== 0x6d) {
  throw new Error("published THSSS.Browser.wasm is not a wasm module");
}
put("THSSS.Browser.wasm", wasm);

const moduleJs = stripMap(await text(resolve(publish, "THSSS.Browser.js")));
if (!moduleJs.includes("export default createThsssModule")) {
  throw new Error("published THSSS.Browser.js is not the ES module loader");
}
sources.main = await text(resolve(wwwroot, "main.js"));
const rewritten = bundleSources(moduleJs);

const shaderNames = ["Filter.vert", "Filter.frag", "Blur.vert", "Blur.frag", "Warp.vert", "Warp.frag"];
const shaderSource = {};
for (const name of shaderNames) shaderSource[name] = await text(resolve(wwwroot, "shaders", name));

const temp = await mkdtemp(resolve(tmpdir(), "thsss-shell-"));
try {
  const graph = {
    "shell.mjs": await text(resolve(wwwroot, "shell.mjs")),
    "host/input/key-owners.mjs": await text(resolve(wwwroot, "host/input/key-owners.mjs")),
    "host/input/touch-movement.mjs": await text(resolve(wwwroot, "host/input/touch-movement.mjs")),
    "host/input/menu-gestures.mjs": await text(resolve(wwwroot, "host/input/menu-gestures.mjs")),
    "host/input/touch-bridge.mjs": await text(resolve(wwwroot, "host/input/touch-bridge.mjs")),
    "host/input/canvas-direct-touch.mjs": await text(resolve(wwwroot, "host/input/canvas-direct-touch.mjs")),
    "host/input/keyboard-input-bridge.mjs": await text(resolve(wwwroot, "host/input/keyboard-input-bridge.mjs")),
    "host/input/gamepad-keys.mjs": await text(resolve(wwwroot, "host/input/gamepad-keys.mjs")),
    "host/storage/files.mjs": await text(resolve(wwwroot, "host/storage/files.mjs")),
    "host/storage/setting-ini.mjs": await text(resolve(wwwroot, "host/storage/setting-ini.mjs")),
    "host/practice/practice-state.mjs": await text(resolve(wwwroot, "host/practice/practice-state.mjs")),
    "host/practice/practice-panel.mjs": await text(resolve(wwwroot, "host/practice/practice-panel.mjs")),
    "host/presentation/ordinary-frame.mjs": await text(resolve(repo, "../../common/browser/ordinary-frame.mjs")),
    "host/presentation/frame-step.mjs": await text(resolve(wwwroot, "host/presentation/frame-step.mjs")),
    "host/replay/playback.mjs": await text(resolve(wwwroot, "host/replay/playback.mjs")),
    "host/replay/describe.mjs": await text(resolve(wwwroot, "host/replay/describe.mjs")),
    "host/replay/local-replay.mjs": await text(resolve(repo, "../../common/browser/local-replay.mjs")),
    "host/audio/music-transfer.mjs": await text(resolve(wwwroot, "host/audio/music-transfer.mjs")),
    "directory-keyboard.mjs": await text(resolve(wwwroot, "directory-keyboard.mjs")),
    "eagler-host.mjs": await text(resolve(wwwroot, "eagler-host.mjs")),
    "runtime-files.mjs": await text(resolve(wwwroot, "runtime-files.mjs")),
    "gl.js": stripMap(await text(resolve(wwwroot, "gl.js"))),
    "audio.js": stripMap(await text(resolve(wwwroot, "audio.js"))),
    "main.js": rewritten.main,
    "shaders.mjs": `export const shaderSource = ${JSON.stringify(shaderSource)};\n`,
    "THSSS.Browser.js": rewritten.moduleJs,
  };
  for (const [name, contents] of Object.entries(graph)) {
    const destination = resolve(temp, name);
    await mkdir(dirname(destination), { recursive: true });
    await writeFile(destination, contents);
  }
  const bundled = resolve(temp, "bundled", "shell.mjs");
  await esbuild.build({
    absWorkingDir: temp,
    entryPoints: ["shell.mjs"],
    bundle: true,
    format: "esm",
    platform: "browser",
    target: "es2022",
    minify: true,
    legalComments: "none",
    sourcemap: false,
    outfile: bundled,
    plugins: [{
      name: "keep-wasm-url",
      setup(build) {
        build.onResolve({ filter: /\.wasm$/ }, () => ({
          path: "THSSS.Browser.wasm",
          external: true,
        }));
      },
    }],
  });
  const shell = await text(bundled);
  if (/\bfrom\s*["']\./.test(shell)) throw new Error("bundled shell still imports a local module");
  if (!shell.includes("THSSS.Browser.wasm")) throw new Error("bundled shell lost the wasm URL");
  if (!shell.includes("runtimeEpoch")) throw new Error("bundled shell lost the navigation epoch");
  if (!shell.includes("__eaglerPrepareManagedRuntimeDataV1")) throw new Error("bundled shell lost the managed data bridge");
  if (!shell.includes("ShiftKey")) throw new Error("bundled shell lost the keyboard owner");
  if (!shell.includes("Replay is not ready")) throw new Error("bundled shell lost the replay workspace");
  put("shell.mjs", Buffer.from(shell, "utf8"));
} finally {
  await rm(temp, { recursive: true, force: true });
}

for (const name of ["thsss.html", "manifest.json", "directory-keyboard.mjs"]) {
  put(name, Buffer.from(await text(resolve(wwwroot, name)), "utf8"));
}

const manifest = JSON.parse(payload.get("manifest.json").toString("utf8"));
if (manifest.game !== "thsss" || manifest.protocol !== "eagler-touhou/1" || manifest.entry !== "thsss.html") {
  throw new Error("wwwroot/manifest.json is not the thsss directory manifest");
}
if (manifest.features?.thprac !== true) throw new Error("manifest.features.thprac must be true");
for (const feature of ["languages", "focusHitbox"]) {
  if (manifest.features?.[feature] !== false) throw new Error(`manifest.features.${feature} must be false`);
}

const html = payload.get("thsss.html").toString("utf8");
if (!html.includes('src="./shell.mjs"')) throw new Error("thsss.html must load the bundled shell");

const ordered = Object.fromEntries(Object.keys(files).sort().map(name => [name, files[name]]));
payload.set("runtime-files.json", JSON.stringify({
  schema: "eagler-touhou/runtime-directory/1",
  files: ordered,
}, null, 2) + "\n");

const counts = {};
for (const name of Object.keys(ordered)) {
  const kind = name.startsWith("fonts/") ? "fonts" : name.slice(name.lastIndexOf(".") + 1);
  counts[kind] = (counts[kind] || 0) + 1;
}

// Staging for publication must never pick up a developer's local data.
const assetRoot = resolve(wwwroot, "assets");
const local = process.env.EAGLER_THSSS_SKIP_ASSETS !== "1" && existsSync(assetRoot);
const cover = await readFile(cardArtwork);
if (!cover.length) throw Error("Empty launcher cover: " + cardArtwork);
const entries = [{
  path: output,
  async prepare(next) {
    await mkdir(next);
    for (const [name, bytes] of payload) {
      await mkdir(dirname(resolve(next, name)), {recursive: true});
      await writeFile(resolve(next, name), bytes);
    }
    await mkdir(resolve(next, "artwork"));
    await writeFile(resolve(next, "artwork", cardName), cover);
    if (local && existsSync(resolve(assetRoot, "thsss.dat"))) {
      await mkdir(resolve(next, "assets"));
      for (const name of ["thsss.dat", "BGM"]) {
        const source = resolve(assetRoot, name);
        if (existsSync(source)) symlinkSync(source, resolve(next, "assets", name), name === "BGM" ? "junction" : "file");
      }
    }
    verifyRuntime(next);
    checkOutput(output);
  },
}];

// A local content marker may already be a customized cover or a developer link.
if (local) {
  const artwork = resolve(assetRoot, "artwork");
  const marker = resolve(artwork, cardName);
  const stat = path => lstatSync(path, {throwIfNoEntry: false});
  if (!stat(marker) && !stat(assetRoot).isSymbolicLink() && !stat(artwork)?.isSymbolicLink()) {
    entries.push({path: marker, prepare: next => writeFile(next, cover)});
  }
}
await installRuntime(entries);

console.log(`staged ${Object.keys(ordered).length} files in ${output}`);
console.log(counts);
console.log(`shell.mjs ${files["shell.mjs"].bytes} bytes`);
console.log(`artwork ${cardName}`);
