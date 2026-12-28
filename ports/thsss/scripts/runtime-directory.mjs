// Shared by the thsss stager and its local development links.
import {createHash} from "node:crypto";
import {lstatSync, readFileSync, readdirSync, realpathSync} from "node:fs";
import {basename, dirname, isAbsolute, relative, resolve, sep} from "node:path";

export const cardName = "thsss-card.webp";
const runtimeFiles = ["THSSS.Browser.wasm", "shell.mjs", "thsss.html", "manifest.json", "directory-keyboard.mjs"];
const stat = path => lstatSync(path, {throwIfNoEntry: false});

function physical(path) {
  if (stat(path)) return realpathSync(path);
  if (dirname(path) === path) throw Error("Missing volume: " + path);
  return resolve(physical(dirname(path)), basename(path));
}

function contains(parent, child) {
  const name = relative(parent, child);
  return !isAbsolute(name) && name !== ".." && !name.startsWith(".." + sep);
}

export function runtimePaths() {
  const port = resolve(import.meta.dirname, "..");
  const publish = resolve(process.env.THSSS_PUBLISH_DIR || resolve(port, "THSSS.Browser/bin/Release/net10.0/browser-wasm/publish"));
  const output = resolve(process.env.EAGLER_RUNTIME_OUTPUT || resolve(port, "build-eagler"));
  const inputs = [publish, resolve(port, "THSSS.Browser/wwwroot"), resolve(port, "README")];
  if (stat(output)?.isSymbolicLink()) throw Error("Refusing to stage through a link: " + output);
  const destination = physical(output);
  for (const path of inputs) {
    const source = physical(path);
    if (contains(source, destination) || contains(destination, source)) {
      throw Error("Runtime output and input overlap: " + path);
    }
  }
  return {publish, output};
}

export function checkOutput(output) {
  if (!stat(output)) return;
  if (!stat(output).isDirectory()) throw Error("Unmanaged output: " + output);
  if (!readdirSync(output).length) return;
  // Only discard the files owned by a previous successful stage.
  const owned = new Set([...runtimeFiles, "runtime-files.json", "artwork", "assets"]);
  for (const name of readdirSync(output)) {
    const path = resolve(output, name);
    if (!owned.has(name) || stat(path).isSymbolicLink()) throw Error("Unmanaged file: " + path);
    if (name !== "artwork" && name !== "assets") continue;
    for (const item of readdirSync(path)) {
      const child = resolve(path, item);
      if (name === "artwork" ? item !== cardName || !stat(child).isFile()
        : !["thsss.dat", "BGM"].includes(item) || !stat(child).isSymbolicLink()) {
        throw Error("Unmanaged file: " + child);
      }
    }
  }
  verifyRuntime(output);
}

export function verifyRuntime(root) {
  const json = name => JSON.parse(readFileSync(resolve(root, name), "utf8"));
  const manifest = json("manifest.json");
  if (manifest.game !== "thsss" || manifest.entry !== "thsss.html" || manifest.protocol !== "eagler-touhou/1") {
    throw Error("Invalid thsss manifest in " + root);
  }
  const {schema, files} = json("runtime-files.json");
  if (schema !== "eagler-touhou/runtime-directory/1") throw Error("Invalid thsss inventory in " + root);
  for (const name of runtimeFiles) {
    const path = resolve(root, name);
    const bytes = readFileSync(path);
    if (!bytes.length || files[name]?.bytes !== bytes.length ||
        files[name].sha256 !== createHash("sha256").update(bytes).digest("hex")) {
      throw Error("Runtime file differs from inventory: " + path);
    }
  }
  const cover = resolve(root, "artwork", cardName);
  if (!stat(cover)?.isFile() || !stat(cover).size) throw Error("Missing staged cover: " + cover);
}
