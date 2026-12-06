import { existsSync, readdirSync, realpathSync, statSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { resolve, sep } from "node:path";
import { STATIC_FRONTEND_PACKAGE_FILES, STATIC_APP_SHELL_FILES, UI_REVIEW_DOCUMENT, hasUiReviewEntry, isOnDemandFrontendAsset, isHostSiteArtworkLink } from "./frontend-static-manifest.mjs";
import { REACT_APP_SHELL_META, normalizeReactMountPath, validateReactAppShellDeployment } from "./react-app-shell-deployment.mjs";
import {PRIVATE_FRONTEND_ASSETS} from "./private-frontend-assets.mjs";

/** Inherit only files outside the frontend overlay's write set. */
export function frontendReuseIdentities(release, artifacts, directories) {
  const changed = new Set([
    ...artifacts.flatMap(artifact => artifact.packageFiles),
    ...PRIVATE_FRONTEND_ASSETS.map(asset => asset.target),
    "site-manifest.json", "host-manifest.json", "runtime-manifest.json", "app-shell-sw.js",
    "deployment.json", "release-manifest.json", "checksums.txt",
  ]);
  const identities = new Map();
  for (const file of release.files) {
    if (changed.has(file.path) || file.path.startsWith("runtime/") && file.path.endsWith(".html")) continue;
    const identity = Object.freeze({bytes: file.bytes, sha256: file.sha256});
    for (const directory of directories) identities.set(resolve(directory, file.path), identity);
  }
  return identities;
}

export const REACT_ARTIFACT_METADATA_FILES = Object.freeze([".vite/manifest.json", ".vite/react-app-shell-graph.json"]);
export function portableReactValidationMetadata(metadata, sourceRoot) {
  const prefix=resolve(sourceRoot).replaceAll('\\','/')+'/';
  const portable=value=>typeof value==='string'&&value.replaceAll('\\','/').startsWith(prefix)
    ? value.replaceAll('\\','/').slice(prefix.length):value;
  const visit=value=>Array.isArray(value)?value.map(visit):value&&typeof value==='object'
    ? Object.fromEntries(Object.entries(value).map(([key,item])=>[portable(key),visit(item)])):portable(value);
  return visit(metadata);
}
// React Router marks CSS shared by static and dynamic imports with an empty
// fragment. SVG fragments select a view/state within the same asset. Preserve
// published URLs while checking graph ownership against the real file.
export function reactDocumentAssetUrl(url, tag) {
  if (tag !== 'link') return url;
  if (/\.svg#[A-Za-z_][A-Za-z0-9_:-]*$/.test(url)) return url.slice(0, url.indexOf('#'));
  return url.endsWith('.css#') ? url.slice(0, -1) : url;
}
const compatibilityEntries = STATIC_FRONTEND_PACKAGE_FILES.filter(path => path.startsWith("legacy/"));
const retiredEntryStyles = new Set(["lobby.css", "touch-guide.css"]);

// Compare against the selected browser build's catalog, not the publisher's
// source catalog. Frontend-only refreshes can reuse a different site's manifest.
export function assertReactFrontendGameCoverage(artifact, gameIds) {
  const builtIds = artifact.metadata.graph.gameIds;
  if (!Array.isArray(builtIds) || !builtIds.length || new Set(builtIds).size !== builtIds.length ||
      builtIds.some(id => typeof id !== "string" || !/^[a-z][a-z0-9-]*$/.test(id))) {
    throw new Error("React frontend artifact has no valid game catalog; rebuild with npm run build:ui-rewrite");
  }
  const built = new Set(builtIds);
  const missing = [...gameIds].filter(id => !built.has(id)).sort();
  if (missing.length) throw new Error(`React frontend catalog is missing Site Manifest games: ${missing.join(", ")}`);
}

// Match main's source/prebuilt boundary: a packaged operator distribution has
// no maintainer .mts sources, although it retains classic worker build inputs.
function hasTypeScriptSource(directory) {
  return existsSync(directory) && readdirSync(directory, {withFileTypes: true}).some(entry =>
    entry.isDirectory() ? hasTypeScriptSource(resolve(directory, entry.name)) : entry.isFile() && entry.name.endsWith(".mts"));
}

export function reactFrontendArtifactDirectory({project, environment = process.env}) {
  if (environment.EAGLER_REACT_BUILD_DIRECTORY) return resolve(project, environment.EAGLER_REACT_BUILD_DIRECTORY, "client");
  return hasTypeScriptSource(resolve(project, "src")) ? resolve(project, ".cache/build/ui-rewrite/client") : resolve(project);
}

function artifactPath(value) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_.\/-]+$/.test(value) || value.startsWith("/") || value.split("/").some(part => !part || part.startsWith("."))) {
    throw new Error(`Invalid React publication path: ${value}`);
  }
  return value;
}

