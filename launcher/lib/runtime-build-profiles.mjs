import { readFile } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { PRODUCT_GAMES } from "./contracts/product-catalog.mjs";
import { WORKSPACE_REPOSITORIES, launcherRoot } from "./workspace-layout.mjs";
import { projectConfigurationPath } from "./source-layout.mjs";

export const RUNTIME_BUILD_SCHEMA = "eagler-touhou/runtime-builds/1";
const CONFIG_URL = pathToFileURL(projectConfigurationPath("runtime-builds.json", launcherRoot()));
let cachedConfig = null;

function plainObject(value) {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function validateFeaturePolicy(value, label) {
  if (value !== true && value !== false && value !== "configurable") {
    throw new Error(`${label} must be true, false, or configurable`);
  }
}

function validateCache(cache, label) {
  if (!plainObject(cache)) throw new Error(`${label} cache must be an object`);
  for (const [key, value] of Object.entries(cache)) {
    if (!/^[A-Z][A-Z0-9_]*$/.test(key)) throw new Error(`${label} invalid CMake cache key: ${key}`);
    if (!["string", "boolean", "number"].includes(typeof value)) {
      throw new Error(`${label} unsupported CMake cache value: ${key}`);
    }
  }
}

function validateSourceBuild(value, label, partial = false) {
  if (value == null) return;
  if (!plainObject(value) || ((!partial || value.kind != null) && !["cmake", "node", "managed-import"].includes(value.kind))) {
    throw new Error(`${label} invalid sourceBuild`);
  }
  if (value.build != null && (!Array.isArray(value.build) || !value.build.length ||
      value.build.some(arg => typeof arg !== "string" || !arg || arg.includes("\0")) ||
      /[\\:]/.test(value.build[0]) || value.build[0].split("/").some(part => !part || part === "." || part === ".."))) {
    throw new Error(`${label} invalid sourceBuild command`);
  }
  if (["node", "managed-import"].includes(value.kind) && !value.build) throw new Error(`${label} missing sourceBuild command`);
  if (value.commonInputs != null && (!Array.isArray(value.commonInputs) || value.commonInputs.some(input =>
      typeof input !== "string" || /[\\:\0]/.test(input) || input.split("/").some(part => !part || part === "." || part === "..")))) {
    throw new Error(`${label} invalid sourceBuild commonInputs`);
  }
  for (const key of ["commonMarker", "netplayCommonDirectory"]) {
    if (value[key] != null && (typeof value[key] !== "string" || /[\\:\0]/.test(value[key]) ||
        value[key].split("/").some(part => !part || part === "." || part === ".."))) {
      throw new Error(`${label} invalid sourceBuild ${key}`);
    }
  }
  if (value.practiceFlag != null && (typeof value.practiceFlag !== "string" || !/^--[a-z-]+$/.test(value.practiceFlag))) {
    throw new Error(`${label} invalid sourceBuild practiceFlag`);
  }
}

export function validateRuntimeBuildConfig(config) {
  if (!plainObject(config) || config.schema !== RUNTIME_BUILD_SCHEMA) throw new Error("invalid runtime build config schema");
  if (!plainObject(config.defaults)) throw new Error("runtime build defaults are missing");
  validateCache(config.defaults.cache, "defaults");
  if (!plainObject(config.games)) throw new Error("runtime build games are missing");

  const registered = Object.keys(PRODUCT_GAMES).filter(game => !PRODUCT_GAMES[game].buildOptIn || Object.hasOwn(config.games, game)).sort();
  const configured = Object.keys(config.games).sort();
  if (registered.join("\0") !== configured.join("\0")) {
    throw new Error(`runtime build config games must match product registry: ${configured.join(", ")}`);
  }

  for (const [game, entry] of Object.entries(config.games)) {
    const label = `runtime build ${game}`;
    if (!plainObject(entry) || !["cmake", "prebuilt"].includes(entry.builder)) throw new Error(`${label} has invalid builder`);
    validateSourceBuild(entry.sourceBuild, label);
    if (typeof entry.workspaceRepository !== "string" || !WORKSPACE_REPOSITORIES[entry.workspaceRepository]) {
      throw new Error(`${label} workspaceRepository is required`);
    }
    if (!plainObject(entry.variants) || !entry.variants.normal) throw new Error(`${label} normal variant is required`);
    if (entry.builder === "cmake" && (typeof entry.assetRootVariable !== "string" || !/^TH\d+_ASSET_ROOT$/.test(entry.assetRootVariable))) {
      throw new Error(`${label} assetRootVariable is required for CMake builds`);
    }
    for (const [variant, definition] of Object.entries(entry.variants)) {
      const variantLabel = `${label}/${variant}`;
      if (!plainObject(definition) || !plainObject(definition.features)) throw new Error(`${variantLabel} features are required`);
      if (definition.workspaceRepository != null &&
          (typeof definition.workspaceRepository !== "string" || !WORKSPACE_REPOSITORIES[definition.workspaceRepository])) {
        throw new Error(`${variantLabel} workspaceRepository must name a declared workspace repository`);
      }
      validateFeaturePolicy(definition.features.thcrap, `${variantLabel} thcrap`);
      validateFeaturePolicy(definition.features.thprac, `${variantLabel} thprac`);
      validateCache(definition.cache, variantLabel);
      validateSourceBuild(definition.sourceBuild, variantLabel, true);
    }
    const expectsMultiplayer = !!PRODUCT_GAMES[game].multiplayerRuntime;
    if (expectsMultiplayer !== !!entry.variants.multiplayer) {
      throw new Error(`${label} multiplayer variant must match product registry`);
    }
  }
  return config;
}

export async function loadRuntimeBuildConfig(url = CONFIG_URL) {
  if (url === CONFIG_URL && cachedConfig) return cachedConfig;
  const config = validateRuntimeBuildConfig(JSON.parse(await readFile(url, "utf8")));
  if (url === CONFIG_URL) cachedConfig = config;
  return config;
}

export async function getRuntimeBuildProfile(game, variant = "normal") {
  const config = await loadRuntimeBuildConfig();
  const gameEntry = config.games[game];
  if (!gameEntry) throw new Error(`unknown Runtime game: ${game}`);
  const definition = gameEntry.variants[variant];
  if (!definition) throw new Error(`${game}: unknown Runtime build variant: ${variant}`);
  return { game, variant, ...gameEntry,
    workspaceRepository: definition.workspaceRepository ?? gameEntry.workspaceRepository,
    definition, defaults: config.defaults };
}

function resolveFeature(policy, override, label) {
  if (policy === "configurable") {
    if (typeof override !== "boolean") throw new Error(`${label} requires an explicit boolean`);
    return override;
  }
  if (override != null && override !== policy) throw new Error(`${label} is fixed to ${policy}`);
  return policy;
}

export function cmakeCacheArguments(cache) {
  return Object.entries(cache).map(([key, value]) => `-D${key}=${typeof value === "boolean" ? (value ? "ON" : "OFF") : value}`);
}

export async function resolveRuntimeBuild({ game, variant = "normal", thcrap, thprac, assetRoot = null } = {}) {
  const profile = await getRuntimeBuildProfile(game, variant);
  if (profile.builder !== "cmake") throw new Error(`${game}/${variant} is ${profile.builder}, not a CMake build`);
  const resolvedThcrap = resolveFeature(profile.definition.features.thcrap, thcrap, `${game}/${variant} thcrap`);
  const resolvedThprac = resolveFeature(profile.definition.features.thprac, thprac, `${game}/${variant} thprac`);
  const cache = {
    ...profile.defaults.cache,
    ...profile.definition.cache,
    TH_ENABLE_THCRAP: resolvedThcrap,
    TH_ENABLE_THPRAC: resolvedThprac,
  };
  if (assetRoot) cache[profile.assetRootVariable] = assetRoot;
  return Object.freeze({
    game,
    variant,
    builder: profile.builder,
    workspaceRepository: profile.workspaceRepository,
    sourceDirectory: WORKSPACE_REPOSITORIES[profile.workspaceRepository],
    assetRootVariable: profile.assetRootVariable,
    features: Object.freeze({ thcrap: resolvedThcrap, thprac: resolvedThprac }),
    cache: Object.freeze(cache),
    cmakeArguments: Object.freeze(cmakeCacheArguments(cache)),
  });
}

export function runtimeBuildConfigPath() {
  return fileURLToPath(CONFIG_URL);
}

export function hasPracticeBindings(game, commands) {
  if (!commands) return false;
  const files = JSON.parse(commands).filter(entry =>
    (entry.command ?? entry.arguments?.join(' ') ?? '').includes('THPRAC_PORTABLE=1')
  ).map(entry => entry.file.replaceAll('\\', '/'));
  return files.some(name => name.endsWith('/thprac_' + game + '.cpp')) &&
    ['GameManager', 'MainMenu', 'Player'].every(unit =>
      files.some(name => name.endsWith('/bound/' + unit + '.cpp')));
}
