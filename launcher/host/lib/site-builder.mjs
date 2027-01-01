import {assertReactFrontendEnvironment} from '../../compat/frontend-environment.mjs';
import {reactAppShellMatchesSite} from '../../lib/react-app-shell-deployment.mjs';
import { existsSync } from "node:fs";
import { cp, mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isDeepStrictEqual } from "node:util";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { reactFrontendArtifactDirectory, readReactFrontendArtifact } from "../../lib/react-frontend-artifact.mjs";
import { privateFrontendAssetSource } from "../../lib/private-frontend-assets.mjs";
import { normalizeSiteUrl, writeSiteMetadata } from "../../lib/site-metadata.mjs";
import { HOST_WORKSPACE_GAMES as GAMES, hostWorkspacePaths, inspectHostWorkspace } from "../../lib/host-workspace.mjs";
import { readHostConfig } from "../../lib/host-config.mjs";
import { PRODUCT_CONTENT } from "../../lib/content-definition.mjs";
import { TH13_PREPARED_CONTENT_MARKERS } from "../../lib/th13-content-layout.mjs";
import { languagePackPreparation } from "../../lib/language-pack-preparation.mjs";
import { PRODUCT_GAMES } from "../../lib/contracts/product-catalog.mjs";
import { normalizeProductSelection } from "../../lib/product-selection.mjs";
import { workspacePath } from "../../lib/workspace-layout.mjs";
import { ensurePythonEnvironment } from "./python-environment.mjs";
import { ensureThtk } from "./thtk.mjs";
import { publishImportPackages } from "./import-packages.mjs";
import { run } from "./process.mjs";

const DEFAULT_LANGUAGES = Object.freeze(["ja", "lang_zh-hans", "lang_en"]);

// Full artifact preflight runs after operator dependency setup, before content preparation.
export async function resolveHostFrontend({ projectRoot, siteUrl, environment = process.env, serve = false }) {
  assertReactFrontendEnvironment(environment);
  const kind = "react";
  const url = normalizeSiteUrl(siteUrl);
  const artifact = await readReactFrontendArtifact({
    directory: reactFrontendArtifactDirectory({ project: projectRoot, environment }),
    expectedMountPath: environment.EAGLER_REACT_MOUNT_PATH,
  });
  const selectedSite = url ? new URL(url) : null;
  if (selectedSite && selectedSite.pathname !== artifact.mountPath) {
    throw new Error("site URL does not match the React frontend artifact mount");
  }
  if (!reactAppShellMatchesSite(artifact.appShell, selectedSite)) {
    throw new Error("React App Shell packaging requires --site-url matching its exact isolated origin and mount");
  }
  if (serve && (artifact.mountPath !== "/" || artifact.appShell && artifact.appShell.origin !== 'same-origin')) {
    throw new Error("The built-in host server requires root-mounted React with a same-origin App Shell or App Shell off; use --build-only for an exact isolated origin and mount");
  }
  return Object.freeze({ kind, siteUrl: url, artifact });
}

// Reuse the packager's metadata rewrite, rather than comparing generated HTML
// to raw inputs or maintaining a second provenance/graph format.
async function matchesHostedFiles(deployment, frontend, projectRoot, layout) {
  const temporary = resolve(tmpdir(), `eagler-touhou-frontend-check-${randomUUID()}`);
  try {
    await mkdir(temporary, { recursive: true });
    for (const path of ["index.html", "en.html", "faq.html", "about.html"]) {
      await cp(frontend.artifact.resolveSource(path), resolve(temporary, path));
    }
    const rewritten = new Set(await writeSiteMetadata(temporary, frontend.siteUrl));
    const inventory = new Map((deployment.files ?? []).map(file => [file.path, file]));
    const fonts = await resolveFonts(projectRoot, layout);
    const sources = new Map([["shared/msgothic.ttc", fonts.japanese], ["shared/unifont.otf", fonts.unicode]]);
    for (const path of frontend.artifact.packageFiles) {
      const privateSource = privateFrontendAssetSource(path);
      const source = privateSource && existsSync(privateSource) ? privateSource : frontend.artifact.resolveSource(path);
      sources.set(path, rewritten.has(path) ? resolve(temporary, path) : source);
    }
    for (const [path, source] of sources) {
      const bytes = await readFile(source);
      const file = inventory.get(path);
      if (!file || file.bytes !== bytes.length || file.sha256 !== createHash("sha256").update(bytes).digest("hex")) return false;
    }
    return true;
  } catch { return false; }
  finally { await rm(temporary, { recursive: true, force: true }); }
}

