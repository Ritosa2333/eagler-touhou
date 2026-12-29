import {copyFile, mkdir, readFile, writeFile} from "node:fs/promises";
import {execFileSync} from "node:child_process";
import {dirname, resolve} from "node:path";
import {fileURLToPath} from "node:url";
import {publisherInputs, selfHostDocuments} from "../lib/help-sources.mjs";
import {SELF_HOST_BUNDLE_COPY_RULES} from "../lib/self-host-bundle.mjs";
import {FRONTEND_PACKAGE_FILES, REACT_FRONTEND_ARTIFACT} from "../lib/frontend-manifest.mjs";
import {assertReactFrontendSyntax} from "../lib/react-frontend-artifact.mjs";
import {WORKSPACE_REPOSITORIES} from "../lib/workspace-layout.mjs";

const project = fileURLToPath(new URL("..", import.meta.url));
if (process.argv.length !== 4) throw new Error("Usage: node scripts/package-frontend-publisher.mjs OUTPUT SOURCE_PROVENANCE");
const output = resolve(process.argv[2]);
const provenance = JSON.parse(await readFile(resolve(process.argv[3]), "utf8"));
const launcherSource = provenance.launcherSource;
if (provenance.schema !== "eagler-touhou/self-host-bundle-provenance/1" ||
    provenance.launcherRepository !== WORKSPACE_REPOSITORIES.launcher || launcherSource?.dirty !== false ||
    process.env.REVISION && launcherSource.revision !== process.env.REVISION) throw new Error("Publisher source does not match the pinned clean revision");
const modified = execFileSync("git", ["diff", "--name-only", "--relative", "HEAD", "--", ...publisherInputs], {cwd: resolve(project, ".."), encoding: "utf8"}).trim().split("\n").filter(Boolean);
if (modified.some(path => !path.startsWith("launcher/public/"))) throw new Error(`Build modified publisher inputs: ${modified.join(", ")}`);
await assertReactFrontendSyntax(REACT_FRONTEND_ARTIFACT);
await mkdir(dirname(output), {recursive: true});
await mkdir(output);
for (const name of ["launcher", "common", "tools"]) await mkdir(resolve(output, name));
const publicFiles = new Set(FRONTEND_PACKAGE_FILES);
let files = 0;
for (const rule of SELF_HOST_BUNDLE_COPY_RULES) {
  const manual = selfHostDocuments.some(doc => doc.source === rule.source && doc.target === rule.target);
  if ((rule.source.startsWith("../") && rule.target !== "config/workspace.json" && !manual) ||
      rule.target.startsWith("shared/") || publicFiles.has(rule.target) &&
      !/^assets\/(?:contracts|launcher)\//.test(rule.target)) continue;
  const target = resolve(output, "launcher", rule.target);
  await mkdir(dirname(target), {recursive: true});
  await copyFile(resolve(project, rule.source), target);
  files++;
}
await writeFile(resolve(output, "launcher/self-host-provenance.json"), JSON.stringify(provenance) + "\n");
console.log(JSON.stringify({files, revision: launcherSource.revision}));
