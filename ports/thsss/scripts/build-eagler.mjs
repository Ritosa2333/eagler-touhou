#!/usr/bin/env node
// Source identity for ports:check, and the Windows publish + stage entry.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const port = resolve(fileURLToPath(new URL("..", import.meta.url)));
const roots = ["THSSS.Browser", "THSSS.Platform", "THSSS.SlimDX", "patches", "tools", "vendor"];
const extras = ["package.json", "package-lock.json", "nuget.config", "global.json", ".config/dotnet-tools.json",
  "scripts/build-eagler.mjs", "scripts/runtime-directory.mjs", "../../tools/build/install-runtime.mjs",
  "README/thsss-card.webp", "../../common/browser/local-replay.mjs", "../../common/browser/ordinary-frame.mjs"];
const skipDir = new Set(["bin", "obj", "node_modules", "assets", "tests"]);
// The release already records the source revision in build-origin.json.
// The .NET assemblies and their debug metadata should vary with the port,
// independently of unrelated commits in the monorepo.
const publishFlags = ['-p:IncludeSourceRevisionInInformationalVersion=false', '-p:EnableSourceLink=false'];

function walk(directory, out) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (skipDir.has(entry.name)) continue;
      walk(resolve(directory, entry.name), out);
      continue;
    }
    if (entry.isFile()) out.push(resolve(directory, entry.name));
  }
}

function sourceFiles() {
  const paths = [];
  for (const root of roots) walk(resolve(port, root), paths);
  for (const file of extras) paths.push(resolve(port, file));
  return [...new Set(paths.map((path) => relative(port, path).split(sep).join("/")))].sort();
}

if (process.argv.includes("--print-inputs")) {
  const names = sourceFiles();
  const inputs = Object.fromEntries(names.map((name) => {
    const bytes = readFileSync(resolve(port, name));
    return [name, { bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") }];
  }));
  const output = `${JSON.stringify({
    schema: "eagler-touhou/runtime-inputs/1",
    directory: "thsss",
    translationUnits: names.filter((name) => name.endsWith(".cs")),
    inputs,
    compilerFlags: publishFlags,
  }, null, 2)}\n`;
  await new Promise((accept, reject) => process.stdout.write(output, (error) => error ? reject(error) : accept()));
  process.exit(0);
}

const {runtimePaths} = await import("./runtime-directory.mjs");
const {publish, output} = runtimePaths();
const installed = execFileSync('dotnet', ['--list-sdks'], {cwd: port, encoding: 'utf8'}).split(/\r?\n/)
  .map(line => /^10\.[\d.]+\s+\[(.+)\]$/.exec(line)).filter(Boolean).at(-1);
if (!installed) throw Error('thsss requires the .NET 10 SDK');
const packs = resolve(installed[1], '..', 'packs');
const host = process.platform === 'win32' ? 'win-x64' : 'linux-x64';
const packRoots = ['Sdk', 'Node', 'Cache', ...(host === 'win-x64' ? ['Python'] : [])]
  .map(kind => resolve(packs, `Microsoft.NET.Runtime.Emscripten.3.1.56.${kind}.${host}`));
const versions = existsSync(packRoots[0]) ? readdirSync(packRoots[0]).filter(version => /^\d+\.\d+\.\d+$/.test(version)
  && packRoots.every(root => existsSync(resolve(root, version, 'tools')))) : [];
const version = versions.sort((a, b) => a.localeCompare(b, 'en', {numeric: true})).at(-1);
if (!version) throw Error('Install the .NET 10 wasm-tools workload before building thsss');
const publishArgs = ['publish', 'THSSS.Browser/THSSS.Browser.csproj', '-c', 'Release',
  ...publishFlags, `-p:_EmscriptenPackVersion=${version}`];
if (process.env.EAGLER_THSSS_SKIP_ASSETS === '1') publishArgs.push('-p:StageGameAssets=false');
if (process.env.THSSS_PUBLISH_DIR) publishArgs.push('-o', publish);
console.log(`thsss | Emscripten workload ${version}`);
execFileSync("dotnet", publishArgs, {
  cwd: port,
  stdio: "inherit",
});
execFileSync(process.execPath, ['THSSS.Browser/stage-eagler-runtime.mjs'], {
  cwd: port, stdio: 'inherit',
  env: {...process.env, THSSS_PUBLISH_DIR: publish, EAGLER_RUNTIME_OUTPUT: output},
});