function generatedPath(value) {
  const path = artifactPath(value);
  if (!path.startsWith("assets/") || /^assets\/(?:launcher|contracts)\//.test(path)) throw new Error(`Forbidden React generated file: ${path}`);
  return path;
}

function freeze(value) {
  if (value && typeof value === "object") {Object.values(value).forEach(freeze); Object.freeze(value);}
  return value;
}

// Match the existing build's HTML parser; comments and script text cannot
// masquerade as entrypoints or App Shell configuration.
function documentTags(html, parse) {
  const result = [];
  function visit(node) {
    if (["script", "link", "meta"].includes(node.tagName)) result.push({tag: node.tagName, attributes: Object.fromEntries(node.attrs.map(attr => [attr.name, attr.value]))});
    for (const child of node.childNodes ?? []) visit(child);
  }
  visit(parse(html));
  return result;
}

/** Consume a maintainer-built artifact without importing TypeScript, invoking
 * a compiler, or initializing main's legacy UI. Deployment inventories may
 * embed the same private build metadata instead of publishing .vite files.
 * publicationFiles is only for reading a previous, independently hash-verified
 * release during replacement. Its graph owns that release's document set;
 * selected/new artifacts always use the current canonical static inventory.
 * @param {{directory: string, metadata?: {manifest: Record<string, any>, graph: any} | null, expectedMountPath?: string, publicationFiles?: string[], verifyBrowserModules?: boolean}} options
 */
export async function readReactFrontendArtifact({directory, metadata = null, expectedMountPath = undefined, publicationFiles = undefined, verifyBrowserModules = true}) {
  // Operator entrypoints may inspect selection before npm ci. Keep parser
  // dependencies behind the actual prebuilt-artifact read, after setup.
  const [{parse}, {browserModuleClosure}] = await Promise.all([import("parse5"), import("./browser-module-graph.mjs")]);
  const root = resolve(directory);
  let realRoot;
  try {realRoot = realpathSync(root);} catch (error) {
    throw new Error(`React frontend artifact is missing at ${root}; run npm run build:ui-rewrite in the source checkout or supply a complete prebuilt distribution`, {cause: error});
  }
  const resolveFile = path => {
    const absolute = resolve(root, path), real = realpathSync(absolute);
    if (!real.startsWith(realRoot + sep)) throw new Error(`React publication file escapes artifact root: ${path}`);
    const info = statSync(real);
    if (!info.isFile() || !info.size) throw new Error(`React publication input is empty or not a file: ${path}`);
    return absolute;
  };
  let supplied;
  try {
    supplied = metadata ?? {
      manifest: JSON.parse(await readFile(resolveFile(REACT_ARTIFACT_METADATA_FILES[0]), "utf8")),
      graph: JSON.parse(await readFile(resolveFile(REACT_ARTIFACT_METADATA_FILES[1]), "utf8")),
    };
  } catch (error) {
    throw new Error(`React frontend artifact metadata is missing or invalid at ${root}; run npm run build:ui-rewrite or supply a complete prebuilt distribution`, {cause: error});
  }
  const {manifest, graph} = supplied;
  if (!manifest || typeof manifest !== "object" || Array.isArray(manifest) || !graph || graph.schema !== "eagler-touhou/react-app-shell-graph/1" || !Array.isArray(graph.shellFiles) || !Object.hasOwn(graph, "appShell")) throw new Error("Invalid React frontend artifact metadata");
  const publication = publicationFiles === undefined ? null : new Set(publicationFiles.map(artifactPath));
  if (publication && (!metadata || publication.size !== publicationFiles.length)) throw new Error("Invalid previous React publication inventory");
  if (publication) {
    if (new Set(graph.shellFiles).size !== graph.shellFiles.length) throw new Error("Duplicate previous React shell path");
    for (const path of graph.shellFiles) {
      artifactPath(path);
      const frontendPath = !path.includes('/') || /^(?:assets|vendor|uptime)\//.test(path)
        || /^content\/[A-Za-z0-9_-]+\.html$/.test(path) || /^docs\/(?:[A-Za-z0-9_-]+\/)+index\.html$/.test(path);
      if (!publication.has(path) || !frontendPath) throw new Error(`Previous React shell file is outside its frontend publication: ${path}`);
    }
    for (const path of ['index.html', 'en.html', 'lobby.html']) if (!graph.shellFiles.includes(path)) throw new Error(`Previous React shell is missing its entry: ${path}`);
  }
  const mountPath = normalizeReactMountPath(graph.mountPath);
  if (expectedMountPath !== undefined && normalizeReactMountPath(expectedMountPath) !== mountPath) throw new Error("React frontend artifact does not match the selected mount");
  const appShell = graph.appShell === null ? null : validateReactAppShellDeployment(graph.appShell);
  if (appShell && appShell.mountPath !== mountPath) throw new Error("React frontend App Shell does not match the artifact mount");
  const generated = new Set(), entrypoints = new Set();
  for (const entry of Object.values(manifest)) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) throw new Error("Invalid Vite browser manifest entry");
    generated.add(generatedPath(entry.file));
    if (entry.isEntry === true) {
      if (!/\.m?js$/.test(entry.file)) throw new Error("Vite browser entrypoint is not JavaScript");
      entrypoints.add(entry.file);
    }
    for (const key of ["imports", "dynamicImports", "css", "assets"]) {
      if (entry[key] !== undefined && (!Array.isArray(entry[key]) || entry[key].some(value => typeof value !== "string"))) throw new Error(`Invalid Vite manifest ${key}`);
    }
    for (const key of [...entry.imports ?? [], ...entry.dynamicImports ?? []]) if (!Object.hasOwn(manifest, key)) throw new Error(`Missing Vite module dependency: ${key}`);
    for (const path of [...entry.css ?? [], ...entry.assets ?? []]) generated.add(generatedPath(path));
  }
  if (!entrypoints.size) throw new Error("React artifact has no Vite browser entrypoints");
  // Earlier complete artifacts have two languages. Every declared Japanese
  // document receives the same graph and metadata validation as other entries.
  const previewFiles = hasUiReviewEntry(manifest) ? [UI_REVIEW_DOCUMENT.file] : [];
  const documents = publication ? graph.shellFiles.filter(path => path.endsWith('.html'))
    : ["index.html", "en.html", "lobby.html", "profile.html", ...graph.shellFiles.includes('ja.html') ? ['ja.html'] : [], ...previewFiles];
  const staticFiles = publication ?? new Set(STATIC_FRONTEND_PACKAGE_FILES);
  for (const path of documents) {
    const tags = documentTags(await readFile(resolveFile(path), "utf8"), parse);
    const declarations = tags.filter(node => node.tag === "meta" && node.attributes.name === REACT_APP_SHELL_META);
    // Earlier releases also own standalone help pages and authored fragments.
    // Only React entries carry this metadata or a Vite browser script.
    if (publication && !['index.html', 'en.html', 'lobby.html'].includes(path) && !declarations.length &&
        !tags.some(node => node.tag === 'script' && node.attributes.src?.includes('/assets/'))) continue;
    if (declarations.length !== (appShell ? 1 : 0)) throw new Error(`React App Shell metadata mismatch: ${path}`);
    if (appShell && JSON.stringify(validateReactAppShellDeployment(JSON.parse(declarations[0].attributes.content))) !== JSON.stringify(appShell)) throw new Error(`React App Shell metadata mismatch: ${path}`);
    let referencedEntry = false;
    for (const {tag, attributes} of tags) {
      const url = tag === "script" ? attributes.src : tag === "link" ? attributes.href : null;
      if (!url || !url.includes("/assets/")) continue;
      if (!url.startsWith(mountPath + "assets/")) throw new Error(`React document asset escapes its graph/mount: ${url}`);
      const relative = reactDocumentAssetUrl(url, tag).slice(mountPath.length);
      if (!publication && tag === 'link' && isHostSiteArtworkLink(attributes.rel, relative)) continue;
      if (/^assets\/manifest-[a-f0-9]+\.js$/.test(relative)) {generated.add(relative); entrypoints.add(relative);}
      if (!generated.has(relative) && !(tag === 'link' && staticFiles.has(relative))) throw new Error(`React document asset is absent from Vite graph: ${url}`);
      if (entrypoints.has(relative)) referencedEntry = true;
    }
    if (!referencedEntry) throw new Error(`React document has no browser entrypoint: ${path}`);
  }
  const shellFiles = publication ? [...graph.shellFiles].sort()
    : [...new Set([...STATIC_APP_SHELL_FILES.filter(path => !retiredEntryStyles.has(path)), ...previewFiles, ...[...generated].filter(path => !isOnDemandFrontendAsset(path))])].sort();
  if (graph.shellFiles.length !== shellFiles.length || [...graph.shellFiles].sort().some((path, index) => path !== shellFiles[index])) throw new Error("React App Shell graph differs from its canonical static/Vite publication ownership");
  if (publication) for (const path of generated) if (!publication.has(path) || (!isOnDemandFrontendAsset(path) && !shellFiles.includes(path))) throw new Error(`Previous Vite output is absent from its publication graph: ${path}`);
  // Vite owns dynamic-expression imports used by React Router; every concrete
  // emitted module import must still stay inside that declared output graph.
  const generatedModules = verifyBrowserModules
    ? await browserModuleClosure({root, entries: [...generated].filter(path => /\.m?js$/.test(path)), resolveFile, allowDynamicImports: true})
    : [...generated].filter(path => /\.m?js$/.test(path));
  if (generatedModules.some(path => !generated.has(path))) throw new Error("React browser module import is absent from the Vite publication graph");
  const compatibility = publication ? [] : verifyBrowserModules
    ? await browserModuleClosure({root, entries: compatibilityEntries, resolveFile})
    : graph.shellFiles.filter(path => /^legacy\/.*\.m?js$/.test(path));
  if (compatibility.some(path => !path.startsWith("legacy/"))) throw new Error("React compatibility module escapes its bounded legacy publication");
  const packageFiles = publication ? [...new Set([...shellFiles, ...[...generated].filter(isOnDemandFrontendAsset)])].sort()
    : [...new Set([...STATIC_FRONTEND_PACKAGE_FILES, ...previewFiles, ...generated, ...compatibility])].sort();
  for (const path of packageFiles) resolveFile(artifactPath(path));
  const browserModules = [...new Set([...generatedModules, ...compatibility])].sort();
  const owned = new Set(packageFiles);
  return Object.freeze({kind: "react", root, mountPath, appShell,
    metadata: freeze(structuredClone({manifest, graph})), artifactMetadataFiles: REACT_ARTIFACT_METADATA_FILES,
    packageFiles: Object.freeze(packageFiles), shellFiles: Object.freeze(shellFiles),
    browserEntrypoints: Object.freeze([...entrypoints, ...publication ? [] : compatibilityEntries].sort()), browserModules: Object.freeze(browserModules),
    resolveSource(path) {
      if (!owned.has(path)) throw new Error(`unknown React frontend package file: ${path}`);
      return resolveFile(path);
    },
  });
}

