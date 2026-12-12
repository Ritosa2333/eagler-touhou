import {LEGACY_HOST_MANIFEST_FILE, legacyHostManifestResponse} from '../compat/site-manifest.mjs';
import { createReadStream, existsSync, watch } from "node:fs";
import { createHash } from "node:crypto";
import { stat, readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { resolve, sep } from "node:path";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import { constants as zlibConstants, createBrotliCompress, createGzip } from "node:zlib";
import { createThcrapHttpHandler } from "../server/thcrap-service.mjs";
import { ThcrapRuntimeCompiler } from "../server/thcrap-compiler.mjs";
import { ThtkRunner } from "../server/thtk-runner.mjs";
import {
  staticContentCacheControl,
  staticContentCompressible,
  staticContentType,
} from "../server/static-content-policy.mjs";
import { buildAppShell } from "../lib/app-shell-build.mjs";
import { APP_SHELL_RETIREMENT_WORKER } from "../lib/app-shell-retirement.mjs";
import { createDevelopmentSiteManifest } from "../lib/development-site-manifest.mjs";
import { PRODUCT_GAMES } from "../lib/contracts/product-catalog.mjs";
import { developmentResourceRoutes } from "../lib/development-resource-routes.mjs";
import { DEVELOPMENT_CONTENT } from "../lib/development-content.mjs";
import { PRODUCT_CONTENT } from "../lib/content-definition.mjs";
import { languagePackPreparation } from "../lib/language-pack-preparation.mjs";
import { REACT_FRONTEND_ARTIFACT, FRONTEND_PACKAGE_FILES, hostArtworkFiles, resolveFrontendPackageSource } from "../lib/frontend-manifest.mjs";
import { SITE_MANIFEST_FILE, validateSiteManifest } from "../lib/contracts/site-manifest.mjs";
import { RELEASE_CATALOG_FILE, RELEASE_CATALOG_SCHEMA } from "../lib/contracts/release-catalog.mjs";
import { isMappedBrowserPublicationPath, resolveBrowserPublicationSource } from "../lib/client-services-build.mjs";
import { privateFrontendAssetSource } from "../lib/private-frontend-assets.mjs";
import {
  APP_SHELL_OUTPUT_FILE,
  APP_SHELL_RUNTIME_GLOBS,
  isRepositoryAppShellInput,
} from "../lib/app-shell-policy.mjs";
import { assertSafeDevelopmentServerScope } from "../lib/development-server-scope.mjs";
import { workspaceRoot } from "../lib/workspace-layout.mjs";
import { resolveRuntimeGenerationWorkerSource } from "../lib/contracts-build.mjs";

const configuredHost = process.env.EAGLER_TOUHOU_HOST;
const host = configuredHost || "127.0.0.1";
const port = Number.parseInt(process.argv[2] || process.env.EAGLER_TOUHOU_PORT || "8130", 10);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("端口号无效");
const origin = `http://${host.includes(":") ? `[${host}]` : host}:${port}`;
const listenHosts = !configuredHost || host === "localhost" ? ["127.0.0.1", "::1"] : [host];
const project = resolve(fileURLToPath(new URL("..", import.meta.url)));
const sourceWorkspace = workspaceRoot();
const root = resolve(process.argv[3] || sourceWorkspace);
assertSafeDevelopmentServerScope({ host, project, root });
const sourceDevelopmentServer = root === sourceWorkspace;
const servedApp = sourceDevelopmentServer ? project : root;
// This development server has always served the root mount. Nested React
// artifacts belong to a matching mounted Host/static server, never this root.
if (REACT_FRONTEND_ARTIFACT.mountPath !== "/") {
  throw new Error("The development server requires a root-mounted React artifact; rebuild with EAGLER_REACT_MOUNT_PATH=/");
}
if (!sourceDevelopmentServer) {
  throw new Error("Explicit directory serving for React must use the verified packaged static server, not the source development server");
}
if (REACT_FRONTEND_ARTIFACT.appShell && REACT_FRONTEND_ARTIFACT.appShell.origin !== 'same-origin' &&
    REACT_FRONTEND_ARTIFACT.appShell.origin !== origin) {
  throw new Error("React App Shell origin does not match this development server");
}
const appShellEnabled = REACT_FRONTEND_ARTIFACT.appShell !== null;

const defaultArtworkDirectory = sourceDevelopmentServer ? resolve(workspaceRoot(), "games", "host-artwork") : null;
const configuredArtworkDirectory = process.env.EAGLER_TOUHOU_ARTWORK_DIR
  ? resolve(process.env.EAGLER_TOUHOU_ARTWORK_DIR)
  : defaultArtworkDirectory && existsSync(defaultArtworkDirectory) ? defaultArtworkDirectory : null;
if (process.env.EAGLER_TOUHOU_ARTWORK_DIR && !existsSync(configuredArtworkDirectory)) {
  throw new Error(`EAGLER_TOUHOU_ARTWORK_DIR does not exist: ${configuredArtworkDirectory}`);
}
const configuredNetplayRelay = process.env.EAGLER_TOUHOU_NETPLAY_RELAY?.trim() || undefined;
// Library cards include registered import-only and opt-in products even when
// their Runtime is absent from this development assembly.
const hostArtwork = new Set(hostArtworkFiles(Object.keys(PRODUCT_GAMES)));
const selectedDevelopmentGames = process.env.EAGLER_DEVELOPMENT_GAMES?.split(",").map(value => value.trim()).filter(Boolean);
// Optional operator-owned local manifest lets UI previews reuse packaged
// Runtimes without requiring every source repository to have build outputs.
const localManifest = process.env.EAGLER_DEVELOPMENT_SITE_MANIFEST
  ? validateSiteManifest(JSON.parse(await readFile(resolve(process.env.EAGLER_DEVELOPMENT_SITE_MANIFEST), 'utf8')))
  : null;
if (localManifest && configuredNetplayRelay) localManifest.shared.netplayRelay = configuredNetplayRelay;
let developmentResources = null;
const developmentManifest = sourceDevelopmentServer ? localManifest ?? await createDevelopmentSiteManifest({
    netplayRelay: configuredNetplayRelay,
    games: selectedDevelopmentGames,
    publishManifest: manifest => {
      developmentResources = developmentResourceRoutes(manifest, {sourceRoot:project});
      return developmentResources.manifest;
    },
  }) : null;
const developmentMetadata = sourceDevelopmentServer ? new Map([
  [SITE_MANIFEST_FILE, `${JSON.stringify(developmentManifest, null, 2)}\n`],
  [RELEASE_CATALOG_FILE, `${JSON.stringify({ schema: RELEASE_CATALOG_SCHEMA, games: {} }, null, 2)}\n`],
]) : null;
if (developmentMetadata) developmentMetadata.set(LEGACY_HOST_MANIFEST_FILE,
  JSON.stringify(legacyHostManifestResponse(JSON.parse(developmentMetadata.get(SITE_MANIFEST_FILE)))) + '\n');

// Development builds can replace DATA while the server is running. Refresh
// identities on metadata requests so a new file is never advertised with the
// size and digest captured when this process started.
let metadataRefresh = null;
async function refreshDevelopmentMetadata() {
  if (!developmentMetadata || localManifest) return;
  metadataRefresh ??= createDevelopmentSiteManifest({
    netplayRelay: configuredNetplayRelay,
    games: selectedDevelopmentGames,
    publishManifest: manifest => {
      developmentResources = developmentResourceRoutes(manifest, {sourceRoot:project});
      return developmentResources.manifest;
    },
  }).then(manifest => {
    developmentMetadata.set(SITE_MANIFEST_FILE, `${JSON.stringify(manifest, null, 2)}\n`);
    developmentMetadata.set(LEGACY_HOST_MANIFEST_FILE, JSON.stringify(legacyHostManifestResponse(manifest)) + '\n');
  }).finally(() => {metadataRefresh = null;});
  await metadataRefresh;
}

const localAppShellOptions = {
  quiet: true,
  globDirectory: servedApp,
  additionalGlobPatterns: APP_SHELL_RUNTIME_GLOBS,
  deferredPathPrefixes: ["runtime/"],
  ...(appShellEnabled ? {workerContractSource: await readFile(await resolveRuntimeGenerationWorkerSource({project}), "utf8")} : {}),
};
const isRuntimeAppShellPath = value => /^runtime\/(?:.*\.(?:html|js|wasm))$/i.test(
  String(value || "").replaceAll("\\", "/")
);
const initialAppShell = appShellEnabled ? await buildAppShell(localAppShellOptions) : null;
let lastAppShellBuildId = initialAppShell?.buildId ?? createHash("sha256").update(APP_SHELL_RETIREMENT_WORKER).digest("hex");
let appShellWorker = initialAppShell?.worker ?? APP_SHELL_RETIREMENT_WORKER;
let appShellRebuildTimer = null;
let appShellBuildRunning = false;
let appShellBuildQueued = false;
async function rebuildAppShell() {
  if (!appShellEnabled) return;
  if (appShellBuildRunning) {
    appShellBuildQueued = true;
    return;
  }
  appShellBuildRunning = true;
  try {
    do {
      appShellBuildQueued = false;
      const result = await buildAppShell(localAppShellOptions);
      if (result.buildId !== lastAppShellBuildId) {
        lastAppShellBuildId = result.buildId;
        appShellWorker = result.worker;
        console.log(`App Shell updated: ${result.buildId}`);
      }
    } while (appShellBuildQueued);
  } catch (error) {
    console.warn(`App Shell rebuild failed: ${error instanceof Error ? error.message : String(error)}`);
  } finally {
    appShellBuildRunning = false;
  }
}
const appShellWatcher = appShellEnabled ? watch(REACT_FRONTEND_ARTIFACT.root, { recursive: true }, (_event, filename) => {
  if (!filename) return;
  const watchedPath = String(filename).replaceAll("\\", "/");
  const publicLogicalPath = watchedPath.startsWith("public/") ? watchedPath.slice("public/".length) : null;
  if (!isRepositoryAppShellInput(watchedPath) &&
      !(publicLogicalPath && isRepositoryAppShellInput(publicLogicalPath)) &&
      !isRuntimeAppShellPath(watchedPath)) return;
  if (appShellRebuildTimer) clearTimeout(appShellRebuildTimer);
  appShellRebuildTimer = setTimeout(() => void rebuildAppShell(), 500);
}) : null;
appShellWatcher?.unref();

function configuredPaths(value, fallbacks) {
  if (value) return value.split(";").map(path => resolve(path.trim())).filter(Boolean);
  return fallbacks.map(path => resolve(path)).filter(path => existsSync(path));
}

function createRuntimeCompiler() {
  const bundledThtk = resolve(root, "dependencies", "thtk-bin-12", "thtk-bin-12");
  const thdat = resolve(process.env.EAGLER_THTK_THDAT || resolve(bundledThtk, "thdat.exe"));
  const thmsg = resolve(process.env.EAGLER_THTK_THMSG || resolve(bundledThtk, "thmsg.exe"));
  const compilerGames = Object.keys(PRODUCT_CONTENT)
    .filter(game => languagePackPreparation(game)?.kind === "thcrap-runtime-compiler");
  const archives = Object.fromEntries(compilerGames.map(game => {
    const preparation = languagePackPreparation(game);
    const fallback = (preparation.developmentFiles || []).map(name => resolve(root, "games", game, name));
    return [game, configuredPaths(process.env[preparation.developmentEnv], fallback)];
  }));
  if (!existsSync(thdat) || !existsSync(thmsg) || Object.values(archives).some(paths => !paths.length)) return null;
  return new ThcrapRuntimeCompiler({ runner: new ThtkRunner({ thdat, thmsg }), archives });
}

const thcrapEnabled = process.env.EAGLER_ENABLE_THCRAP === "1";
const runtimeCompiler = thcrapEnabled ? createRuntimeCompiler() : null;
const handleThcrap = thcrapEnabled ? createThcrapHttpHandler({
  repository: process.env.EAGLER_THCRAP_REPOSITORY,
  cacheRoot: process.env.EAGLER_THCRAP_CACHE,
  maxAgeMs: Number.parseInt(process.env.EAGLER_THCRAP_MAX_AGE_MS || "900000", 10),
  ...(runtimeCompiler ? { packProcessor: (resources,context) => runtimeCompiler.processPack(resources,context) } : {})
}) : async () => false;

function etag(info) {
  return `\"${createHash("sha1").update(`${info.size}:${info.mtimeMs}`).digest("base64url")}\"`;
}

async function handleRequest(request, response) {
  try {
    const url = new URL(request.url || "/", origin);
    if (await handleThcrap(request, response, url)) return;
    let pathname = decodeURIComponent(url.pathname);
    if (pathname === "/eagler-touhou" || pathname === "/eagler-touhou/") {
      response.writeHead(302, { Location: "/", "Cache-Control": "no-store" });
      response.end();
      return;
    }
    const legacyRetirementWorker = pathname === "/eagler-touhou/app-shell-sw.js";
    if (legacyRetirementWorker) {
      pathname = "/legacy-mount-retirement-sw.js";
    } else if (pathname.startsWith("/eagler-touhou/")) {
      pathname = pathname.slice("/eagler-touhou".length);
    }
    if (developmentMetadata && pathname.startsWith("/")) {
      const name = pathname.slice(1);
      if (name === SITE_MANIFEST_FILE || name === LEGACY_HOST_MANIFEST_FILE) await refreshDevelopmentMetadata();
      const body = developmentMetadata.get(name);
      if (body != null) {
        response.writeHead(200, {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store",
          "Content-Length": Buffer.byteLength(body),
        });
        if (request.method === "HEAD") response.end();
        else response.end(body);
        return;
      }
    }
    const appShellUrl = `/${APP_SHELL_OUTPUT_FILE}`;
    if (pathname === appShellUrl) {
      if (!appShellWorker) throw new Error("App Shell is not enabled for this frontend artifact");
      const tag = `\"${lastAppShellBuildId}\"`;
      const headers = {
        "Content-Type": "text/javascript; charset=utf-8",
        "Cache-Control": "no-cache",
        ETag: tag,
        "Content-Length": appShellWorker.length,
      };
      if (request.headers["if-none-match"] === tag) {
        response.writeHead(304, headers);
        response.end();
        return;
      }
      response.writeHead(200, headers);
      if (request.method === "HEAD") response.end();
      else response.end(appShellWorker);
      return;
    }
    const artworkPrefix = "/assets/";
    const artworkName = pathname.startsWith(artworkPrefix) ? pathname.slice(artworkPrefix.length) : "";
    const externalArtwork = configuredArtworkDirectory && hostArtwork.has(artworkName)
      ? resolve(configuredArtworkDirectory, artworkName)
      : null;
    let file;
    const publicPath = pathname.replace(/^\//, "");
    let frontendPath = publicPath || "index.html";
    const directoryDocument = publicPath.replace(/\/?$/, '/') + 'index.html';
    if (!FRONTEND_PACKAGE_FILES.includes(frontendPath) && FRONTEND_PACKAGE_FILES.includes(directoryDocument)) {
      if (!pathname.endsWith('/')) {
        response.writeHead(308, {Location: `${url.pathname}/${url.search}`, 'Cache-Control': 'no-store'});
        response.end(); return;
      }
      frontendPath = directoryDocument;
    }
    const possibleLegacyPath = frontendPath.startsWith("public/") ? frontendPath.slice("public/".length) : frontendPath;
    if (!FRONTEND_PACKAGE_FILES.includes(frontendPath) &&
        (possibleLegacyPath === "app.js" || possibleLegacyPath.startsWith("assets/launcher/") ||
         isMappedBrowserPublicationPath(possibleLegacyPath))) {
      throw new Error("Legacy frontend URL is not part of the selected React artifact");
    }

    const privateFrontendAsset = sourceDevelopmentServer ? privateFrontendAssetSource(frontendPath) : null;
    if (developmentResources?.files.has(pathname)) {
      file = developmentResources.files.get(pathname);
    } else if (sourceDevelopmentServer && FRONTEND_PACKAGE_FILES.includes(frontendPath)) {
      file = resolveFrontendPackageSource(frontendPath);
    } else if (privateFrontendAsset && existsSync(privateFrontendAsset)) {
      file = privateFrontendAsset;
    } else if (externalArtwork && existsSync(externalArtwork)) {
      file = externalArtwork;
    } else {
      const appCandidate = resolve(servedApp, `.${pathname}`);
      const workspaceCandidate = resolve(root, `.${pathname}`);
      if (appCandidate !== servedApp && !appCandidate.startsWith(servedApp + sep)) throw new Error("path outside application root");
      if (workspaceCandidate !== root && !workspaceCandidate.startsWith(root + sep)) throw new Error("path outside workspace");
      file = existsSync(appCandidate) ? appCandidate : workspaceCandidate;
    }
    let info = await stat(file);
    if (info.isDirectory() && !url.pathname.endsWith("/")) {
      response.writeHead(308, { Location: `${url.pathname}/${url.search}`, "Cache-Control": "no-store" });
      response.end();
      return;
    }
    if (info.isDirectory()) { file = resolve(file, "index.html"); info = await stat(file); }
    if (!info.isFile()) throw new Error("not a file");
    const tag = etag(info);
    // This server is the local development server. Runtime JS/WASM/data may be
    // rebuilt in place while their query string is still unchanged. Marking
    // those URLs immutable can mix a freshly revalidated JS glue file with a
    // year-cached WASM/data file, which breaks Emscripten's EM_ASM table ABI.
    // Content-addressed language ZIPs are safe to keep immutable; everything
    // else must revalidate its ETag on each navigation/fetch.
    const cacheControl = legacyRetirementWorker ? "no-store" : staticContentCacheControl(file);
    const contentType = staticContentType(file);
    const commonHeaders = {
      "Content-Type": contentType,
      "Cache-Control": cacheControl,
      ETag: tag,
      "Last-Modified": info.mtime.toUTCString(),
      Vary: "Accept-Encoding",
      // App Shell enables COEP on the launcher document. Embedded Runtime HTML
      // and its same-origin subresources must advertise CORP the same way the
      // immutable Runtime worker does, or iframe navigation is blocked.
      "Cross-Origin-Resource-Policy": "same-origin",
    };
    // Dedicated/module workers also need COEP when their owner is isolated.
    if (contentType.startsWith("text/html") || contentType.includes("javascript")) {
      commonHeaders["Cross-Origin-Embedder-Policy"] = "require-corp";
      commonHeaders["Cross-Origin-Opener-Policy"] = "same-origin";
    }
    if (legacyRetirementWorker) commonHeaders["Service-Worker-Allowed"] = "/eagler-touhou/";
    if (request.headers["if-none-match"] === tag) {
      response.writeHead(304, commonHeaders); response.end(); return;
    }

    const accepted = request.headers["accept-encoding"] || "";
    const shouldCompress = staticContentCompressible(file, info.size);
    const encoding = shouldCompress && /\bbr\b/.test(accepted) ? "br"
      : shouldCompress && /\bgzip\b/.test(accepted) ? "gzip" : "";
    const headers = { ...commonHeaders };
    if (encoding) headers["Content-Encoding"] = encoding;
    else headers["Content-Length"] = info.size;
    response.writeHead(200, headers);
    if (request.method === "HEAD") { response.end(); return; }

    const source = createReadStream(file);
    if (encoding === "br") {
      await pipeline(source, createBrotliCompress({ params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 5 } }), response);
    } else if (encoding === "gzip") {
      await pipeline(source, createGzip({ level: 6 }), response);
    } else {
      await pipeline(source, response);
    }
  } catch (error) {
    console.warn(`404 ${request.url}: ${error instanceof Error ? error.message : String(error)}`);
    if (!response.headersSent) response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    if (!response.writableEnded) response.end("Not found");
  }
}

let listening = 0;
for (const address of listenHosts) {
  createServer(handleRequest).listen(port, address, () => {
    if (++listening !== listenHosts.length) return;
    console.log(`eagler-touhou: ${listenHosts.length === 2 ? `http://localhost:${port}` : origin}/`);
    console.log(`host artwork: ${configuredArtworkDirectory || "not configured"}`);
    console.log(`thcrap: ${thcrapEnabled ? (runtimeCompiler ? "enabled" : "enabled without runtime compiler") : "disabled"}`);
  });
}
