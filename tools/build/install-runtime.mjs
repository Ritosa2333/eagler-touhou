import {lstatSync, mkdirSync, mkdtempSync, renameSync, rmSync} from 'node:fs';
import {basename, dirname, resolve} from 'node:path';

const stat = path => lstatSync(path, {throwIfNoEntry: false});

// Prepare everything on the destination volumes before moving the first old path.
// A failed restore leaves its backup intact, including the path in the error.
export async function installRuntime(entries) {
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
    if (errors.length > 1) throw new AggregateError(errors, "Could not restore previous Runtime files");
    throw error;
  } finally {
    for (const entry of pending) {
      if (!entry.keep) rmSync(entry.work, {recursive: true, force: true, maxRetries: 3});
    }
  }
}
