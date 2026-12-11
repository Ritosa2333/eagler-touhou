import {test} from 'vitest';
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cp, lstat, mkdtemp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { freezeHostRuntimes, writeRuntimeGeneration, publishRuntimeManifest, readRuntimeManifest, verifyRuntimePublication,
  runtimeGenerationId, assertPortableRuntimeSources } from "../lib/runtime-generations.mjs";
import { RUNTIME_MANIFEST_FILE, RUNTIME_PREPARE, canonicalRuntimePayload, parseRuntimeGenerationPath,
  validateRuntimeManifest, validateRuntimePrepareRequest } from "../lib/contracts/runtime-generations.mjs";
import { PRODUCT_GAMES } from "../lib/contracts/product-catalog.mjs";
import { createPublicationHostSeed } from "../lib/publication-host-seed.mjs";
import { writeSyntheticRuntimeRelease } from "./support/runtime-release-fixture.mjs";
import { verifyRuntimeRelease, LEGACY_RUNTIME_RELEASE_SCHEMA } from "../lib/runtime-release.mjs";
import { deployStaticSite } from "../lib/static-deployment.mjs";

test("th09 normal and multiplayer publish the same Runtime generation", async () => {
  const site = await mkdtemp(join(tmpdir(), "th09-runtime-publication-"));
  try {
    const root = resolve(site, "runtime/th09");
    const html = "runtime/th09/th09.html";
    const host = {shared: {}, games: {th09: {
      runtime: html + "?hosted=1&v=old",
      multiplayerRuntime: html + "?hosted=1&v=old",
    }}};
    const files = {};
    for (const name of PRODUCT_GAMES.th09.runtimeAssets) {
      const path = resolve(root, name);
      const bytes = Buffer.from(name.endsWith(".html") ? "<!doctype html>" : name.endsWith(".mjs") ? "// fixture" : name);
      await mkdir(dirname(path), {recursive: true});
      await writeFile(path, bytes);
      files[name] = {bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex")};
    }
    await writeFile(resolve(root, "runtime-files.json"), JSON.stringify({files}));
    const manifest = await freezeHostRuntimes(site, host);
    assert.equal(host.games.th09.runtime, host.games.th09.multiplayerRuntime);
    assert.deepEqual(manifest.groups.map(group => group.root), ["runtime/th09/"]);
    assert.deepEqual(await verifyRuntimePublication(site, host), manifest);
  } finally {
    await rm(site, {recursive: true, force: true});
  }
});

test("portable Runtime checks revalidate changed code and dependency sets", () => {
  const sources = new Map([["shell.mjs", Buffer.from('import "./worker.mjs";')], ["worker.mjs", Buffer.from("// worker")]]);
  assertPortableRuntimeSources(sources);
  assertPortableRuntimeSources(sources);
  sources.delete("worker.mjs");
  assert.throws(() => assertPortableRuntimeSources(sources), /not declared/);
  sources.set("worker.mjs", Buffer.from('import "../mutable.mjs";'));
  assert.throws(() => assertPortableRuntimeSources(sources), /escapes/);
});

test("Launcher refresh restores th16 built-in thprac without replacing the Runtime", async () => {
  const project = resolve(fileURLToPath(new URL("..", import.meta.url)));
  const temp = await mkdtemp(join(tmpdir(), "eagler-th16-thprac-"));
  const run = promisify(execFile);
  const command = (...args) => run(process.execPath, args, {cwd: project});
  const readManifest = async path => JSON.parse(await readFile(path, "utf8"));
  try {
    const release = resolve(temp, "release"), output = resolve(temp, "output");
    const runtime = await writeSyntheticRuntimeRelease(release, {th16Thprac: true});
    const seed = createPublicationHostSeed("web-validation-generations", ["th16"]);
    const sha256 = "a".repeat(64);
    seed.schema = "eagler-touhou/site-manifest/1";
    seed.shared = {resourceMode: "hosted", vanillaFont: "shared/msgothic.ttc", unicodeFont: "shared/unifont.otf"};
    Object.assign(seed.games.th16, {
      runtime: "runtime/th16/th16.html?hosted=1",
      gameData: {path: "th16.dat", bytes: 4, sha256, version: `sha256-${sha256}`, layout: runtime.games.th16.dataLayout},
      features: {thprac: false, focusHitbox: false},
      music: {midi: {files: [], supported: false}},
    });
    await writeFile(resolve(temp, "seed.json"), JSON.stringify(seed));
    await writeFile(resolve(temp, "features.json"), JSON.stringify({schema: "eagler-touhou/server-features/1",
      resourceMode: "import", games: {th16: {languages: ["ja"], thprac: false}}}));
    const artwork = resolve(temp, "artwork");
    await mkdir(resolve(artwork, "pwa"), {recursive: true});
    await writeFile(resolve(artwork, "pwa/apple-touch-icon.png"), Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aPVcAAAAASUVORK5CYII=", "base64"));
    await command("scripts/package-server.mjs", `--output=${output}`, `--runtime-release=${release}`,
      `--site-manifest=${resolve(temp, "seed.json")}`, `--feature-config=${resolve(temp, "features.json")}`,
      `--artwork-dir=${artwork}`, "--profile=web-validation-generations", "--games=th16", "--test-build=1", "--music=midi");
    const sitePath = resolve(output, "site-manifest.json");
    const hostPath = resolve(output, "host-manifest.json");
    const before = await readManifest(sitePath);
    const hostBefore = await readManifest(hostPath);
    const runtimeBefore = await readRuntimeManifest(output);
    assert.equal(before.games.th16.features.thprac, false);
    await command("scripts/refresh-deployment-app-shell.mjs", output, "--frontend");
    before.games.th16.features.thprac = true;
    hostBefore.games.th16.features.thprac = true;
    assert.deepEqual(await readManifest(sitePath), before);
    assert.deepEqual(await readManifest(hostPath), hostBefore);
    assert.deepEqual(await readRuntimeManifest(output), runtimeBefore);
  } finally {
    await rm(temp, {recursive: true, force: true});
  }
});

test("runtime generations", async () => {
/** Reproducible publication/format tests. Synthetic programs/data only; this is
 * not gameplay or real browser acceptance. Exercises the actual generators. */
















const project = resolve(fileURLToPath(new URL("..", import.meta.url)));
const temp = await mkdtemp(join(tmpdir(), "eagler-generations-"));
const run = promisify(execFile);
const command = (...args) => run(process.execPath, args, { cwd: project, maxBuffer: 8 * 1024 * 1024 });
const json = async path => JSON.parse(await readFile(path, "utf8"));
try {
  const source = resolve(temp, "source"), site = resolve(temp, "unit-site");
  await mkdir(source, { recursive: true });
  await writeFile(resolve(source, "game.html"), '<script type="module" src="./shell.mjs"></script>');
  await writeFile(resolve(source, "shell.mjs"), 'import "./glue.mjs"; new Worker(new URL("./worker.mjs", import.meta.url), {type:"module"});');
  await writeFile(resolve(source, "worker.mjs"), 'import "./glue.mjs";');
  await writeFile(resolve(source, "glue.mjs"), 'fetch(new URL("./game.wasm", import.meta.url));');
  await writeFile(resolve(source, "game.wasm"), new Uint8Array([0,97,115,109,1,0,0,0]));
  const names = await readdir(source);
  const a = await writeRuntimeGeneration({site, source, root:"runtime/th08/", entry:"game.html", names});
  assert.equal(runtimeGenerationId(a.entry, [...a.files].reverse()), a.generation, "filesystem enumeration order is not identity");
  assert.equal((await writeRuntimeGeneration({site, source, root:"runtime/th08/", entry:"game.html", names})).generation, a.generation);
  await publishRuntimeManifest(site, [{root:"runtime/th08/",current:a}]);
  assert.equal(parseRuntimeGenerationPath(`runtime/th08/${a.generation}/game.wasm`).generation, a.generation);
  for(const bad of ["runtime/th08/../x", "runtime/th08//x", "/runtime/th08/x"]) assert.equal(parseRuntimeGenerationPath(bad), null);
  assert.throws(()=>canonicalRuntimePayload(a.entry,[...a.files,a.files[0]]), /identity/);
  assert.throws(()=>validateRuntimePrepareRequest({type:RUNTIME_PREPARE,entry:"runtime/th08/game.html",exclude:["bad"]}), /exclusions/);
  assert.throws(()=>validateRuntimePrepareRequest({type:RUNTIME_PREPARE,entry:"../private.html"}), /entry/);
  assert.equal(validateRuntimePrepareRequest({type:RUNTIME_PREPARE,entry:"runtime/th08/game.html",localOnly:true}).localOnly,true);
  assert.throws(()=>validateRuntimePrepareRequest({type:RUNTIME_PREPARE,entry:"runtime/th08/game.html",localOnly:'yes'}), /local-only/);
  assert.throws(()=>assertPortableRuntimeSources(new Map([["shell.mjs",Buffer.from('import "../mutable/glue.mjs";')]])), /escapes/);
  assert.throws(()=>assertPortableRuntimeSources(new Map([["shell.mjs",Buffer.from('new Worker("missing.mjs");')]])), /not declared/);
  await writeFile(resolve(source,"shell.mjs"), 'import "./glue.mjs"; // next generation');
  const b = await writeRuntimeGeneration({site, source, root:"runtime/th08/", entry:"game.html", names});
  await publishRuntimeManifest(site,[{root:"runtime/th08/",current:b}]);
  assert.deepEqual((await readRuntimeManifest(site)).groups[0].previous.map(x=>x.generation),[a.generation]);
  await writeFile(resolve(source,"shell.mjs"), 'import "./glue.mjs"; // third generation');
  const c = await writeRuntimeGeneration({site, source, root:"runtime/th08/", entry:"game.html", names});
  await publishRuntimeManifest(site,[{root:"runtime/th08/",current:c}]);
  assert.deepEqual((await readRuntimeManifest(site)).groups[0].previous.map(x=>x.generation),[b.generation]);
  assert.deepEqual((await readdir(resolve(site,"runtime/th08"))).filter(name=>/^[a-f0-9]{64}$/.test(name)).sort(),
    [b.generation,c.generation].sort(), "only the current and preceding program remain on disk");
  await publishRuntimeManifest(site,[{root:"runtime/th08/",current:b}]);
  await writeFile(resolve(source,"shell.mjs"), 'import "./glue.mjs"; // next generation');
  const pointer = await readFile(resolve(site,RUNTIME_MANIFEST_FILE));
  await writeFile(resolve(site,"runtime/th08",b.generation,"game.wasm"),"corrupt");
  await assert.rejects(writeRuntimeGeneration({site, source, root:"runtime/th08/", entry:"game.html", names}), /mismatch/);
  await assert.rejects(publishRuntimeManifest(site,[{root:"runtime/th08/",current:b}]), /mismatch/);
  assert.deepEqual(await readFile(resolve(site,RUNTIME_MANIFEST_FILE)),pointer,"a failed candidate must not change the live pointer");

  const release = resolve(temp,"release"), output = resolve(temp,"output");
  const runtimeRelease = await writeSyntheticRuntimeRelease(release);
  await verifyRuntimeRelease(release);
  // Legacy Runtime Release reader is bounded compatibility, not a legacy writer.
  const legacy = resolve(temp,"legacy-release");
  const old = structuredClone(runtimeRelease); old.schema = LEGACY_RUNTIME_RELEASE_SCHEMA;
  old.games.th09.multiplayerRuntime = structuredClone(old.games.th09.runtime);
  for(const [game,entry] of Object.entries(old.games)) for(const field of ["runtime","multiplayerRuntime"]) if(entry[field]) {
    const program=entry[field], target=`runtime/${game}/${field === "multiplayerRuntime" ? "multiplayer" : ""}`.replace(/\/$/,"");
    for(const name of Object.keys(program.files)) {await mkdir(dirname(resolve(legacy,target,name)),{recursive:true});await cp(resolve(release,program.root,name),resolve(legacy,target,name));}
    program.root=target;delete program.generation;
  }
  await writeFile(resolve(legacy,"runtime-release.json"),JSON.stringify(old));
  await verifyRuntimeRelease(legacy);
  const seed = createPublicationHostSeed("web-validation-generations", ["th06", "th07", "th08", "th09", "th10"]);
  seed.schema="eagler-touhou/site-manifest/1";
  seed.shared={resourceMode:"hosted",vanillaFont:"shared/msgothic.ttc?v=f",unicodeFont:"shared/unifont.otf?v=g"};
  for(const game of Object.keys(seed.games)) {const product=PRODUCT_GAMES[game]; Object.assign(seed.games[game],{
    runtime:`runtime/${game}/${game}.html?hosted=1&v=old`,
    ...(product.multiplayerRuntime?{multiplayerRuntime:`runtime/${game}/multiplayer/${game}.html?hosted=1&v=old`}:{}),
    gameData:{path:product.package.dataTarget.slice(1),bytes:4,sha256:"a".repeat(64),version:`sha256-${"a".repeat(64)}`,layout:runtimeRelease.games[game].dataLayout},
    features:{thprac:false,focusHitbox:false}, music:{midi:{files:[],...(product.musicCapabilities.midi?{}:{supported:false})}},
  });}
  const features={schema:"eagler-touhou/server-features/1",resourceMode:"import",games:Object.fromEntries(Object.entries(PRODUCT_GAMES).map(([game,product])=>[game,{
    ...(product.features.languages?{languages:["ja"]}:{}),...(product.features.thprac?{thprac:false}:{})}]))};
  await writeFile(resolve(temp,"seed.json"),JSON.stringify(seed));
  await writeFile(resolve(temp,"features.json"),JSON.stringify(features));
  // The document references this Host-owned icon during subsequent refreshes.
  const artwork = resolve(temp, "artwork");
  await mkdir(resolve(artwork, "pwa"), {recursive: true});
  await writeFile(resolve(artwork, "pwa/apple-touch-icon.png"), Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aPVcAAAAASUVORK5CYII=", "base64"));
  await command("scripts/package-server.mjs",`--artwork-dir=${artwork}`,`--output=${output}`,`--runtime-release=${release}`,`--site-manifest=${resolve(temp,"seed.json")}`,
    `--feature-config=${resolve(temp,"features.json")}`,"--profile=web-validation-generations","--games=th06,th07,th08,th09,th10","--music=midi");
  await command("scripts/verify-server-build.mjs",output);
  const host = await json(resolve(output,"site-manifest.json"));
  const catalog = await verifyRuntimePublication(output,host);
  assert.deepEqual(catalog.groups.map(group => group.root).sort(),
    ["th06", "th07", "th08", "th09", "th10"].flatMap(game => [
      `runtime/${game}/`, ...(PRODUCT_GAMES[game].multiplayerRuntime && game !== "th09" ? [`runtime/${game}/multiplayer/`] : []),
    ]).sort(), "th09 publishes one generation and separate builds publish their own");
  assert.equal(host.games.th09.runtime, host.games.th09.multiplayerRuntime);
  for(const [game,entry] of Object.entries(host.games))for(const field of ["runtime","multiplayerRuntime"])if(entry[field]) {
    assert.equal(parseRuntimeGenerationPath(entry[field].split("?")[0]).generation,runtimeRelease.games[game][field].generation);
  }
  const generations=catalog.groups.map(group=>group.current.generation);
  await command("scripts/refresh-deployment-app-shell.mjs",output,"--frontend");
  assert.deepEqual((await readRuntimeManifest(output)).groups.map(group=>group.current.generation),generations,"Launcher-only refresh does not rebuild game generations");
  const addition = resolve(temp, "th128-release");
  await writeSyntheticRuntimeRelease(addition, {requiredGames: ["th128"]});
  const releaseCatalog = await readFile(resolve(output, "release-catalog.json"));
  await command("scripts/refresh-deployment-app-shell.mjs", output, "--frontend", `--runtime-release=${addition}`);
  const refreshed = await json(resolve(output, "site-manifest.json"));
  const {th128, ...retained} = refreshed.games;
  assert.deepEqual(retained, host.games);
  assert.equal(refreshed.shared.testBuild, host.shared.testBuild);
  assert.match(th128.runtime, /^runtime\/th128\/[a-f0-9]{64}\/th128\.html\?hosted=1$/);
  assert.equal(th128.gameData.source, undefined);
  assert.match(th128.multiplayerRuntime, /^runtime\/th128\/multiplayer\/[a-f0-9]{64}\/th128\.html\?hosted=1$/);
  assert.deepEqual(await readFile(resolve(output, "release-catalog.json")), releaseCatalog);
  const deployment=await json(resolve(output,"deployment.json"));
  const card = await readFile(resolve(output, "assets/th128.jpg"));
  assert.deepEqual(card, await readFile(new URL("../docs/assets/game-covers/thumbnails/th128.jpg", import.meta.url)));
  assert.ok(deployment.files.some(file => file.path === "assets/th128.jpg" &&
    file.bytes === card.length && file.sha256 === createHash("sha256").update(card).digest("hex")));
  if (deployment.appShell) assert.ok(deployment.appShell.entries.every(path=>!path.startsWith("runtime/") && path!==RUNTIME_MANIFEST_FILE));
  else {
    assert.ok(deployment.files.some(file=>file.path==="app-shell-sw.js"),"disabled offline mode retains its upgrade endpoint");
    const {APP_SHELL_RETIREMENT_WORKER} = await import('../lib/app-shell-retirement.mjs');
    assert.equal(await readFile(resolve(output,"app-shell-sw.js"),"utf8"),APP_SHELL_RETIREMENT_WORKER);
  }
  await command("scripts/verify-server-build.mjs",output);
  const store=resolve(temp,"releases"),current=resolve(temp,"current");
  if (process.platform === "win32") {
    await assert.rejects(deployStaticSite({source:output,releases:store,current}),
      {code:"EAGLER_ATOMIC_DEPLOYMENT_UNSUPPORTED_PLATFORM"});
    for (const path of [store,current]) await assert.rejects(lstat(path),{code:"ENOENT"});
    console.log("Immutable Runtime generation/Host/refresh: PASS; atomic deployment: Windows early refusal PASS (POSIX switch runs in Linux CI)");
  } else {
  const first=await deployStaticSite({source:output,releases:store,current});
  assert.equal((await lstat(current)).isSymbolicLink(),true);
  const second=await deployStaticSite({source:output,releases:store,current});
  assert.equal(second.previous,first.release);
  await command("scripts/verify-server-build.mjs",current);
  const addedGeneration = parseRuntimeGenerationPath(th128.runtime.split("?")[0]).generation;
  assert.deepEqual((await readRuntimeManifest(current)).groups.map(group=>group.current.generation).sort(),
    [...generations, addedGeneration, parseRuntimeGenerationPath(th128.multiplayerRuntime.split("?")[0]).generation].sort());
  await writeFile(resolve(output,"runtime-manifest.json"),"broken");
  await assert.rejects(deployStaticSite({source:output,releases:store,current}),/mismatch|SyntaxError:.*JSON/i);
  await command("scripts/verify-server-build.mjs",current);
  console.log("Immutable Runtime protocol, generator, legacy read, declared-variant Host, refresh and atomic deployment: PASS");
  }
} finally { await rm(temp,{recursive:true,force:true}); }
});
