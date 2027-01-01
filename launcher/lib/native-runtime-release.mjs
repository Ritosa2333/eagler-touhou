import {createHash, randomUUID} from 'node:crypto';
import {copyFile, mkdir, readFile, readdir, realpath, rename, rm, stat, writeFile} from 'node:fs/promises';
import {dirname, isAbsolute, relative, resolve} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {gameIdForProduct, HOST_PROTOCOL, isMultiplayerProductId, isProductId, PRODUCT_GAMES, sdlProgramFiles} from '../../common/contracts/product-catalog.mjs';
import {hasSdlRuntimeContract} from '../../common/contracts/sdl-runtime-identity.mjs';
import {PC98_EXECUTABLES} from '../../common/families/pc98/runtime-execution.mjs';
import {multiplayerProgram} from '../../common/families/pc98/runtime-program.mjs';
import {createFileIdentityReader} from './file-identity.mjs';
import {fileSetIdentity, verifyReleaseManifest, writeReleaseManifest} from './release-manifest.mjs';

export const NATIVE_RUNTIME_SCHEMA = 'eagler-touhou/native-runtime/1';
export const NATIVE_RUNTIME_FILE = 'native-runtime.json';
export const NATIVE_BUILD_FILE = 'native-build.json';
export const NATIVE_BUILD_SCHEMA = 'eagler-touhou/native-build/1';
const MAX_METADATA = 1024 * 1024;
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const order = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const inside = (root, path) => {
  const name = relative(root, path);
  return name !== '..' && !name.startsWith('..' + (process.platform === 'win32' ? '\\' : '/')) && !isAbsolute(name);
};
const safePath = path => typeof path === 'string' && path.length <= 256 && path.split('/').every(part =>
  /^[A-Za-z0-9][A-Za-z0-9._+ -]*$/.test(part) && !/[. ]$/.test(part));
const targetName = value => typeof value === 'string' && /^[a-z][a-z0-9_]*-(?:x86|x64|arm64|arm)$/.test(value);

function compatibilityOf(value) {
  if (value === undefined) return undefined;
  if (!value || !/^[a-f0-9]{64}$/.test(value.generation) || !Array.isArray(value.buildWords) ||
      ![3, 4].includes(value.buildWords.length) ||
      value.buildWords.some(word => !Number.isInteger(word) || word < 0 || word > 0xffffffff))
    throw new Error('Invalid native Runtime compatibility declaration');
  return {generation:value.generation, buildWords:[...value.buildWords]};
}

function nativeIdentity(generation) {
  return {generation, buildWords:Array.from({length:4}, (_, i) =>
    Number.parseInt(generation.slice(i * 8, i * 8 + 8), 16) >>> 0)};
}

// A game opts into an audited gameplay revision in its installation receipt.
// Never infer compatibility from the product, transport or reader alone.
function resolveCompatibility(product, protocol, reference, verified) {
  if (protocol === undefined) return verified;
  const protocols = isMultiplayerProductId(product) && PRODUCT_GAMES[gameIdForProduct(product)]?.multiplayer?.nativeProtocols;
  if (!Number.isSafeInteger(protocol) || protocol < 1 || !protocols || !Object.hasOwn(protocols, protocol) ||
      !/^[a-f0-9]{64}$/.test(protocols[protocol]))
    throw new Error('Unknown native Runtime gameplay protocol');
  // Frozen Web programs have their own verified generation and execution hash.
  if (reference?.kind === 'web') return verified;
  const identity = nativeIdentity(protocols[protocol]);
  if (verified && JSON.stringify(verified) !== JSON.stringify(identity))
    throw new Error('Native Runtime reference conflicts with the gameplay protocol');
  return identity;
}