function script(projectRoot, path) {
  return resolve(projectRoot, path);
}

async function fileExists(path) {
  try { return (await stat(path)).isFile(); } catch { return false; }
}

// Replacing a file can preserve its mtime. Removing one changes its parent.
async function changedSince(path, cutoff) {
  const { mtimeMs, ctimeMs } = await stat(path);
  return mtimeMs > cutoff || ctimeMs > cutoff;
}

async function treeChangedSince(root, cutoff) {
  let entries;
  try {
    if (await changedSince(root, cutoff)) return true;
    entries = await readdir(root, { withFileTypes: true });
  } catch (error) {
    if (error?.code === "ENOENT") return true;
    throw error;
  }
  for (const entry of entries) {
    const path = resolve(root, entry.name);
    if (entry.isDirectory()) {
      if (await treeChangedSince(path, cutoff)) return true;
    } else if (entry.isFile() && await changedSince(path, cutoff)) {
      return true;
    }
  }
  return false;
}

export function hostedLanguagesComplete(manifest, games = GAMES) {
  for (const game of games) {
    if (!PRODUCT_GAMES[game].features.languages) continue;
    const preparation = languagePackPreparation(game);
    const required = preparation?.optional ? ["ja"]
      : ["ja", ...(preparation?.languages ?? DEFAULT_LANGUAGES.slice(1))];
    const options=manifest.games?.[game]?.languageOptions;
    if (!Array.isArray(options) || required.some(id=>!options.some(option=>option.id===id&&(id==='ja'||option.pack)))) return false;
  }
  return true;
}

export async function reusableHostedBase(projectRoot, layout, { siteUrl } = {}) {
  const frontend = await resolveHostFrontend({ projectRoot, siteUrl });
  let deployment;
  try {
    deployment = JSON.parse(await readFile(resolve(layout.site, "deployment.json"), "utf8"));
  } catch {
    return false;
  }
  if (deployment.format !== "eagler-touhou-deployment/1" ||
      deployment.profile !== "web-validation-self-host" ||
      deployment.resourceMode !== "hosted") return false;
  if (deployment.frontend?.kind !== frontend.kind ||
      (deployment.siteUrl ?? null) !== frontend.siteUrl) return false;
  if (frontend.kind === "react") {
    if (deployment.frontend.mountPath !== frontend.artifact.mountPath ||
        JSON.stringify(deployment.frontend.validationMetadata) !== JSON.stringify(frontend.artifact.metadata)) return false;
    if (!await matchesHostedFiles(deployment, frontend, projectRoot, layout)) return false;
  }
  const actualGames = Array.isArray(deployment.games)
    ? [...new Set(deployment.games.map(value => String(value).toLowerCase()))].sort()
    : [];
  const selected = Object.keys(layout.games);
  if (actualGames.join(",") !== [...selected].sort().join(",")) return false;
  const actualMusic = Array.isArray(deployment.music)
    ? [...new Set(deployment.music.map(value => String(value).toLowerCase()))].sort()
    : [];
  if (actualMusic.join(",") !== [...layout.music].sort().join(",")) return false;
  const generatedAt = Date.parse(String(deployment.generatedAt || ""));
  if (!Number.isFinite(generatedAt)) return false;
  // Old hosted sites can pass structural verification while omitting a newly
  // enabled language capability. Rebuild them before reusing their resources.
  try {
    const manifest = JSON.parse(await readFile(resolve(layout.site, "site-manifest.json"), "utf8"));
    if (!hostedLanguagesComplete(manifest, selected)) return false;
    const config = await readHostConfig(layout.config);
    if (layout.hostConfig && !isDeepStrictEqual(config, layout.hostConfig)) return false;
    const { netplay, externalImportSource } = config;
    const relay = netplay.relay ? new URL(netplay.relay).href : "";
    const fallback = manifest.shared?.gameDataFallback;
    if ((manifest.shared?.netplayRelay ?? "") !== relay ||
        (fallback?.url ?? "") !== externalImportSource.url ||
        (fallback?.hint ?? "") !== (externalImportSource.url ? externalImportSource.hint : "")) return false;
  } catch {
    return false;
  }
  const provenancePath = resolve(projectRoot, "self-host-provenance.json");
  if (existsSync(provenancePath)) {
    try {
      const provenance = JSON.parse(await readFile(provenancePath, "utf8"));
      const releaseManifest = JSON.parse(await readFile(resolve(layout.site, "release-manifest.json"), "utf8"));
      if (provenance.schema !== "eagler-touhou/self-host-bundle-provenance/1" ||
          !provenance.launcherRepository || !provenance.launcherSource ||
          JSON.stringify(releaseManifest.sources?.[provenance.launcherRepository]) !== JSON.stringify(provenance.launcherSource)) {
        return false;
      }
    } catch {
      return false;
    }
  }
  for (const root of [layout.runtimeRelease, ...layout.packageGames.map(game => layout.games[game])]) {
    if (await treeChangedSince(root, generatedAt)) return false;
  }
  const verification = await run(process.execPath, [script(projectRoot, "scripts/verify-server-build.mjs"), layout.site], {
    cwd: projectRoot,
    capture: true,
    allowFailure: true,
  });
  return verification.code === 0;
}

