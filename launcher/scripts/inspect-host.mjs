#!/usr/bin/env node
import { existsSync, readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const project = resolve(fileURLToPath(new URL("..", import.meta.url)));
const { inspectHostWorkspace } = await import("../lib/host-workspace.mjs");
const args = Object.fromEntries(process.argv.slice(2).map(value => {
  const split = value.indexOf("=");
  if (!value.startsWith("--") || split < 3) throw new Error(`invalid argument: ${value}`);
  return [value.slice(2, split), value.slice(split + 1)];
}));
const root = resolve(args.root || project);
const postBuild = args["post-build"] === "1" || args["post-build"] === "true";
const postImport = args["post-import"] === "1" || args["post-import"] === "true";
const colorEnabled = args.json !== "1" && args.json !== "true" &&
  process.env.NO_COLOR == null && process.env.TERM !== "dumb" &&
  (process.stdout.isTTY || (process.env.FORCE_COLOR != null && process.env.FORCE_COLOR !== "0"));
const deploymentDoc = existsSync(join(root, "SELF-HOSTING-REFERENCE.md"))
  ? "SELF-HOSTING-REFERENCE.md"
  : "../docs/dev/self-host/SELF-HOSTING-REFERENCE.md";

const ansi = Object.freeze({ green: "\x1b[32m", yellow: "\x1b[33m", red: "\x1b[31m", reset: "\x1b[0m" });
function color(text, name) {
  return colorEnabled ? `${ansi[name]}${text}${ansi.reset}` : text;
}
const good = text => color(text, "green");
const warn = text => color(text, "yellow");
const bad = text => color(text, "red");

function doctorValue(value) {
  if (["OK", "READY", "CACHED", "CONFIGURED"].includes(value)) return good(value);
  if (["MISSING", "INVALID", "UNSUPPORTED", "NOT INSTALLED", "FAILED"].includes(value)) return bad(value);
  if (["NOT CONFIGURED", "DOWNLOAD REQUIRED", "INSTALL REQUIRED", "READY WITH WARNINGS"].includes(value)) return warn(value);
  return value;
}

function printWarning(message) {
  console.log(warn(`WARNING: ${message}`));
  if (message.startsWith("WebSocket relay is not configured")) {
    console.log("  Action: Set netplay.relay in eagler-touhou.config.json to your wss:// relay URL, then rebuild.");
  } else if (message.startsWith("External import source is not configured")) {
    console.log("  Action: Set externalImportSource.url in eagler-touhou.config.json if you want the Launcher to offer an administrator-provided package download link.");
  } else {
    return;
  }
  console.log(`  Docs:   ${deploymentDoc}#输入与配置`);
}

function run(command, argv) {
  const result = spawnSync(command, argv, { encoding: "utf8", windowsHide: true });
  return {
    available: !result.error || result.error.code !== "ENOENT",
    ok: !result.error && result.status === 0,
    stdout: String(result.stdout || "").trim(),
    stderr: String(result.stderr || "").trim(),
  };
}

function inspectBuildEnvironment() {
  const nodeMajor = Number.parseInt(process.versions.node.split(".")[0], 10);
  const privatePython = process.platform === "win32"
    ? join(root, ".cache", "python", "Scripts", "python.exe")
    : join(root, ".cache", "python", "bin", "python");
  const configuredPython = args.python || "python";
  const privateProbe = existsSync(privatePython)
    ? run(privatePython, ["-c", "import sys; print('.'.join(map(str, sys.version_info[:3]))); raise SystemExit(0 if sys.version_info.major == 3 else 1)"])
    : null;
  const pythonCommand = privateProbe?.ok ? privatePython : configuredPython;
  const pythonProbe = privateProbe?.ok
    ? privateProbe
    : run(configuredPython, ["-c", "import sys; print('.'.join(map(str, sys.version_info[:3]))); raise SystemExit(0 if sys.version_info.major == 3 else 1)"]);
  const privateReady = existsSync(privatePython) && run(privatePython, ["-c", "import fontTools, soundfile, PIL"]).ok;

  let thtk;
  if (process.platform === "win32") {
    const toolRoot = join(root, ".cache", "tools", "thtk", "12", "extracted", "thtk-bin-12");
    thtk = existsSync(join(toolRoot, "thdat.exe")) && existsSync(join(toolRoot, "thmsg.exe"))
      ? "CACHED"
      : "DOWNLOAD REQUIRED";
  } else {
    const thdat = run("thdat", ["--help"]);
    const thmsg = run("thmsg", ["--help"]);
    thtk = thdat.available && thmsg.available ? "READY" : "NOT INSTALLED";
  }

  return Object.freeze({
    node: Object.freeze({
      status: Number.isInteger(nodeMajor) && nodeMajor >= 22 ? "OK" : "UNSUPPORTED",
      version: process.version,
    }),
    python: Object.freeze({
      status: pythonProbe.ok ? "OK" : (pythonProbe.available ? "UNSUPPORTED" : "MISSING"),
      version: pythonProbe.ok ? pythonProbe.stdout : "",
      command: pythonCommand,
    }),
    pythonPackages: privateReady ? "READY" : "INSTALL REQUIRED",
    thtk,
  });
}

const buildEnvironment = inspectBuildEnvironment();
function checkOutputs(layout) {
  const siteReady = directory => ["deployment.json", "release-manifest.json", "checksums.txt"]
    .every(file => existsSync(join(directory, file)));
  const site = siteReady(layout.site);
  if (!postImport) return { site, ready: site };
  const importSite = siteReady(layout.importSite);
  const archives = existsSync(layout.importPackages)
    ? readdirSync(layout.importPackages, { withFileTypes: true }).filter(file => /\.zip$/i.test(file.name)) : [];
  const expected = new Set(layout.packageGames.map(game => `${game}.zip`));
  const unexpectedPackages = archives.map(file => file.name).filter(name => !expected.has(name)).sort();
  const packages = Object.fromEntries(layout.packageGames.map(game => {
    const name = `${game}.zip`;
    return [game, archives.some(file => file.name === name && file.isFile()) && run(process.execPath, [
      join(project, "scripts/verify-offline-game-package.mjs"), join(layout.importPackages, name), game,
    ]).ok];
  }));
  return {
    site, importSite, packages, ...(unexpectedPackages.length ? { unexpectedPackages } : {}),
    ready: site && importSite && !unexpectedPackages.length && Object.values(packages).every(Boolean),
  };
}

try {
  const result = await inspectHostWorkspace(root, { music: args.music || "midi,ogg", games: args.games });
  const outputs = postBuild || postImport ? checkOutputs(result) : undefined;
  if (outputs && !outputs.ready) process.exitCode = 1;
  if (args.json === "1" || args.json === "true") {
    console.log(JSON.stringify({ ...result, buildEnvironment, outputs }));
  } else {
    const relayConfigured = !!result.hostConfig.netplay.relay;
    const externalConfigured = !!result.hostConfig.externalImportSource.url;
    console.log("Eagler Touhou Host Check\n");
    console.log("Build environment");
    console.log(`  ${"Node.js".padEnd(24)}${doctorValue(buildEnvironment.node.status)} ${buildEnvironment.node.version}`);
    console.log(`  ${"Python".padEnd(24)}${doctorValue(buildEnvironment.python.status)}${buildEnvironment.python.version ? ` ${buildEnvironment.python.version}` : ""}`);
    console.log(`  ${"Python packages".padEnd(24)}${doctorValue(buildEnvironment.pythonPackages)}`);
    console.log(`  ${"thtk 12".padEnd(24)}${doctorValue(buildEnvironment.thtk)}`);
    console.log("\nHost input");
    for (const game of Object.keys(result.games)) console.log(`  ${game.toUpperCase().padEnd(24)}${good("OK")}`);
    console.log(`  ${"Runtime Release".padEnd(24)}${good("OK")}`);
    console.log("\nNetplay");
    console.log(`  ${"WebSocket relay".padEnd(24)}${doctorValue(relayConfigured ? "CONFIGURED" : "NOT CONFIGURED")}`);
    console.log(`  ${"TURN relay".padEnd(24)}SERVER-MANAGED / NOT VERIFIED`);
    console.log("\nExternal content");
    console.log(`  ${"External import source".padEnd(24)}${doctorValue(externalConfigured ? "CONFIGURED" : "NOT CONFIGURED")}`);
    const generatedOutputReady = outputs?.ready ?? true;
    if (outputs) {
      console.log("\nGenerated output");
      console.log(`  ${"Static site".padEnd(24)}${doctorValue(outputs.site ? "READY" : "MISSING")}`);
      if (postImport) {
        console.log(`  ${"Import site".padEnd(24)}${doctorValue(outputs.importSite ? "READY" : "MISSING")}`);
        for (const [game, ready] of Object.entries(outputs.packages)) {
          const status = ready ? "READY" : existsSync(join(result.importPackages, `${game}.zip`)) ? "INVALID" : "MISSING";
          console.log(`  ${`${game.toUpperCase()} Import ZIP`.padEnd(24)}${doctorValue(status)}`);
        }
        for (const name of outputs.unexpectedPackages ?? []) console.log(bad(`  Unexpected Import ZIP: ${name}`));
      }
    }
    const buildBlocked = buildEnvironment.node.status !== "OK" || buildEnvironment.python.status !== "OK" ||
      buildEnvironment.thtk === "NOT INSTALLED" || !generatedOutputReady;
    const status = buildBlocked ? "FAILED" : result.warnings.length ? "READY WITH WARNINGS" : "READY";
    console.log(`\n${"Result".padEnd(26)}${doctorValue(status)}`);
    if (buildBlocked || result.warnings.length) console.log("");
    if (buildEnvironment.node.status !== "OK") {
      console.log(bad("ERROR: Node.js 22 or newer is required for self-hosting."));
    }
    if (buildEnvironment.python.status !== "OK") {
      console.log(bad("ERROR: Python 3 is required. Install Python and ensure it is available on PATH."));
    }
    if (buildEnvironment.thtk === "NOT INSTALLED") {
      console.log(bad("ERROR: thdat and thmsg from thtk 12 are required on PATH on this platform."));
    }
    if ((postBuild || postImport) && !generatedOutputReady) {
      console.log(bad("ERROR: One or more generated outputs are incomplete or missing."));
    }
    result.warnings.forEach((warning, index) => {
      if (index) console.log("");
      printWarning(warning);
    });
    if (!buildBlocked && (postBuild || postImport)) {
      const operation = postImport ? "Import" : "Build";
      const output = postImport ? result.importPackages : result.site;
      console.log("");
      console.log(result.warnings.length ? warn(`${operation} completed with warnings.`) : good(`${operation} ready.`));
      console.log(`Output: ${output}`);
    }
    if (buildBlocked) process.exitCode = 1;
  }
} catch (error) {
  if (args.json === "1" || args.json === "true") throw error;
  console.error("Eagler Touhou Host Check\n");
  console.error("Build environment");
  console.error(`  ${"Node.js".padEnd(22)}${buildEnvironment.node.status} ${buildEnvironment.node.version}`);
  console.error(`  ${"Python".padEnd(22)}${buildEnvironment.python.status}${buildEnvironment.python.version ? ` ${buildEnvironment.python.version}` : ""}`);
  console.error(`  ${"Python packages".padEnd(22)}${buildEnvironment.pythonPackages}`);
  console.error(`  ${"thtk 12".padEnd(22)}${buildEnvironment.thtk}\n`);
  console.error(`Result                  ${bad("FAILED")}`);
  console.error(bad(`ERROR: ${error.message || error}`));
  process.exitCode = 1;
}