function webRoot(product) {
  const game = gameIdForProduct(product), entry = PRODUCT_GAMES[game]?.multiplayerRuntime;
  if (!product.endsWith('mp') || typeof entry !== 'string') throw new Error('Native compatibility needs a multiplayer product');
  const path = entry.replace(/^\.\//, ''), offset = path.lastIndexOf('/') + 1;
  return {game, root:path.slice(0, offset), entry:path.slice(offset)};
}

function webExecution(program, game) {
  const files = new Map(program.files.map(file => [file.path, file]));
  const programFiles = PRODUCT_GAMES[game].sdlProgram ? sdlProgramFiles(game, path => files.has(path)) : null;
  const execution = files.get(programFiles?.wasm ?? PC98_EXECUTABLES[game] ?? game + '.wasm');
  if (!execution) throw new Error('Native Runtime Web execution is missing');
  return execution;
}

async function compatibilityFromReference(reference, product) {
  if (reference?.kind === 'native') {
    const metadata = reference.runtime;
    if (metadata?.product !== product || nativeRuntimeGeneration(metadata) !== metadata.generation ||
        !metadata.variants.some(variant => variant.target === reference.target) || !/^sha256-[a-f0-9]{64}$/.test(reference.releaseId))
      throw new Error('Native Runtime compatibility reference mismatch');
    return compatibilityOf(metadata.compatibility) ?? nativeIdentity(metadata.generation);
  }
  if (reference?.kind !== 'web') throw new Error('Invalid native Runtime compatibility reference');
  // The pure contract runs on the repository's Node >=22.18 baseline. Native
  // verification does not need the browser contract compiler or its build lock.
  const {canonicalRuntimePayload, validateRuntimeGeneration} = await import('../src/contracts/runtime-generations.mts');
  const {game, root, entry} = webRoot(product);
  const program = validateRuntimeGeneration(reference);
  if (reference.root !== root || program.entry !== entry ||
      sha(canonicalRuntimePayload(program.entry, program.files)) !== program.generation)
    throw new Error('Native Runtime Web reference mismatch');
  const execution = webExecution(program, game);
  // These are the existing game handshakes: th09 uses 96 bits, the stage games 128.
  const buildWords = Array.from({length:game === 'th09' ? 3 : 4}, (_, i) =>
    Number.parseInt(execution.sha256.slice(i * 8, i * 8 + 8), 16) >>> 0);
  return {generation:program.generation, buildWords};
}

async function readWebCompatibility(input, product, output, identify, observed) {
  if (!input || typeof input.site !== 'string' || !/^[a-f0-9]{64}$/.test(input.generation))
    throw new Error('Native compatibility needs a frozen Web Runtime');
  const {game, root} = webRoot(product), site = await realpath(input.site);
  const directory = resolve(site, root, input.generation);
  if (inside(directory, output)) throw new Error('Native Runtime output overlaps its Web reference');
  const descriptor = resolve(directory, 'runtime-generation.json');
  const descriptorIdentity = await identify(descriptor);
  if (descriptorIdentity.bytes > MAX_METADATA) throw new Error('Web Runtime declaration exceeds its size limit');
  const raw = JSON.parse(await readFile(descriptor, 'utf8'));
  const {verifyRuntimeGenerationDirectory} = await import('./runtime-generations.mjs');
  const program = await verifyRuntimeGenerationDirectory(site, root, raw);
  if (program.generation !== input.generation) throw new Error('Frozen Web Runtime generation mismatch');
  const reference = {kind:'web', root, ...program}, compatibility = await compatibilityFromReference(reference, product);
  const manifest = JSON.parse(await readFile(resolve(directory, 'manifest.json'), 'utf8'));
  if (manifest.game !== game || manifest.protocol !== HOST_PROTOCOL) throw new Error('Web Runtime product or protocol mismatch');
  const execution = webExecution(program, game);
  if (Object.hasOwn(PC98_EXECUTABLES, game)) {
    // One directory serves both modes. In particular, a rollback helper
    // cannot stand in for the gameplay core even with a valid file digest.
    const files = Object.fromEntries(program.files.filter(file => file.path !== 'manifest.json')
      .map(({path, bytes, sha256}) => [path, {bytes, sha256}]));
    if (!isDeepStrictEqual(files, manifest.files) ||
        !isDeepStrictEqual(manifest.multiplayer, multiplayerProgram(game, files)))
      throw new Error('Web Runtime PC-98 multiplayer program mismatch');
  } else if (hasSdlRuntimeContract(game)) {
    const {runtimeFileNames, verifyRuntimeProgram} = await import('./runtime-release.mjs');
    const files = Object.fromEntries(program.files.map(file => [file.path, file]));
    runtimeFileNames(game, files, 'multiplayer', {published: true});
    await verifyRuntimeProgram(directory, game, 'multiplayer', files);
  } else {
    if (manifest.game !== game || manifest.product !== product || manifest.variant !== 'multiplayer' ||
        manifest.profile !== 'multiplayer' || manifest.features?.multiplayer !== true || manifest.execution?.sha256 !== execution.sha256)
      throw new Error('Web Runtime game build does not match its execution');
  }
  observed.push({path:descriptor, identity:descriptorIdentity});
  for (const file of program.files) {
    const path = resolve(directory, file.path), identity = await identify(path);
    if (identity.bytes !== file.bytes || identity.sha256 !== file.sha256) throw new Error('Web Runtime changed during native preparation');
    observed.push({path, identity});
  }
  return {reference, compatibility, root:directory};
}

async function readCompatibility(input, product, output, identify, observed) {
  if (input?.kind === 'web') return readWebCompatibility(input, product, output, identify, observed);
  if (input?.kind !== 'native' || typeof input.root !== 'string' || !targetName(input.target))
    throw new Error('Native compatibility needs a prepared native package or frozen Web Runtime');
  const root = await realpath(input.root);
  if (inside(root, output)) throw new Error('Native Runtime output overlaps its compatibility reference');
  const prepared = await prepareNativeRuntime(root, {product, target:input.target});
  const descriptor = resolve(root, NATIVE_RUNTIME_FILE), identity = await identify(descriptor);
  if (identity.bytes > MAX_METADATA) throw new Error('Native Runtime declaration exceeds its size limit');
  const runtime = JSON.parse(await readFile(descriptor, 'utf8'));
  const reference = {kind:'native', target:input.target, releaseId:prepared.releaseId, runtime};
  const compatibility = await compatibilityFromReference(reference, product);
  if (compatibility.generation !== prepared.runtimeGeneration || compatibility.buildWords.some((word, i) => word !== prepared.buildWords[i]))
    throw new Error('Native compatibility reference changed during preparation');
  observed.push({path:descriptor, identity});
  const manifest = await verifyReleaseManifest(root);
  if (manifest.releaseId !== prepared.releaseId) throw new Error('Native compatibility reference changed during preparation');
  for (const name of ['release-manifest.json', 'deployment.json', 'checksums.txt']) {
    const path = resolve(root, name);
    observed.push({path, identity:await identify(path)});
  }
  for (const file of manifest.files) {
    const path = resolve(root, file.path), actual = await identify(path);
    if (actual.bytes !== file.bytes || actual.sha256 !== file.sha256) throw new Error('Native compatibility reference changed during preparation');
    observed.push({path, identity:actual});
  }
  return {reference, compatibility, root};
}

function validateBuild(build, product, variant, compatibility = false) {
  const entry = variant.files.find(file => file.path === variant.entry);
  if (!build || build.schema !== NATIVE_BUILD_SCHEMA || build.product !== product || build.target !== variant.target ||
      !entry || build.entry !== variant.entry || build.bytes !== entry.bytes || build.sha256 !== entry.sha256 ||
      typeof build.compiler?.id !== 'string' || !build.compiler.id || typeof build.compiler.version !== 'string' ||
      !build.compiler.version || !Number.isSafeInteger(build.compiler.standard) || build.compiler.standard < 17)
    throw new Error('Native Runtime build receipt does not match its target or entry');
  if (compatibility && build.runtimeReader !== 2)
    throw new Error('Native Runtime compatibility requires reader 2 in its build receipt');
}

function variantsOf(value) {
  if (!value || value.schema !== NATIVE_RUNTIME_SCHEMA || !isProductId(value.product) ||
      !Array.isArray(value.variants) || !value.variants.length || value.variants.length > 16)
    throw new Error('Invalid native Runtime declaration');
  const targets = new Set();
  let count = 0;
  const variants = value.variants.map(variant => {
    if (!variant || !targetName(variant.target) || targets.has(variant.target) ||
        !safePath(variant.entry) ||
        !Array.isArray(variant.files) || !variant.files.length)
      throw new Error('Invalid native Runtime target or entry');
    targets.add(variant.target);
    const seen = new Set();
    const files = variant.files.map(file => {
      const key = variant.target.startsWith('windows-') && typeof file?.path === 'string' ? file.path.toLowerCase() : file?.path;
      if (!file || !safePath(file.path) || key === NATIVE_RUNTIME_FILE || seen.has(key) ||
          !Number.isSafeInteger(file.bytes) || file.bytes <= 0 || !/^[a-f0-9]{64}$/.test(file.sha256))
        throw new Error('Invalid native Runtime file identity');
      seen.add(key);
      return {path:file.path, bytes:file.bytes, sha256:file.sha256};
    }).sort((a, b) => order(a.path, b.path));
    count += files.length;
    if (count > 2048 || !files.some(file => file.path === variant.entry))
      throw new Error('Native Runtime entry is outside its file set');
    return {target:variant.target, entry:variant.entry, files};
  }).sort((a, b) => order(a.target, b.target));
  return variants;
}

export function nativeRuntimeGeneration(value) {
  const variants = variantsOf(value);
  const header = [NATIVE_RUNTIME_SCHEMA, value.product, variants.map(({target, entry}) => [target, entry])];
  const compatibility = compatibilityOf(value.compatibility);
  if (compatibility) header.push([compatibility.generation, compatibility.buildWords]);
  const declaration = JSON.stringify(header);
  const files = [{path:'native-runtime.json', bytes:Buffer.byteLength(declaration), sha256:sha(declaration)},
    ...variants.flatMap(variant => variant.files.map(file => ({...file, path:variant.target + '/' + file.path})))];
  files.sort((a, b) => order(a.path, b.path));
  return fileSetIdentity(files.map(file => file.path), files).version.slice(7);
}

/** File integrity and native selection. Gameplay compatibility is a release
 * declaration to validate with these exact participants, not inferred here. */
export async function prepareNativeRuntime(root, {product, target}) {
  root = await realpath(root);
  if (!isProductId(product) || !targetName(target)) throw new Error('Invalid requested native Runtime');
  const manifest = await verifyReleaseManifest(root, {exactFiles:true});
  if (manifest.profile !== 'native-runtime') throw new Error('Not a native Runtime release');
  const declarationFile = resolve(root, NATIVE_RUNTIME_FILE);
  if ((await stat(declarationFile)).size > MAX_METADATA) throw new Error('Native Runtime declaration exceeds its size limit');
  const raw = await readFile(declarationFile);
  if (raw.length > MAX_METADATA) throw new Error('Native Runtime declaration exceeds its size limit');
  const metadata = JSON.parse(raw);
  const variants = variantsOf(metadata);
  const generation = nativeRuntimeGeneration(metadata);
  if (metadata.product !== product || metadata.generation !== generation)
    throw new Error('Native Runtime product or generation mismatch');
  const selected = variants.find(variant => variant.target === target);
  if (!selected || manifest.parameters?.nativeTarget !== target)
    throw new Error('Native Runtime target mismatch');
  const {nativeBuild, compatibilityReference:reference} = manifest.parameters;
  const compatibility = compatibilityOf(metadata.compatibility);
  validateBuild(nativeBuild, product, selected, compatibility !== undefined);
  const verified = reference === undefined ? undefined : await compatibilityFromReference(reference, product);
  const expectedIdentity = resolveCompatibility(product, nativeBuild.protocol, reference, verified);
  if (JSON.stringify(expectedIdentity) !== JSON.stringify(compatibility))
    throw new Error('Native Runtime compatibility reference mismatch');
  const expected = new Map(selected.files.map(file => [file.path, file]));
  if (manifest.files.length !== expected.size + 1 || !manifest.files.some(file => file.path === NATIVE_RUNTIME_FILE))
    throw new Error('Native Runtime release inventory mismatch');
  for (const file of manifest.files) {
    if (file.path === NATIVE_RUNTIME_FILE) continue;
    const declared = expected.get(file.path);
    if (!declared || declared.bytes !== file.bytes || declared.sha256 !== file.sha256 ||
        !inside(root, await realpath(resolve(root, file.path))))
      throw new Error('Native Runtime payload mismatch: ' + file.path);
  }
  const identity = compatibility ?? nativeIdentity(generation);
  return {root, product, target, entry:resolve(root, selected.entry), generation,
    runtimeGeneration:identity.generation,
    buildWords:Array.from({length:4}, (_, i) => identity.buildWords[i] ?? 0),
    releaseId:manifest.releaseId};
}

/** Assemble an immutable group from explicit CMake installation file lists.
 * Each target carries only its own payload plus the common group declaration. */
export async function packageNativeRuntimes(recipe, output) {
  if (!recipe || !isProductId(recipe.product) || !recipe.sources || !Object.keys(recipe.sources).length ||
      !Array.isArray(recipe.packages) || !recipe.packages.length || recipe.packages.length > 16)
    throw new Error('Native Runtime packaging needs product, sources and installed packages');
  output = resolve(output);
  await mkdir(output, {recursive:true});
  output = await realpath(output);
  const identify = createFileIdentityReader(), observed = [], inputs = new Map();
  if (recipe.parameters && Object.hasOwn(recipe.parameters, 'compatibilityReference')) throw new Error('Compatibility is prepared from a verified Runtime');
  const agreement = recipe.compatibility === undefined ? undefined :
    await readCompatibility(recipe.compatibility, recipe.product, output, identify, observed);
  const variants = [];
  for (const item of recipe.packages) {
    if (!targetName(item.target) || inputs.has(item.target) || (item.files !== undefined && item.installManifest !== undefined))
      throw new Error('Invalid installed native Runtime package');
    const root = await realpath(item.root);
    if (inside(root, output) || inside(output, root)) throw new Error('Native Runtime output overlaps an input');
    const buildPath = resolve(root, NATIVE_BUILD_FILE);
    const buildIdentity = await identify(buildPath);
    if (buildIdentity.bytes > 64 * 1024) throw new Error('Native Runtime build receipt exceeds its size limit');
    const build = JSON.parse(await readFile(buildPath, 'utf8'));
    observed.push({path:buildPath, identity:buildIdentity});
    inputs.set(item.target, {root, build});
    const names = item.installManifest === undefined ? item.files :
      (await readFile(item.installManifest, 'utf8')).split(/\r?\n/).filter(Boolean).map(path => {
        if (!isAbsolute(path) || !inside(root, resolve(path))) throw new Error('Native Runtime install manifest escapes its root');
        return relative(root, resolve(path)).replaceAll('\\', '/');
      });
    if (!Array.isArray(names) || !names.length) throw new Error('Native Runtime needs an installation file list');
    const files = [];
    for (const name of names) {
      if ((item.target.startsWith('windows-') ? name.toLowerCase() : name) === NATIVE_BUILD_FILE) continue;
      if (!safePath(name) || name === NATIVE_RUNTIME_FILE) throw new Error('Invalid installed native Runtime path');
      const path = await realpath(resolve(root, name));
      if (!inside(root, path)) throw new Error('Installed native Runtime file escapes its root');
      const identity = await identify(path);
      observed.push({path, identity});
      files.push({path:name, ...identity});
    }
    const variant = {target:item.target, entry:item.entry, files};
    validateBuild(build, recipe.product, variant, agreement !== undefined || build?.protocol !== undefined);
    variants.push(variant);
  }
  const metadata = {schema:NATIVE_RUNTIME_SCHEMA, product:recipe.product, variants};
  const protocol = inputs.get(variants[0].target).build.protocol;
  if (variants.some(variant => inputs.get(variant.target).build.protocol !== protocol))
    throw new Error('Mixed native Runtime gameplay protocols');
  const identity = resolveCompatibility(recipe.product, protocol, agreement?.reference, agreement?.compatibility);
  if (identity) metadata.compatibility = identity;
  metadata.variants = variantsOf(metadata);
  metadata.generation = nativeRuntimeGeneration(metadata);
  const text = JSON.stringify(metadata, null, 2) + '\n';
  if (Buffer.byteLength(text) > MAX_METADATA) throw new Error('Native Runtime declaration exceeds its size limit');
  const destination = resolve(output, metadata.generation);
  if (agreement && (inside(agreement.root, destination) || inside(destination, agreement.root)))
    throw new Error('Native Runtime destination overlaps its compatibility reference');
  const parameters = variant => ({...(recipe.parameters ?? {}), nativeTarget:variant.target,
    nativeBuild:inputs.get(variant.target).build, ...(agreement ? {compatibilityReference:agreement.reference} : {})});
  const stableInputs = async () => {
    for (const {path, identity} of observed) {
      const actual = await identify(path);
      if (actual.bytes !== identity.bytes || actual.sha256 !== identity.sha256)
        throw new Error('Native Runtime input changed during packaging: ' + path);
    }
  };
  let existing = true;
  try {await stat(destination);} catch (error) {if (error.code === 'ENOENT') existing = false; else throw error;}
  if (existing) {
    for (const entry of await readdir(destination, {withFileTypes:true})) {
      if (!entry.isDirectory() || !inputs.has(entry.name)) throw new Error('Unexpected native Runtime group entry: ' + entry.name);
    }
    const prepared = [];
    for (const variant of metadata.variants) prepared.push(await prepareNativeRuntime(resolve(destination, variant.target),
      {product:metadata.product, target:variant.target}));
    if (prepared.some(item => item.generation !== metadata.generation)) throw new Error('Existing native Runtime group mismatch');
    for (const variant of metadata.variants) {
      const manifest = await verifyReleaseManifest(resolve(destination, variant.target));
      if (JSON.stringify(manifest.sources) !== JSON.stringify(recipe.sources) ||
          JSON.stringify(manifest.parameters) !== JSON.stringify(parameters(variant)))
        throw new Error('Existing native Runtime group provenance mismatch');
    }
    await stableInputs();
    return prepared;
  }
  const staging = resolve(output, '.native-staging-' + randomUUID());
  await mkdir(staging);
  try {
    for (const variant of metadata.variants) {
      const root = resolve(staging, variant.target);
      const files = [];
      for (const file of variant.files) {
        const path = resolve(root, file.path);
        await mkdir(dirname(path), {recursive:true});
        await copyFile(resolve(inputs.get(variant.target).root, file.path), path);
        const actual = await identify(path);
        if (actual.bytes !== file.bytes || actual.sha256 !== file.sha256) throw new Error('Native Runtime copy mismatch');
        files.push(file);
      }
      await writeFile(resolve(root, NATIVE_RUNTIME_FILE), text);
      files.push({path:NATIVE_RUNTIME_FILE, ...await identify(resolve(root, NATIVE_RUNTIME_FILE))});
      await writeFile(resolve(root, 'deployment.json'), JSON.stringify({format:'eagler-touhou-deployment/1',
        releaseManifest:'release-manifest.json', files}, null, 2) + '\n');
      await writeReleaseManifest(root, {profile:'native-runtime', sources:recipe.sources, parameters:parameters(variant)});
      await prepareNativeRuntime(root, {product:metadata.product, target:variant.target});
    }
    await stableInputs();
    await rename(staging, destination);
  } catch (error) {
    if (dirname(staging) !== output) throw new Error('Invalid native Runtime staging root', {cause:error});
    await rm(staging, {recursive:true, force:true});
    throw error;
  }
  return Promise.all(metadata.variants.map(variant => prepareNativeRuntime(resolve(destination, variant.target),
    {product:metadata.product, target:variant.target})));
}
