import {copyFile, mkdir, writeFile} from "node:fs/promises";
import {dirname, resolve} from "node:path";
import {fileURLToPath} from "node:url";
import {SELF_HOST_BUNDLE_COPY_RULES} from "../lib/self-host-bundle.mjs";
import {FRONTEND_PACKAGE_FILES, REACT_FRONTEND_ARTIFACT} from "../lib/frontend-manifest.mjs";
import {assertReactFrontendSyntax} from "../lib/react-frontend-artifact.mjs";
import {sourceIdentity} from "../lib/release-manifest.mjs";
import {WORKSPACE_REPOSITORIES} from "../lib/workspace-layout.mjs";

const project = fileURLToPath(new URL("..", import.meta.url));
if (process.argv.length !== 3) throw new Error("Usage: node scripts/package-frontend-publisher.mjs OUTPUT");
const output = resolve(process.argv[2]);
await assertReactFrontendSyntax(REACT_FRONTEND_ARTIFACT);
await mkdir(dirname(output), {recursive: true});
await mkdir(output);
for (const name of ["launcher", "common", "tools"]) await mkdir(resolve(output, name));
const publicFiles = new Set(FRONTEND_PACKAGE_FILES);
let files = 0;
for (const rule of SELF_HOST_BUNDLE_COPY_RULES) {
  // The sealed frontend artifact supplies UI bytes. Only the existing private
  // publisher module closure and its compiled contracts travel as build tools.
  if (rule.source.startsWith("../") || rule.target.startsWith("shared/") || publicFiles.has(rule.target) &&
      !/^assets\/(?:contracts|launcher)\//.test(rule.target)) continue;
  const target = resolve(output, "launcher", rule.target);
  await mkdir(dirname(target), {recursive: true});
  await copyFile(resolve(project, rule.source), target);
  files++;
}
const launcherSource = await sourceIdentity(project);
if (process.env.REVISION && (launcherSource.dirty || launcherSource.revision !== process.env.REVISION)) {
  throw new Error("Publisher source does not match the pinned clean revision");
}
await writeFile(resolve(output, "launcher/self-host-provenance.json"), JSON.stringify({
  schema: "eagler-touhou/self-host-bundle-provenance/1",
  launcherRepository: WORKSPACE_REPOSITORIES.launcher, launcherSource,
}) + "\n");
console.log(JSON.stringify({files, revision: launcherSource.revision}));
