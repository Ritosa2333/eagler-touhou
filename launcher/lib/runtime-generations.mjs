import { createHash, randomUUID } from "node:crypto";
import { copyFile, link, lstat, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { dirname, resolve, posix } from "node:path";
import { parse } from "acorn";
import {
  RUNTIME_GENERATION_FILE, RUNTIME_GENERATION_SCHEMA, RUNTIME_MANIFEST_FILE,
  RUNTIME_MANIFEST_SCHEMA, RUNTIME_PROTOCOL, RUNTIME_CACHE_MAX_PREVIOUS,
  canonicalRuntimePayload, isRuntimePath, isRuntimeRoot, runtimeGenerationBase,
  runtimeGenerationEntry, parseRuntimeGenerationPath, validateRuntimeGeneration,
  validateRuntimeManifest,
} from "./contracts/runtime-generations.mjs";
import { PRODUCT_GAMES } from "./contracts/product-catalog.mjs";
import { createFileIdentityReader } from "./file-identity.mjs";
import {renameAtomic} from './atomic-file.mjs';

const hash = bytes => createHash("sha256").update(bytes).digest("hex");
const json = value => `${JSON.stringify(value, null, 2)}\n`;
const fileIdentity = createFileIdentityReader();
const portableSources = new Set();
export const runtimeGenerationId = (entry, files) => hash(canonicalRuntimePayload(entry, files));

async function ordinaryFile(path) {
  const info = await lstat(path);
  if (!info.isFile()) throw new Error(`Runtime source must be an ordinary file: ${path}`);
  return readFile(path);
}

export function runtimeScriptReferences(source, {wasmBindings} = {}) {
  const references = [];
  const ast = parse(source, { ecmaVersion: "latest", sourceType: "module", allowHashBang: true });
  function visit(node) {
    if (!node || typeof node !== "object") return;
    if (wasmBindings && node.type === 'AssignmentExpression' && node.operator === '=' &&
        node.left.object?.name === 'Module' && node.right.object?.name === 'wasmExports') {
      const property = member => member.computed ? member.property.value : member.property.name;
      const name = property(node.right);
      if (typeof name === 'string' && property(node.left) === '_' + name) wasmBindings.add(name);
    }
    if (["ImportDeclaration", "ExportAllDeclaration", "ExportNamedDeclaration"].includes(node.type) && node.source) {
      references.push({specifier: node.source.value, kind: node.type, required: true});
    } else if (node.type === "ImportExpression" && node.source?.type === "Literal") {
      references.push({specifier: node.source.value, kind: node.type, required: true});
    } else if (node.type === "NewExpression" && node.callee?.type === "Identifier" &&
        ["URL", "Worker", "SharedWorker"].includes(node.callee.name) && node.arguments?.[0]?.type === "Literal") {
      references.push({specifier: node.arguments[0].value, kind: node.callee.name, required: node.callee.name !== "URL"});
    } else if (node.type === "CallExpression" && node.callee?.type === "Identifier" &&
        ["fetch", "importScripts"].includes(node.callee.name)) {
      for (const arg of node.arguments) if (arg.type === "Literal") {
        references.push({specifier: arg.value, kind: node.callee.name, required: node.callee.name === "importScripts"});
      }
    }
    for (const [key, child] of Object.entries(node)) {
      if (["start", "end", "loc"].includes(key)) continue;
      if (Array.isArray(child)) child.forEach(visit);
      else if (child && typeof child === "object") visit(child);
    }
  }
  visit(ast);
  return references;
}

/** Reject statically resolvable executable dependencies outside the frozen set.
 * Dynamic loaders still require browser conformance tests; this is not an
 * attempt to statically prove arbitrary JavaScript correct. */
export function assertPortableRuntimeSources(files) {
  // Only executable text and the set of available paths affect this check.
  // Cache successful checks, not ASTs or binary payloads, within this process.
  const identity = hash(JSON.stringify([...files].map(([name, bytes]) =>
    [name, /\.(?:[cm]?js|html)$/i.test(name) ? hash(bytes) : null]).sort(([a], [b]) => a.localeCompare(b))));
  if (portableSources.has(identity)) return;
  const names = new Set(files.keys());
  const base = new URL("https://runtime.invalid/frozen/");
  function reference(from, specifier, required = false) {
    if (typeof specifier !== "string" || (!required && !/\.(?:[cm]?js|wasm|bin|json)(?:[?#]|$)/i.test(specifier))) return;
    if (/^(?:data|blob):/i.test(specifier)) return;
    const url = new URL(specifier, new URL(from, base));
    if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname)) {
      throw new Error(`Runtime executable reference escapes its generation: ${from} -> ${specifier}`);
    }
    const path = decodeURIComponent(url.pathname.slice(base.pathname.length));
    if (!names.has(path)) throw new Error(`Runtime dependency is not declared: ${from} -> ${specifier}`);
  }
  function script(from, source) {
    for (const {specifier, required} of runtimeScriptReferences(source)) reference(from, specifier, required);
  }
  for (const [name, bytes] of files) {
    if (/\.[cm]?js$/i.test(name)) script(name, bytes.toString("utf8"));
    if (!/\.html$/i.test(name)) continue;
    const html = bytes.toString("utf8");
    if (/<base\b/i.test(html)) throw new Error(`Runtime HTML must not replace its generation base: ${name}`);
    for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
      const src = match[1].match(/\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i);
      if (src) reference(name, src[1] || src[2] || src[3], true);
      else if (!/\btype\s*=\s*["']?(?:application\/json|importmap)/i.test(match[1])) script(name, match[2]);
    }
  }
  if (portableSources.size >= 128) portableSources.delete(portableSources.values().next().value);
  portableSources.add(identity);
}

export async function verifyRuntimeGenerationDirectory(site, root, raw) {
  if (!isRuntimeRoot(root)) throw new Error("Invalid Runtime root");
  const generation = validateRuntimeGeneration(raw);
  if (runtimeGenerationId(generation.entry, generation.files) !== generation.generation) {
    throw new Error(`Runtime generation identity mismatch: ${root}`);
  }
  const directory = resolve(site, runtimeGenerationBase(root, generation.generation));
  const sources = new Map();
  for (const file of generation.files) {
    const path = resolve(directory, file.path);
    const bytes = /\.(?:[cm]?js|html)$/i.test(file.path) ? await ordinaryFile(path) : null;
    const actual = bytes ? {bytes: bytes.length, sha256: hash(bytes)} : await fileIdentity(path);
    if (actual.bytes !== file.bytes || actual.sha256 !== file.sha256) throw new Error(`Runtime generation file mismatch: ${root}${file.path}`);
    sources.set(file.path, bytes);
  }
  const sidecar = JSON.parse(await ordinaryFile(resolve(directory, RUNTIME_GENERATION_FILE)));
  if (sidecar.schema !== RUNTIME_GENERATION_SCHEMA || sidecar.protocol !== RUNTIME_PROTOCOL || sidecar.root !== root ||
      JSON.stringify(validateRuntimeGeneration(sidecar)) !== JSON.stringify(generation)) {
    throw new Error(`Runtime generation descriptor mismatch: ${root}`);
  }
  const expected = new Set([...sources.keys(), RUNTIME_GENERATION_FILE]);
  async function walk(path = "") {
    for (const item of await readdir(resolve(directory, path), { withFileTypes: true })) {
      const name = path + item.name;
      if (item.isDirectory()) await walk(name + "/");
      else if (!item.isFile() || !expected.delete(name)) throw new Error(`Unexpected Runtime generation file: ${name}`);
    }
  }
  await walk();
  if (expected.size) throw new Error(`Missing Runtime generation files: ${[...expected]}`);
  assertPortableRuntimeSources(sources);
  return generation;
}

/** Materialize final bytes once. A same-ID directory is verified, never overwritten. */
export async function writeRuntimeGeneration({ site, root, entry, source, names, expected, linkLooseFiles = false }) {
  if (!isRuntimeRoot(root) || !isRuntimePath(entry) || !Array.isArray(names)) throw new Error("Invalid Runtime generation input");
  const sources = new Map();
  let total = 0;
  for (const path of names) {
    if (!isRuntimePath(path) || sources.has(path) || path === RUNTIME_GENERATION_FILE) throw new Error(`Invalid Runtime input: ${path}`);
    const bytes = await ordinaryFile(resolve(source, path));
    total += bytes.length;
    if (total > 512 * 1024 * 1024) throw new Error("Runtime code set exceeds 512 MiB; game data must stay separate");
    if (expected && (expected[path]?.bytes !== bytes.length || expected[path]?.sha256 !== hash(bytes))) {
      throw new Error(`Runtime source changed after its manifest was written: ${path}`);
    }
    sources.set(path, bytes);
  }
  assertPortableRuntimeSources(sources);
  const files = [...sources].map(([path, bytes]) => ({ path, bytes: bytes.length, sha256: hash(bytes) }))
    .sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  const generation = { generation: runtimeGenerationId(entry, files), entry, files };
  const target = resolve(site, runtimeGenerationBase(root, generation.generation));
  let exists = false;
  try { await lstat(target); exists = true; }
  catch (error) { if (error.code !== "ENOENT") throw error; }
  if (exists) {
    await verifyRuntimeGenerationDirectory(site, root, generation);
    return generation;
  }
  const temporary = resolve(site, ".tmp", `runtime-${randomUUID()}`);
  await mkdir(temporary, { recursive: true });
  try {
    for (const [path, bytes] of sources) {
      await mkdir(dirname(resolve(temporary, path)), { recursive: true });
      if (linkLooseFiles) await link(resolve(source, path), resolve(temporary, path));
      else await writeFile(resolve(temporary, path), bytes, { flag: "wx" });
    }
    await writeFile(resolve(temporary, RUNTIME_GENERATION_FILE), json({
      schema: RUNTIME_GENERATION_SCHEMA, protocol: RUNTIME_PROTOCOL, root, ...generation,
    }));
    await mkdir(dirname(target), { recursive: true });
    await renameAtomic(temporary,target);
  } finally { await rm(temporary, { recursive: true, force: true }); }
  return generation;
}

export async function readRuntimeManifest(site, { optional = false } = {}) {
  try { return validateRuntimeManifest(JSON.parse(await readFile(resolve(site, RUNTIME_MANIFEST_FILE), "utf8"))); }
  catch (error) { if (optional && error.code === "ENOENT") return null; throw error; }
}

async function preserveGeneration(site, previousSite, root, generation) {
  try {
    await lstat(resolve(site, runtimeGenerationBase(root, generation.generation)));
    return await verifyRuntimeGenerationDirectory(site, root, generation);
  } catch (error) {if (error.code !== "ENOENT") throw error;}
  if (previousSite && resolve(previousSite) !== resolve(site)) {
    const source = resolve(previousSite, runtimeGenerationBase(root, generation.generation));
    await writeRuntimeGeneration({site, root, source, entry: generation.entry,
      names: generation.files.map(file => file.path), expected: Object.fromEntries(generation.files.map(file => [file.path, file]))});
  } else await verifyRuntimeGenerationDirectory(site, root, generation);
}

async function pruneGenerations(site, manifest, directory = "runtime/") {
  const keep = new Set(manifest.groups.flatMap(group => [group.current, ...group.previous]
    .map(generation => runtimeGenerationBase(group.root, generation.generation))));
  async function walk(prefix) {
    let entries;
    try {entries = await readdir(resolve(site, prefix), {withFileTypes: true});}
    catch (error) {if (error.code === "ENOENT") return; throw error;}
    for (const item of entries) {
      const path = prefix + item.name + "/";
      if (/^[a-f0-9]{64}$/.test(item.name) && isRuntimeRoot(prefix)) {
        if (!item.isDirectory()) throw new Error(`Runtime archive is not a directory: ${path}`);
        if (!keep.has(path)) await rm(resolve(site, path), {recursive: true});
      } else if (item.isDirectory()) await walk(path);
    }
  }
  await walk(directory);
}

export async function publishRuntimeManifest(site, inputs, { previousSite = site, verifyGenerations = true } = {}) {
  if (!verifyGenerations && resolve(previousSite) !== resolve(site)) throw new Error("Verified Runtime reuse requires the same preparation directory");
  const old = await readRuntimeManifest(previousSite, { optional: true });
  const groups = [];
  for (const { root, current, previous: suppliedPrevious = [] } of inputs) {
    if (verifyGenerations) await verifyRuntimeGenerationDirectory(site, root, current);
    const former = old?.groups.find(group => group.root === root);
    const seen = new Set([current.generation]);
    const previous = [];
    for (const candidate of [...suppliedPrevious, ...(former ? [former.current, ...former.previous] : [])]) {
      if (seen.has(candidate.generation)) continue;
      seen.add(candidate.generation);
      if (verifyGenerations) await preserveGeneration(site, previousSite, root, candidate);
      previous.push(candidate);
      if (previous.length === RUNTIME_CACHE_MAX_PREVIOUS) break;
    }
    groups.push({ root, current, previous });
  }
  const manifest = validateRuntimeManifest({ schema: RUNTIME_MANIFEST_SCHEMA, protocol: RUNTIME_PROTOCOL, groups });
  // Compatibility navigation only, never a second mutable JS/Wasm publication.
  for (const group of groups) {
    const target = resolve(site, group.root, group.current.entry);
    const relative = posix.relative(posix.dirname(group.current.entry), `${group.current.generation}/${group.current.entry}`);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, `<!doctype html><meta charset="utf-8"><title>Opening Runtime</title>\n<script>location.replace(${JSON.stringify(relative)} + location.search + location.hash);</script>\n`);
  }
  const temporary = resolve(site, ".tmp", `runtime-manifest-${randomUUID()}.json`);
  await mkdir(dirname(temporary), { recursive: true });
  await writeFile(temporary, json(manifest));
  // The stable pointer changes only after every referenced generation exists.
  await renameAtomic(temporary, resolve(site, RUNTIME_MANIFEST_FILE));
  await pruneGenerations(site, manifest);
  return manifest;
}

export async function freezeHostRuntimes(site, manifest, { previousSite = site, linkLooseFiles = false } = {}) {
  const { runtimeFileNames } = await import("./runtime-release.mjs");
  const groups = [];
  const entries = new Map();
  for (const [game, host] of Object.entries(manifest.games)) {
    for (const field of ["runtime", "multiplayerRuntime"]) {
      if (!host[field]) continue;
      const url = new URL(host[field], "https://runtime.invalid/");
      if (url.origin !== "https://runtime.invalid") throw new Error("Published Runtime must be same-origin");
      const path = url.pathname.slice(1);
      const existing = entries.get(path);
      if (existing) {
        url.pathname = existing;
        url.searchParams.delete("v");
        host[field] = url.pathname.slice(1) + url.search;
        continue;
      }
      const parsed = parseRuntimeGenerationPath(path);
      let root, current;
      if (parsed) {
        root = parsed.root;
        current = await verifyRuntimeGenerationDirectory(site, root,
          JSON.parse(await readFile(resolve(site, root, parsed.generation, RUNTIME_GENERATION_FILE), "utf8")));
      } else {
        root = path.slice(0, path.lastIndexOf("/") + 1);
        const source = resolve(site, root);
        const directory = PRODUCT_GAMES[game]?.runtimeFileLayout === "directory";
        const expected = directory ? JSON.parse(await readFile(resolve(source, "runtime-files.json"), "utf8")).files : null;
        const names = directory ? runtimeFileNames(game, expected, field === "multiplayerRuntime" ? "multiplayer" : "normal", {published: true}) : ["html", "js", "wasm"].map(extension => `${game}.${extension}`);
        current = await writeRuntimeGeneration({ site, root, source, entry: `${game}.html`, names, expected, linkLooseFiles });
        // These are exact build-owned loose files, not other generations or data.
        for (const name of names) await rm(resolve(source, name));
        if (directory) await rm(resolve(source, "runtime-files.json"));
      }
      url.pathname = "/" + runtimeGenerationEntry(root, current);
      entries.set(path, url.pathname);
      url.searchParams.delete("v");
      host[field] = url.pathname.slice(1) + url.search;
      groups.push({ root, current });
    }
  }
  manifest.shared.runtimeManifest = RUNTIME_MANIFEST_FILE;
  return publishRuntimeManifest(site, groups, { previousSite });
}

export async function verifyRuntimePublication(site, host, {verifyGenerations = true} = {}) {
  const manifest = await readRuntimeManifest(site);
  for (const group of manifest.groups) {
    for (const generation of [group.current, ...group.previous]) {
      if (runtimeGenerationId(generation.entry, generation.files) !== generation.generation) throw new Error(`Runtime generation identity mismatch: ${group.root}`);
      if (verifyGenerations) await verifyRuntimeGenerationDirectory(site, group.root, generation);
    }
  }
  if (host) {
    if (host.shared.runtimeManifest !== RUNTIME_MANIFEST_FILE) throw new Error("Site Manifest is missing its Runtime Manifest pointer");
    const actual = new Set();
    for (const entry of Object.values(host.games)) for (const field of ["runtime", "multiplayerRuntime"]) {
      if (entry[field]) actual.add(new URL(entry[field], "https://runtime.invalid/").pathname.slice(1));
    }
    const expected = manifest.groups.map(group => runtimeGenerationEntry(group.root, group.current));
    if (actual.size !== expected.length || expected.some(path => !actual.has(path))) throw new Error("Host / Runtime Manifest entries disagree");
  }
  return manifest;
}