async function resolveFonts(projectRoot, layout) {
  let unicode = layout.bundledFonts.unicode;
  if (!unicode) unicode = workspacePath("dependencies", "unifont-15.1.05", "unifont-15.1.05.otf");
  if (!await fileExists(unicode)) throw new Error(`Unicode font not found: ${unicode}`);

  let japanese = layout.bundledFonts.japanese;
  japanese ||= resolve(projectRoot, "../common/fonts/msgothic.ttc");
  if (!await fileExists(japanese)) throw new Error(`Japanese font not found: ${japanese}`);
  return Object.freeze({ unicode, japanese });
}

async function prepareFeatureConfig(projectRoot, layout, resourceMode, languageSelections, noDownloadManifest) {
  const basePath = script(projectRoot, "host/config/site-features.default.json");
  const features = JSON.parse(await readFile(basePath, "utf8"));
  features.resourceMode = resourceMode;
  const hostedManifest = !languageSelections && resourceMode === "import"
    ? noDownloadManifest ?? JSON.parse(await readFile(resolve(layout.site, "site-manifest.json"), "utf8")) : null;
  for (const [game, product] of Object.entries(PRODUCT_GAMES)) {
    if (!product.features.languages && !product.features.thprac) continue;
    const available = languageSelections?.[game] ?? hostedManifest?.games?.[game]?.languageOptions
      ?.filter(option => option.id === "ja" || option.pack).map(option => option.id) ?? ["ja"];
    features.games[game] = {
      ...(product.features.languages ? { languages: ["ja", ...new Set(available.filter(id => id !== "ja"))] } : {}),
      ...(product.features.thprac ? { thprac: noDownloadManifest?.games?.[game]?.features?.thprac ?? true } : {}),
    };
  }
  const relay = layout.hostConfig.present ? layout.hostConfig.netplay.relay
    : noDownloadManifest?.shared?.netplayRelay ?? layout.hostConfig.netplay.relay;
  if (relay) features.netplayRelay = relay;
  else delete features.netplayRelay;
  if (layout.hostConfig.externalImportSource.url) {
    features.gameDataFallback = {
      url: layout.hostConfig.externalImportSource.url,
      ...(layout.hostConfig.externalImportSource.hint ? { hint: layout.hostConfig.externalImportSource.hint } : {}),
    };
  } else {
    delete features.gameDataFallback;
  }
  const path = resolve(tmpdir(), `eagler-touhou-host-features-${randomUUID()}.json`);
  await writeFile(path, `${JSON.stringify(features, null, 2)}\n`);
  return path;
}

