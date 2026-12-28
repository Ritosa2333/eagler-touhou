import { copyFile, mkdir, mkdtemp, readFile, writeFile, readdir, rm } from "node:fs/promises";
import { build } from "esbuild";
import { dirname, isAbsolute, resolve, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { buildAppShell } from "../../lib/app-shell-build.mjs";
import { readReactFrontendArtifact, reactFrontendArtifactDirectory } from "../../lib/react-frontend-artifact.mjs";
import { reactAppShellMatchesSite } from "../../lib/react-app-shell-deployment.mjs";
import { writeRuntimeGeneration, publishRuntimeManifest } from "../../lib/runtime-generations.mjs";
import { writeRuntimeFixture } from "./runtime-recovery-fixture.mjs";

const [directory, version = "a", mode] = process.argv.slice(2);
if (!directory || !/^[a-z0-9-]+$/.test(version) || (mode && mode !== "--runtime-only")) {
  throw new Error("usage: build-pwa-fixture.mjs OUTPUT [VERSION] [--runtime-only]");
}
const root = resolve(directory);
const project = fileURLToPath(new URL("../../", import.meta.url));
const target = process.env.EAGLER_PWA_TEST_TARGET || "main";
if (!["main", "react"].includes(target)) throw new Error("EAGLER_PWA_TEST_TARGET must be main or react");
const origin = process.env.EAGLER_PWA_TEST_ORIGIN;
const site = process.env.EAGLER_PWA_TEST_SITE_ROOT;
if (!origin || !site || !["127.0.0.1", "localhost", "[::1]"].includes(new URL(origin).hostname)) {
  throw new Error("PWA fixture requires its bound loopback origin and site root");
}
const subdirectory = relative(resolve(site), root).split(sep).join("/");
if (subdirectory === ".." || subdirectory.startsWith("../") || isAbsolute(subdirectory)) throw new Error("PWA fixture must remain inside its test site");
const mountPath = subdirectory ? `/${subdirectory}/` : "/";

// Reuse the selected root publication. A different basename needs its own Router
// build, including prerendered HTML, chunks and the matching worker scope.
async function stageFrontend() {
  if (version !== "a") return readReactFrontendArtifact({directory: root, expectedMountPath: mountPath});
  const compile = target === "react" || mountPath !== "/";
  await mkdir(resolve(project, ".cache"), {recursive: true});
  const work = compile ? await mkdtemp(resolve(project, ".cache/react-pwa-fixture-")) : null;
  try {
    if (work) {
      execFileSync(process.execPath, [resolve(project, "node_modules/@react-router/dev/bin.cjs"), "build"], {
        cwd: project, stdio: "inherit", env: {...process.env,
          EAGLER_REACT_MOUNT_PATH: mountPath,
          EAGLER_REACT_BUILD_DIRECTORY: work,
          EAGLER_REACT_APP_SHELL: "isolated",
          EAGLER_REACT_APP_SHELL_ORIGIN: origin},
      });
    }
    const client = work ? resolve(work, "client") : reactFrontendArtifactDirectory({project});
    const artifact = await readReactFrontendArtifact({directory: client, expectedMountPath: mountPath});
    // Copy the declared publication, including its favicon. Host-only icons
    // come from the synthetic fixture and are hashed separately by the builder.
    for (const path of [...artifact.packageFiles, ...artifact.artifactMetadataFiles]) {
      await mkdir(dirname(resolve(root, path)), {recursive: true});
      await copyFile(resolve(client, path), resolve(root, path));
    }
    return artifact;
  } finally { if (work) await rm(work, {recursive: true, force: true}); }
}

const groups = [];
for (const game of ["pwa-test", "pwa-unused"]) {
  const source = resolve(root, ".tmp", game);
  await rm(source, { recursive: true, force: true });
  await writeRuntimeFixture(source, version);
  const current = await writeRuntimeGeneration({ site: root, root: `runtime/${game}/`, source,
    entry: "runtime.html", names: await readdir(source) });
  groups.push({ root: `runtime/${game}/`, current });
  await rm(source, { recursive: true });
}
await publishRuntimeManifest(root, groups);

// A program-only rollout must not install a new shell. Firefox may check
// the worker on a frame navigation even when no Launcher page was reloaded.
if (mode !== "--runtime-only") {
  // Subsequent releases change only the test shell marker and program bytes.
  const artifact = await stageFrontend();
  if (!artifact.appShell || !reactAppShellMatchesSite(artifact.appShell, new URL(mountPath, origin))) {
    throw new Error(`App Shell deployment does not match ${origin}${mountPath}`);
  }
  const index = resolve(root, "index.html");
  await writeFile(index, (await readFile(index, "utf8")).replace(/(?:<meta name="pwa-fixture-shell" content="[a-z0-9-]+">)?<\/head>/,
    `<meta name="pwa-fixture-shell" content="${version}"></head>`));
  const selector = "fixture/launcher/runtime-launch.mjs";
  await build({
    entryPoints: [resolve(project, "src/launcher/runtime-launch.mts")], outfile: resolve(root, selector),
    bundle: true, platform: "browser", format: "esm", logLevel: "silent",
  });
  // Keep the test-only selector outside Vite's canonical publication graph.
  const result = await buildAppShell({
    quiet: true, globDirectory: root, swDest: resolve(root, "app-shell-sw.js"),
    shellFiles: artifact.shellFiles, additionalGlobPatterns: [selector],
  });
  if (result.warnings.length) throw new Error(result.warnings.join("\n"));
  if (result.manifestEntries.some(entry => !/^[a-f0-9]{64}$/.test(entry.revision || ""))) throw new Error("non-SHA-256 precache entry");
  console.log(JSON.stringify({ build: result.buildId, entries: result.count }));
}
