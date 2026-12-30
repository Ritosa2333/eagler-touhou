#!/usr/bin/env node
// Connect the local development server to an already staged runtime.
import {installRuntime} from '../../../tools/build/install-runtime.mjs';
import {lstatSync, realpathSync, symlinkSync} from "node:fs";
import {dirname, resolve} from "node:path";
import {cardName, verifyRuntime} from "./runtime-directory.mjs";

const port = resolve(import.meta.dirname, "..");
const repo = resolve(port, "../..");
const output = resolve(port, "build-eagler");
const target = realpathSync(resolve(process.argv[2] || output));
verifyRuntime(target);
const cover = resolve(target, "artwork", cardName);
const pending = [];

function link(path, source, type) {
  for (let parent = dirname(path); parent !== repo && parent !== port; parent = dirname(parent)) {
    if (lstatSync(parent, {throwIfNoEntry: false})?.isSymbolicLink()) {
      throw Error("Refusing to write through a linked parent: " + parent);
    }
  }
  const current = lstatSync(path, {throwIfNoEntry: false});
  if (current && !current.isSymbolicLink()) {
    if (realpathSync(path) === source) return;
    throw Error("Move the existing file or directory before linking: " + path);
  }
  pending.push({path, prepare: next => symlinkSync(source, next, type)});
}

link(output, target, "junction");
link(resolve(port, "content/artwork", cardName), cover, "file");
link(resolve(repo, "games/host-artwork", cardName), cover, "file");
await installRuntime(pending);
console.log("Linked thsss runtime and covers from " + target);
