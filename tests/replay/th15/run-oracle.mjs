import { spawn } from "node:child_process";
import { createWriteStream, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { port } from "../../th15/web/target.mjs";
import { selection } from "./fixtures.mjs";
const { fixtures, out } = selection("oracle");
mkdirSync(out, { recursive: true });
async function run(script, args, logName) {
  const log = createWriteStream(resolve(out, logName + ".log")),
    child = spawn(process.execPath, [resolve(import.meta.dirname, script), ...args], {
      cwd: port,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
  child.stdout.pipe(log, { end: false });
  child.stderr.pipe(log, { end: false });
  const code = await new Promise((accept, reject) => {
    child.on("error", reject);
    child.on("exit", accept);
  });
  await new Promise((accept) => log.end(accept));
  if (code !== 0) throw Error("Provider failed. See " + resolve(out, logName + ".log"));
}
for (const { id: name } of fixtures) {
  console.log("Original:", name);
  await run("capture-original.mjs", ["--case", name, "--output", out], name + ".original");
  console.log("Candidate:", name);
  await run("capture-candidate.mjs", ["--case", name, "--output", out], name + ".candidate");
}
