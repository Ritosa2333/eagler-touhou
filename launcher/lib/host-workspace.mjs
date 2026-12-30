import { existsSync } from "node:fs";
import { stat } from "node:fs/promises";
import { resolve } from "node:path";
import { DEFAULT_BUILD_GAMES, FORMAL_PACKAGE_GAMES, normalizeProductSelection } from "./product-selection.mjs";
import { PRODUCT_CONTENT } from "./content-definition.mjs";
import { TH13_PREPARED_CONTENT_MARKERS } from "./th13-content-layout.mjs";
import { hostConfigWarnings, readHostConfig } from "./host-config.mjs";

export const HOST_WORKSPACE_SCHEMA = "eagler-touhou/host-workspace/1";
export const HOST_WORKSPACE_GAMES = DEFAULT_BUILD_GAMES;

function normalizeMusic(music) {
  const values = Array.isArray(music) ? music : String(music || "midi,ogg").split(",");
  const modes = [...new Set(values.map(value => String(value).trim().toLowerCase()).filter(Boolean))];
  if (!modes.length) modes.push("midi", "ogg");
  if (modes.some(mode => !["midi", "ogg"].includes(mode))) {
    throw new Error("the self-host workflow supports only midi or midi,ogg; use the site assembly entry for WAV/custom music layouts");
  }
  if (!modes.includes("midi")) modes.unshift("midi");
  return modes;
}

async function requireFile(path, label) {
  let info;
  try { info = await stat(path); } catch { throw new Error(`${label} not found: ${path}`); }
  if (!info.isFile() || info.size <= 0) throw new Error(`${label} is not a non-empty file: ${path}`);
  return path;
}

async function requireDirectory(path, label) {
  let info;
  try { info = await stat(path); } catch { throw new Error(`${label} not found: ${path}`); }
  if (!info.isDirectory()) throw new Error(`${label} is not a directory: ${path}`);
  return path;
}

async function preparedAlternativeReady(gameRoot, alternative, additionalMarkers) {
  if (!alternative?.directory) return false;
  const root = resolve(gameRoot, alternative.directory);
  const markerSets = [additionalMarkers, alternative.markerFiles, ...(alternative.legacyMarkerFiles || [])];
  for (const markers of markerSets) {
    if (!markers?.length) continue;
    let ready = true;
    for (const marker of markers) {
      const info = await stat(resolve(root, marker)).catch(() => null);
      if (!info?.isFile() || info.size <= 0) {
        ready = false;
        break;
      }
    }
    if (ready) return true;
  }
  return false;
}

export function hostWorkspacePaths(root, games) {
  const hostRoot = resolve(root);
  const selected = normalizeProductSelection(games);
  const gamesRoot = resolve(hostRoot, "games");
  const distRoot = resolve(hostRoot, "dist");
  return Object.freeze({
    schema: HOST_WORKSPACE_SCHEMA,
    root: hostRoot,
    config: resolve(hostRoot, "eagler-touhou.config.json"),
    runtimeRelease: resolve(hostRoot, "runtime-release"),
    dist: distRoot,
    site: resolve(distRoot, "site"),
    importSite: resolve(distRoot, "import-site"),
    importPackages: resolve(distRoot, "import"),
    shared: resolve(hostRoot, "shared"),
    games: Object.freeze(Object.fromEntries(selected.map(game => [game, resolve(gamesRoot, game)]))),
    packageGames: Object.freeze(selected.filter(game => FORMAL_PACKAGE_GAMES.includes(game))),
  });
}

export async function inspectHostWorkspace(root, { music = ["midi", "ogg"], games } = {}) {
  const layout = hostWorkspacePaths(root, games);
  const selected = Object.keys(layout.games);
  const modes = normalizeMusic(music);
  const hostConfig = await readHostConfig(layout.config);
  await requireDirectory(layout.runtimeRelease, "Runtime Release directory");
  // The doctor can diagnose a fresh operator directory before parser dependencies are installed.
  const { verifyRuntimeRelease } = await import("./runtime-release.mjs");
  const runtimeRelease = await verifyRuntimeRelease(layout.runtimeRelease, { requiredGames: games === undefined ? undefined : selected });
  for (const game of layout.packageGames) {
    await requireDirectory(layout.games[game], `${game.toUpperCase()} game directory`);
  }

  for (const game of layout.packageGames) {
    const declaration = PRODUCT_CONTENT[game]?.original;
    if (!declaration) throw new Error(`${game}: original-content input declaration is missing`);
    for (const name of declaration.files || []) {
      await requireFile(resolve(layout.games[game], name), `${game.toUpperCase()} ${name}`);
    }
    const markers = game === "th13" ? TH13_PREPARED_CONTENT_MARKERS : undefined;
    const prepared = await preparedAlternativeReady(layout.games[game], declaration.preparedAlternative, markers);
    if (modes.includes("ogg") && !prepared) {
      for (const name of declaration.oggSourceFiles || []) {
        await requireFile(resolve(layout.games[game], name), `${game.toUpperCase()} OGG source ${name}`);
      }
    }
  }

  const bundledUnicode = resolve(layout.shared, "unifont.otf");
  const bundledJapanese = existsSync(resolve(layout.shared, "msgothic.ttc"))
    ? resolve(layout.shared, "msgothic.ttc") : resolve(layout.shared, "japanese-font.otf");
  return Object.freeze({
    ...layout,
    music: Object.freeze(modes),
    bundledFonts: Object.freeze({
      unicode: existsSync(bundledUnicode) ? bundledUnicode : null,
      japanese: existsSync(bundledJapanese) ? bundledJapanese : null,
    }),
    hostConfig,
    warnings: hostConfigWarnings(hostConfig),
    runtimeReleaseSchema: runtimeRelease.schema,
  });
}