export async function assertReactFrontendSyntax(artifact, sharedFontMounts = []) {
  const {parse} = await import("acorn");
  // React's document is hydrated, so its inert entry belongs to emitted JSX,
  // not static index markup. Inspect syntax rather than executing UI code or
  // accepting a copied legacy app.js as proof of the selected implementation.
  const constants = new Set();
  let inertMigrationEntry = false;
  const constant = node => node?.type === "Literal" ? node.value
    : node?.type === "TemplateLiteral" && node.expressions.length === 0 ? node.quasis[0].value.cooked : undefined;
  const member = node => node?.type === "MemberExpression" && !node.computed && node.object?.type === "Identifier"
    ? `${node.object.name}.${node.property.name}` : null;
  function visit(node) {
    if (!node || typeof node !== "object") return;
    const value = constant(node);
    if (typeof value === "string") constants.add(value);
    if (node.type === "CallExpression" && constant(node.arguments[0]) === "a" && node.arguments[1]?.type === "ObjectExpression") {
      const properties = new Map(node.arguments[1].properties.filter(item => item.type === "Property" && !item.computed)
        .map(item => [item.key.name ?? constant(item.key), item.value]));
      const href = properties.get("href"), hidden = properties.get("hidden"), policy = properties.get("data-policy");
      if (constant(properties.get("id")) === "originMigrationOpen" && href?.type === "LogicalExpression" && href.operator === "??" &&
          constant(href.right) === "migrate.html" && member(href.left) && hidden?.type === "UnaryExpression" && hidden.operator === "!" &&
          member(hidden.argument) === member(href.left) && policy?.type === "ConditionalExpression" &&
          constant(policy.consequent) === "host-manifest-origin-migration-policy/1" && member(policy.test) &&
          policy.alternate?.type === "UnaryExpression" && policy.alternate.operator === "void") inertMigrationEntry = true;
    }
    for (const child of Object.values(node)) {
      if (Array.isArray(child)) child.forEach(visit);
      else if (child && typeof child === "object") visit(child);
    }
  }
  for (const path of artifact.browserModules.filter(path => !path.startsWith("legacy/"))) {
    visit(parse(await readFile(artifact.resolveSource(path), "utf8"), {ecmaVersion: "latest", sourceType: "module"}));
  }
  if (!inertMigrationEntry) throw new Error("React UI is missing its inert Site Manifest governed origin migration entry");
  for (const mount of sharedFontMounts) if (!constants.has(mount)) throw new Error(`host shared font target mismatch: ${mount}`);
}
