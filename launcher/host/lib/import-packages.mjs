import { lstat, mkdir, mkdtemp, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { publishDirectory, renameAtomic } from "../../lib/atomic-file.mjs";
import { acquireBuildLock } from "../../lib/build-lock.mjs";
import { run } from "./process.mjs";

async function directoryExists(path) {
  try {
    if (!(await lstat(path)).isDirectory()) throw new Error(`Expected an import directory: ${path}`);
    return true;
  } catch (error) {
    if (error.code === "ENOENT") return false;
    throw error;
  }
}

export async function publishImportPackages(projectRoot, layout) {
  const temporary = resolve(layout.dist, ".tmp");
  const previous = resolve(temporary, "import.previous");
  const current = layout.importPackages;
  await mkdir(resolve(layout.root, ".cache"), { recursive: true });
  const release = await acquireBuildLock(resolve(layout.root, ".cache", "import-packages.lock"));
  try {
    await mkdir(temporary, { recursive: true });
    if (await directoryExists(previous)) {
      // Interrupted before the new set became visible, or after it was installed.
      if (await directoryExists(current)) await rm(previous, { recursive: true });
      else await renameAtomic(previous, current);
    }
    const staging = await mkdtemp(resolve(temporary, "import.staging-"));
    try {
      for (const game of layout.packageGames) {
        const archive = resolve(staging, `${game}.zip`);
        await run(process.execPath, [resolve(projectRoot, "scripts/package-offline-game.mjs"), layout.site, game, archive], { cwd: projectRoot });
        await run(process.execPath, [resolve(projectRoot, "scripts/verify-offline-game-package.mjs"), archive, game], { cwd: projectRoot });
      }
      if (await directoryExists(current)) {
        await publishDirectory(staging, current, { previous, label: "import packages" });
      } else await renameAtomic(staging, current);
    } finally {
      await rm(staging, { recursive: true, force: true });
    }
  } finally {
    await release();
  }
}
