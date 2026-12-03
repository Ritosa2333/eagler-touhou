import {mkdir, readFile, writeFile, unlink, rmdir, stat, open} from "node:fs/promises";
import {readFileSync, unlinkSync, rmdirSync} from "node:fs";
import {freemem, totalmem} from "node:os";
import {dirname, resolve} from "node:path";
import {fileURLToPath} from "node:url";
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
function alive(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (error) { return error.code === "EPERM"; }
}
export async function waitForCaptureMemorySlot() {
  // A small Windows Server cannot export two complete bullet traces at once.
  // Serialize capture processes; this changes scheduling, never simulation ticks.
  if (process.platform !== "win32" || totalmem() > 12 * 1024 ** 3) return;
  const slot = resolve(process.env.TH19_PARITY_MEMORY_SLOT || resolve(dirname(fileURLToPath(import.meta.url)), ".capture-memory-slot"));
  const owner = resolve(slot, "owner.json");
  const priority = `${slot}.priority.json`;
  if (process.env.TH19_PARITY_CAPTURE_PRIORITY === "1") {
    let prior;
    try { prior = JSON.parse(await readFile(priority, "utf8")); }
    catch (error) { if (error.code !== "ENOENT") throw error; }
    if (prior && alive(prior.pid) && prior.pid !== process.pid)
      throw Error(`A priority capture is already queued: ${prior.pid}`);
    await writeFile(priority, JSON.stringify({pid:process.pid, startedAt:new Date().toISOString()}));
    process.once("exit", () => {
      try { if (JSON.parse(readFileSync(priority,"utf8")).pid === process.pid) unlinkSync(priority); }
      catch {}
    });
  }
  const minimum = Math.min(4 * 1024 ** 3, totalmem() / 2);
  let announced = 0;
  for (;;) {
    let acquired = false;
    let reservedForAnother = false;
    try {
      const request = JSON.parse(await readFile(priority, "utf8"));
      reservedForAnother = request.pid !== process.pid && alive(request.pid);
    } catch (error) {
      if (error instanceof SyntaxError) {
        // Wait through an in-flight reservation write; recover a cut-off write.
        try { if (Date.now() - (await stat(priority)).mtimeMs < 60000) reservedForAnother = true; }
        catch (missing) { if (missing.code !== "ENOENT") throw missing; }
      } else if (error.code !== "ENOENT") throw error;
    }
    if (!reservedForAnother && freemem() >= minimum) {
      try { await mkdir(slot); acquired = true; }
      catch (error) { if (error.code !== "EEXIST") throw error; }
    }
    if (acquired) {
      await writeFile(owner, JSON.stringify({pid:process.pid, startedAt:new Date().toISOString()}));
      process.once("exit", () => {
        try { if (JSON.parse(readFileSync(owner,"utf8")).pid === process.pid) {unlinkSync(owner); rmdirSync(slot);} }
        catch {}
      });
      return;
    }
    try {
      const current = JSON.parse(await readFile(owner,"utf8"));
      if (!alive(current.pid)) {
        // Serialize stale-owner cleanup so two queued captures cannot remove
        // a newly acquired owner's file after observing the same stale PID.
        const claimPath = resolve(slot, "cleanup.lock");
        let claim;
        try { claim = await open(claimPath, "wx"); }
        catch (error) { if (["EEXIST","ENOENT"].includes(error.code)) {await sleep(1000); continue;} throw error; }
        let removed = false;
        try {
          const latest = JSON.parse(await readFile(owner,"utf8"));
          if (!alive(latest.pid)) { await unlink(owner); removed = true; }
        } catch (error) { if (error.code !== "ENOENT") throw error; }
        finally { await claim.close(); await unlink(claimPath).catch(error => {if(error.code !== "ENOENT") throw error;}); }
        if (removed) await rmdir(slot).catch(error => {if(!["ENOENT","ENOTEMPTY"].includes(error.code)) throw error;});
        continue;
      }
    } catch (error) {
      // Another capture may be between creating and writing its owner file.
      if (error instanceof SyntaxError) {await sleep(1000); continue;}
      if (error.code !== "ENOENT") throw error;
      // Recover a process that exited between mkdir and writing its owner.
      try { if (Date.now() - (await stat(slot)).mtimeMs > 60000) await rmdir(slot); }
      catch (error) { if (!["ENOENT","ENOTEMPTY"].includes(error.code)) throw error; }
    }
    if (Date.now() - announced >= 30000) {
      console.log("WAITING_FOR_CAPTURE_MEMORY", JSON.stringify({freeBytes:freemem(),requiredBytes:minimum,slot}));
      announced = Date.now();
    }
    await sleep(1000);
  }
}
