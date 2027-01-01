import {test} from 'vitest';
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, mkdir, readFile, rm, utimes, writeFile } from "node:fs/promises";
import { basename, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

test("language pack cache", async () => {
const project = resolve(fileURLToPath(new URL("..", import.meta.url)));
const temporary = await mkdtemp(resolve(tmpdir(), "eagler-language-cache-test-"));

try {
  const archive = resolve(temporary, "game.dat");
  const font = resolve(temporary, "font.otf");
  const output = resolve(temporary, "cache");
  const packUrl = "language/lang_en.zip";
  const packPath = resolve(output, ...packUrl.split("/"));
  const packBytes = Buffer.from("cached-language-pack-test");
  await writeFile(archive, "fixture");
  await writeFile(font, "font-fixture");
  await mkdir(resolve(packPath, ".."), { recursive: true });
  await writeFile(packPath, packBytes);

  const input = async path => {
    const bytes = await readFile(path);
    return {name: basename(path), bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex')};
  };
  const builderFiles = [
    resolve(project, "scripts/prepare-th06-language-pack.mjs"),
    resolve(project, "scripts/subset-font.py"),
    resolve(project, "integrations/thcrap.mjs"),
    resolve(project, "server/thcrap-compiler.mjs"),
    resolve(project, "server/th12-thcrap-compiler.mjs"),
    resolve(project, "scripts/th12-language-textures.py"),
    resolve(project, "server/th075-thcrap-compiler.mjs"),
    resolve(project, "server/th075-menu-text.mjs"),
    resolve(project, "server/th075-chinese-static.mjs"),
    resolve(project, "scripts/th075-language-assets.py"),
    resolve(project, "server/thcrap-ascii-contract.mjs"),
    resolve(project, "server/thcrap-string-contract.mjs"),
    resolve(project, "server/thcrap-static-pack.mjs"),
    resolve(project, "server/thtk-runner.mjs"),
    resolve(project, "lib/content-definition.mjs"),
  ];
  const builders = await Promise.all(builderFiles.map(input));
  const fingerprint = createHash("sha256").update(JSON.stringify({
    schema: "eagler-touhou/language-pack-cache-input/2",
    game: "th06",
    language: "lang_en",
    storyScripts: [],
    repository: null,
    fontName: "Unifont",
    archives: [await input(archive)],
    font: await input(font),
    builders,
  })).digest("hex");
  const digest = createHash("sha256").update(packBytes).digest("hex");
  await writeFile(resolve(output, "catalog.json"), `${JSON.stringify({
    schema: "eagler-touhou/thcrap-static-catalog/1",
    game: "th06",
    runtimeVersion: "0123456789abcdef",
    languages: [{ id: "lang_en", title: "English", pack: { url: packUrl, bytes: packBytes.length, sha256: digest, files: 1 } }],
  }, null, 2)}\n`);
  await writeFile(resolve(output, "lang_en.cache.json"), `${JSON.stringify({
    schema: "eagler-touhou/language-pack-cache/1",
    fingerprint,
    pack: packUrl,
    sha256: digest,
    bytes: packBytes.length,
  }, null, 2)}\n`);

  // Omit compiler arguments so a cache miss fails before any network request.
  const prepare = () => spawnSync(process.execPath, [
    resolve(project, "scripts/prepare-th06-language-pack.mjs"),
    "--game", "th06",
    "--language", "lang_en",
    "--archive", archive,
    "--output", output,
    "--font-file", font,
  ], { encoding: "utf8", windowsHide: true });
  const stamp = new Date('2025-01-02T03:04:05Z');
  for (const path of [archive, font]) await utimes(path, stamp, stamp);
  const result = prepare();
  assert.equal(result.status, 0, result.stderr || result.stdout);
  const payload = JSON.parse(result.stdout.trim());
  assert.equal(payload.cached, true);
  assert.equal(payload.sha256, digest);
  assert.equal(await readFile(packPath, "utf8"), packBytes.toString("utf8"));
  for (const path of [archive, font]) {
    const bytes = await readFile(path);
    await writeFile(path, Buffer.alloc(bytes.length));
    await utimes(path, stamp, stamp);
    assert.match(prepare().stderr, /missing --thdat=PATH/, 'same-size input changed with preserved timestamp');
    await writeFile(path, bytes);
    assert.equal(JSON.parse(prepare().stdout).cached, true, 'restoring the same bytes reuses the package');
  }
  console.log("Language pack persistent cache: PASS");
} finally {
  await rm(temporary, { recursive: true, force: true });
}
});