async function prepareLanguages(projectRoot, layout, python, thtk, font) {
  const languageRoot = resolve(layout.root, ".cache", "generated", "language-packs");
  const games = layout.packageGames.filter(game => PRODUCT_GAMES[game].features.languages);
  const requestedLanguages = game => PRODUCT_CONTENT[game].hostPreparation?.languagePack?.languages ?? DEFAULT_LANGUAGES.slice(1);
  let task = 0;
  const total = games.reduce((count, game) => count + requestedLanguages(game).length, 0);
  const prepared = {};
  const selections = {};
  for (const game of games) {
    selections[game] = ["ja"];
    const preparation = languagePackPreparation(game);
    if (!["thcrap-runtime-compiler", "retail-overlay-compiler"].includes(preparation?.kind)) {
      throw new Error(`${game}: language capability has no supported Host preparation declaration`);
    }
    for (const language of requestedLanguages(game)) {
      const output = resolve(languageRoot, game);
      console.log(`[Languages ${++task}/${total}] ${game.toUpperCase()} ${language}`);
      if (preparation.kind === "retail-overlay-compiler") {
        if (!preparation.script) throw new Error(`${game}: language compiler script is not declared`);
        const result = await run(process.execPath, [
          script(projectRoot, preparation.script), "--game", game, "--language", language,
          "--original", layout.games[game], "--output", output,
          "--python", python, "--thdat", thtk.thdat,
        ], {cwd: projectRoot, capture: true});
        if (result.stderr) process.stderr.write(`${result.stderr}\n`);
        const status = JSON.parse(result.stdout);
        if (status.game !== game || typeof status.skipped !== "boolean" ||
            !Array.isArray(status.languages) ||
            (status.skipped ? !preparation.optional || status.languages.length !== 0
              : status.languages.length !== 1 || status.languages[0] !== language)) {
          throw new Error(`${game}: invalid language compiler result`);
        }
        if (status.skipped) {
          console.log(`[Languages] ${game.toUpperCase()} optional ${language} inputs absent; Japanese only`);
          continue;
        }
        prepared[game] = output;
        selections[game].push(language);
        continue;
      }
      const args = [
        script(projectRoot, "scripts/prepare-th06-language-pack.mjs"),
        "--game", game, "--language", language,
        "--thdat", thtk.thdat, "--thmsg", thtk.thmsg,
        "--output", output,
        "--font-file", font, "--font-python", python,
      ];
      if (preparation.inputMode === "archives") {
        args.push("--archives", PRODUCT_CONTENT[game].original.files.map(name => resolve(layout.games[game], name)).join(";"));
      } else if (preparation.inputMode === "archive" && preparation.archive) {
        const original = resolve(layout.games[game], preparation.archive);
        const archive = preparation.preparedArchive && !await fileExists(original)
          ? resolve(layout.games[game], preparation.preparedArchive)
          : original;
        args.push("--archive", archive);
      } else {
        throw new Error(`${game}: invalid language Host preparation input mode`);
      }
      await run(process.execPath, args, { cwd: projectRoot });
      prepared[game] = output;
      selections[game].push(language);
    }
    Object.freeze(selections[game]);
  }
  console.log("Language packs ready; Japanese remains the default for every game");
  return Object.freeze({directories: Object.freeze(prepared), selections: Object.freeze(selections)});
}

async function prepareArtwork(projectRoot, layout, python, thtk, preparedContent) {
  const output = resolve(layout.root, ".cache", "generated", "host-artwork");
  const selected = Object.keys(layout.games);
  const args = [
    script(projectRoot, "scripts/prepare-host-artwork.py"),
    `--output=${output}`,
    `--games=${selected.join(",")}`,
    ...layout.packageGames.map(game => `--game-dir=${game}=${layout.games[game]}`),
  ];
  if (thtk?.thdat) args.push(`--thdat=${thtk.thdat}`);
  if (thtk?.thanm) args.push(`--thanm=${thtk.thanm}`);
  for (const game of selected) {
    const declaration = PRODUCT_CONTENT[game].hostPreparation?.artwork;
    if (declaration?.kind === 'prepared-content') {
      if (!preparedContent[game]) throw new Error(`${game}: prepared artwork content is unavailable`);
      args.push(`--prepared-artwork-dir=${game}=${resolve(preparedContent[game], declaration.directory)}`);
    }
  }
  await run(python, args, { cwd: projectRoot });
  return output;
}

