import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

export const payload = Buffer.from("content");

export function offlineDescriptor(game) {
  return {
    schema: "eagler-touhou/package/1",
    game,
    revision: "fixture",
    runtime: { type: "html", entry: "entry", playerProtocol: "eagler-touhou/player/1" },
    files: {
      entry: {
        source: "runtime.html", target: "/runtime.html", revision: "opaque",
        bytes: payload.length, sha256: createHash("sha256").update(payload).digest("hex"),
      },
    },
    base: { files: ["entry"] },
    components: {},
  };
}

export async function writeOfflineSite(site, games) {
  await mkdir(site, { recursive: true });
  await writeFile(join(site, "runtime.html"), payload);
  for (const game of games) {
    await writeFile(join(site, game + ".package.json"), JSON.stringify(offlineDescriptor(game)));
  }
}
