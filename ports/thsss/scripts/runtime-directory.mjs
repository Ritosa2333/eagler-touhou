// Shared by the thsss stager and its local development links.
import {createHash} from "node:crypto";
import {lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync} from "node:fs";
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

// Prepare everything on the destination volumes before moving the first old path.
// A failed restore leaves its backup intact, including the path in the error.
export async function install(entries) {
  const pending = [];
  try {
    for (const {path, prepare} of entries) {
      mkdirSync(dirname(path), {recursive: true});
      const work = mkdtempSync(resolve(dirname(path), "." + basename(path) + "-"));
      const entry = {path, work, old: stat(path), next: resolve(work, "next"), backup: resolve(work, "previous")};
      pending.push(entry);
      await prepare(entry.next);
    }
    for (const entry of pending) {
      const current = stat(entry.path);
      if (current?.ino !== entry.old?.ino || current?.mtimeMs !== entry.old?.mtimeMs) {
        throw Error("Destination changed while staging: " + entry.path);
      }
      if (current) renameSync(entry.path, entry.backup);
      renameSync(entry.next, entry.path);
      entry.installed = true;
    }
  } catch (error) {
    const errors = [error];
    for (const entry of pending.reverse()) {
      try {
        if (entry.installed) renameSync(entry.path, entry.next);
        if (stat(entry.backup)) renameSync(entry.backup, entry.path);
      } catch (restore) {
        entry.keep = true;
        errors.push(restore);
      }
    }
    if (errors.length > 1) throw new AggregateError(errors, "Could not restore previous thsss files");
    throw error;
  } finally {
    for (const entry of pending) {
      if (!entry.keep) rmSync(entry.work, {recursive: true, force: true, maxRetries: 3});
    }
  }
}