async function prepareDeclaredContent(projectRoot, layout, python, thtk) {
  const prepared = {};
  for (const game of layout.packageGames) {
    const declaration = PRODUCT_CONTENT[game].hostPreparation?.preparedContent;
    if (!declaration) continue;
    const output = resolve(layout.root, ".cache", "generated", game);
    await rm(output, { recursive: true, force: true });
    const supplied = resolve(layout.games[game], declaration.directory);
    const markerFiles = game === "th13" ? TH13_PREPARED_CONTENT_MARKERS : declaration.markerFiles;
    const markers = await Promise.all(markerFiles.map(name => fileExists(resolve(supplied, name))));
    if (game !== 'th075' && markers.length > 0 && markers.every(Boolean)) {
      await cp(supplied, output, { recursive: true });
      prepared[game] = output;
      continue;
    }
    if (!declaration.script) throw new Error(`${game}: provide complete prepared content at ${supplied} (DATA, music and artwork)`);
    const preparationScript = resolve(projectRoot, declaration.script);
    if (!await fileExists(preparationScript)) {
      throw new Error(`${game.toUpperCase()} content is missing: provide ${supplied} or ${declaration.script}`);
    }
    await run(process.execPath, [
      preparationScript,
      `--original=${layout.games[game]}`,
      `--output=${output}`,
    ], { cwd: projectRoot, env: {...process.env, EAGLER_CONTENT_PYTHON:python, EAGLER_CONTENT_THDAT:thtk?.thdat ?? 'thdat'} });
    prepared[game] = output;
  }
  return Object.freeze(prepared);
}

async function prepareDeclaredDataAssets(projectRoot, layout, python, fonts, preparedContent) {
  const prepared = {};
  for (const game of layout.packageGames) {
    const declaration = PRODUCT_CONTENT[game].hostPreparation?.dataAssets;
    if (!declaration) continue;
    if (declaration.kind === "original-file") {
      prepared[game] = layout.games[game];
      continue;
    }
    if (declaration.kind === "prepared-content") {
      if (!preparedContent[game]) throw new Error(`${game}: prepared DATA content is unavailable`);
      prepared[game] = preparedContent[game];
      continue;
    }
    if (declaration.kind !== "original-files-with-focus-hitbox") {
      throw new Error(`${game}: unsupported Host DATA preparation kind ${declaration.kind}`);
    }
    const output = resolve(layout.root, ".cache", "generated", `${game}-data-assets`);
    await rm(output, { recursive: true, force: true });
    await mkdir(output, { recursive: true });
    for (const name of PRODUCT_CONTENT[game].original.files) await cp(resolve(layout.games[game], name), resolve(output, name));

    const focus = declaration.focusHitbox;
    if (!focus || !PRODUCT_CONTENT[focus.sourceGame]) throw new Error(`${game}: invalid focus-hitbox Host preparation declaration`);
    prepared[game] = output;
    const hitbox = resolve(output, focus.output);
    if (!layout.games[focus.sourceGame]) {
      await rm(hitbox, { force: true });
      continue;
    }
    const result = await run(python, [
      script(projectRoot, "scripts/touhou_formats.py"), focus.extractor,
      "--archive", resolve(layout.games[focus.sourceGame], focus.archive),
      "--anm", focus.anm,
      "--texture", focus.texture,
      "--output", hitbox,
    ], { cwd: projectRoot, capture: true, allowFailure: true });
    if (result.code !== 0) {
      await rm(hitbox, { force: true });
      console.warn(`[Host] ${game.toUpperCase()} optional focus-hitbox extraction was unavailable${result.stderr ? `: ${result.stderr}` : ""}`);
    }
  }
  return Object.freeze(prepared);
}

