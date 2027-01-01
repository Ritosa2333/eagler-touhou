import { randomUUID } from "node:crypto";
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, resolve } from "node:path";
import {setTimeout as delay} from 'node:timers/promises';

export async function renameAtomic(source,target){
  for(let attempt=0;;attempt++){
    try{await rename(source,target);return;}
    catch(error){
      if(attempt>=5||!['EPERM','EBUSY'].includes(error.code))throw error;
      await delay(10*2**attempt);
    }
  }
}

// Keep the previous directory on the same volume until the whole candidate
// is visible. Each caller owns a unique staging path or a locked backup.
export async function publishDirectory(staging, target, { previous = `${staging}.previous`, label = "site" } = {}) {
  try {
    await renameAtomic(target, previous);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return renameAtomic(staging, target);
  }
  try {
    await renameAtomic(staging, target);
  } catch (error) {
    try {
      await renameAtomic(previous, target);
    } catch (restoreError) {
      throw new AggregateError([error, restoreError], `Previous ${label} retained at ${previous}`);
    }
    throw error;
  }
  await rm(previous, { recursive: true });
}

/** Replace one generated file without exposing a truncated intermediate file. */
export async function writeFileAtomic(path, data, options) {
  const directory = dirname(path);
  await mkdir(directory, { recursive: true });
  const temporary = resolve(directory, `.${basename(path)}.${process.pid}-${randomUUID()}.tmp`);
  try {
    const writeOptions = typeof options === "string"
      ? { encoding: options, flag: "wx" }
      : { ...options, flag: "wx" };
    await writeFile(temporary, data, writeOptions);
    await renameAtomic(temporary,path);
  } finally {
    await rm(temporary, { force: true });
  }
}