async function prepareOgg(projectRoot, layout, python, preparedContent) {
  const roots = {};
  for (const game of layout.packageGames) {
    const preparation = PRODUCT_CONTENT[game].hostPreparation?.ogg;
    if (preparation?.kind === "prepared-content") {
      if (!preparedContent[game]) throw new Error(`${game}: prepared OGG content is unavailable`);
      roots[game] = preparedContent[game];
      continue;
    }
    if (preparation?.kind !== "verified-converter" || !preparation.outputDirectory) {
      throw new Error(`${game}: required OGG capability has no supported Host preparation declaration`);
    }
    const output = resolve(layout.root, ".cache", "generated", game, preparation.outputDirectory);
    await run(python, [
      script(projectRoot, "scripts/convert_bgm_ogg.py"),
      "--game", game,
      "--original-dir", layout.games[game],
      "--output", output,
      "--baseline", script(projectRoot, `host/ogg-baselines/${game}.json`),
    ], { cwd: projectRoot });
    roots[game] = resolve(layout.root, ".cache", "generated", game);
  }
  return Object.freeze(roots);
}

export async function buildHostedSite({ projectRoot, hostRoot, music = "midi,ogg", python = "python", siteUrl, gameDataImportOnly = false, games } = {}) {
  const frontend = await resolveHostFrontend({ projectRoot, siteUrl });
  const layout = await inspectHostWorkspace(hostRoot, { music, games });
  const selected = Object.keys(layout.games);
  const modes = [...layout.music];
  console.log("[Build 1/6] Preparing build environment");
  const hostPython = await ensurePythonEnvironment({ projectRoot, hostRoot: layout.root, python });
  const thtk = await ensureThtk({ hostRoot: layout.root });
  const fonts = await resolveFonts(projectRoot, layout);

  console.log("[Build 2/6] Preparing language packs");
  const languages = await prepareLanguages(projectRoot, layout, hostPython, thtk, fonts.unicode);
  console.log("[Build 3/6] Preparing Launcher artwork");
  const preparedContent = await prepareDeclaredContent(projectRoot, layout, hostPython, thtk);
  const artwork = await prepareArtwork(projectRoot, layout, hostPython, thtk, preparedContent);
  const dataAssets = await prepareDeclaredDataAssets(projectRoot, layout, hostPython, fonts, preparedContent);
  console.log("[Build 4/6] Preparing music");
  const ogg = modes.includes("ogg") ? await prepareOgg(projectRoot, layout, hostPython, preparedContent) : null;
  const features = await prepareFeatureConfig(projectRoot, layout, "hosted", languages.selections);
  try {
    console.log("[Build 5/6] Assembling static site");
    const args = [
      script(projectRoot, "scripts/package-server.mjs"),
      `--output=${layout.site}`,
      ...(gameDataImportOnly ? ['--game-data-import-only=1'] : []),
      ...(frontend.siteUrl ? [`--site-url=${frontend.siteUrl}`] : []),
      `--font=${fonts.unicode}`,
      `--vanilla-font=${fonts.japanese}`,
      `--music=${modes.join(",")}`,
      `--feature-config=${features}`,
      `--artwork-dir=${artwork}`,
      `--games=${selected.join(",")}`,
      "--profile=web-validation-self-host",
      `--runtime-release=${layout.runtimeRelease}`,
      ...layout.packageGames.map(game => `--${game}-assets=${layout.games[game]}`),
      ...Object.entries(dataAssets).map(([game, path]) => `--${game}-data-assets=${path}`),
      ...Object.entries(languages.directories).map(([game, path]) => `--${game}-language-packs=${path}`),
    ];
    if (ogg) {
      for (const game of layout.packageGames) args.push(`--${game}-ogg=${ogg[game]}`);
    }
    await run(process.execPath, args, { cwd: projectRoot });
    console.log("[Build 6/6] Verifying generated site");
    await run(process.execPath, [script(projectRoot, "scripts/verify-server-build.mjs"), layout.site], { cwd: projectRoot });
  } finally {
    await rm(features, { force: true });
  }
  return Object.freeze({ layout, python: hostPython, thtk, fonts });
}

export async function buildImportArtifacts({
  projectRoot,
  hostRoot,
  music = "midi,ogg",
  python = "python",
  rebuildHostedBase = false,
  testBuild = false,
  siteUrl,
  games,
}) {
  const frontend = await resolveHostFrontend({ projectRoot, siteUrl });
  let layout = await inspectHostWorkspace(hostRoot, { music, games });
  if (!rebuildHostedBase && await reusableHostedBase(projectRoot, layout, { siteUrl: frontend.siteUrl })) {
    console.log(`Reusing verified hosted base: ${layout.site}`);
  } else {
    ({ layout } = await buildHostedSite({ projectRoot, hostRoot, music, python, siteUrl: frontend.siteUrl, games }));
  }
  const selected = Object.keys(layout.games);
  await assembleImportSite({ projectRoot, layout, frontend, testBuild, games: selected });
  console.log("[Import] Building game-content packages");
  await publishImportPackages(projectRoot, layout);
  return Object.freeze({ layout });
}

export async function buildNoDownloadSite({ projectRoot, hostRoot, siteUrl, testBuild, output, games }) {
  const frontend = await resolveHostFrontend({ projectRoot, siteUrl });
  const paths = hostWorkspacePaths(hostRoot);
  if (!await fileExists(resolve(paths.site, "site-manifest.json"))) {
    throw new Error("--no-download requires an existing Hosted build in dist/site; run host:build once to prepare it");
  }
  const manifest = JSON.parse(await readFile(resolve(paths.site, "site-manifest.json"), "utf8"));
  const selected = normalizeProductSelection(games ?? Object.keys(manifest.games));
  if (selected.some(game => !Object.hasOwn(manifest.games, game))) throw new Error("Requested games are missing from the Hosted site");
  const layout = Object.freeze({ ...hostWorkspacePaths(hostRoot, selected), hostConfig: await readHostConfig(paths.config) });
  const target = output ? resolve(output) : layout.importSite;
  const contains = (parent, child) => {
    const path = relative(parent, child);
    return !isAbsolute(path) && path !== ".." && !path.startsWith(".." + sep);
  };
  if ([layout.site, layout.runtimeRelease, layout.importPackages, resolve(layout.root, "games")]
      .some(path => contains(path, target) || contains(target, path))) {
    throw new Error("--output must be separate from the Hosted site, Runtime Release, and game content directories");
  }
  await assembleImportSite({ projectRoot, layout, frontend, testBuild: testBuild ?? (manifest.shared?.testBuild === true), games: selected,
    output: target, noDownloadManifest: manifest });
  return Object.freeze({ layout, output: target });
}

async function assembleImportSite({ projectRoot, layout, frontend, testBuild, games,
    output = layout.importSite, noDownloadManifest }) {
  const features = await prepareFeatureConfig(projectRoot, layout, "import", undefined, noDownloadManifest);
  try {
    console.log("[Import] Assembling import site");
    await run(process.execPath, [
      script(projectRoot, "scripts/package-server.mjs"),
      `--output=${output}`,
      ...(frontend.siteUrl ? [`--site-url=${frontend.siteUrl}`] : []),
      `--feature-config=${features}`,
      `--site-manifest=${resolve(layout.site, "site-manifest.json")}`,
      `--runtime-release=${layout.runtimeRelease}`,
      `--artwork-dir=${resolve(layout.site, "assets")}`,
      `--games=${games.join(",")}`,
      "--profile=web-validation-self-host-import",
      `--test-build=${testBuild ? "1" : "0"}`,
      ...(noDownloadManifest ? ["--no-download"] : []),
    ], { cwd: projectRoot });
    await run(process.execPath, [script(projectRoot, "scripts/verify-server-build.mjs"), output], { cwd: projectRoot });
  } finally {
    await rm(features, { force: true });
  }
}
