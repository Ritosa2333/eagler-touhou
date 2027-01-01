import assert from "node:assert/strict";
import { inflateSync } from "node:zlib";
import { test } from "vitest";
import { createThcrapClient } from "../integrations/thcrap.mjs";
import { patchThmsgDump, ThcrapRuntimeCompiler } from "../server/thcrap-compiler.mjs";
import { ThtkRunner } from "../server/thtk-runner.mjs";

const root = "https://fixture.test/";
const mount = (path, bytes, kind = "jdiff") => ({
  game: "th13", path, mountPath: "/thcrap/" + path, kind,
  bytes: Buffer.isBuffer(bytes) ? bytes : Buffer.from(JSON.stringify(bytes))
});

test("TH13 stage translations preserve dialogue instruction timing and count", () => {
  const source = Buffer.from("entry 0 (256)\n@10\n\t17;original\n\t17;second\n\t11;60\n@20\n\t17;last\n");
  const diff = {0: {"10_0": {lines: ["译文"]}, "20_0": {lines: ["末句", "多出的行"]}}};
  assert.equal(patchThmsgDump(source, diff, 13).toString(),
    "entry 0 (256)\n@10\n\t17;\uFEFF译文\n\t17;\uFEFF\n\t11;60\n@20\n\t17;\uFEFF末句\n");
});

test("th13 endings render tabbed speaker names as plain text", () => {
  const source = Buffer.from("entry 0 (256)\n@0\n\t3;first\n\t3;second\n\t3;third\n\t5;1\n");
  const diff = {0: {"0_0": {lines: ["<ts$甲  $乙  >　神社。", "<r$甲  >「你好，", "<l$> 世界！」"]}}};
  assert.equal(patchThmsgDump(source, diff, 13, {ending: true}).toString(),
    "entry 0 (256)\n@0\n\t3;\uFEFF　神社。\n\t3;\uFEFF甲  「你好，\n\t3;\uFEFF 世界！」\n\t5;1\n");
});

test("th13 title patches preserve unmodified menu sprites and omit empty replacements", async () => {
  const bank = Buffer.alloc(156);
  bank.writeUInt32LE(8);
  bank.writeUInt16LE(2, 4);
  bank.writeUInt16LE(2, 10);
  bank.writeUInt16LE(1, 12);
  bank.writeUInt16LE(1, 14);
  bank.writeUInt32LE(112, 16);
  bank.writeUInt32LE(132, 28);
  bank.writeUInt16LE(1, 32);
  for (const index of [0, 1]) {
    const sprite = 72 + index * 20;
    bank.writeUInt32LE(sprite, 64 + index * 4);
    bank.writeUInt32LE(index, sprite);
    bank.writeFloatLE(index, sprite + 4);
    bank.writeFloatLE(1, sprite + 12);
    bank.writeFloatLE(1, sprite + 16);
  }
  bank.write("title/title01.png", 112);
  bank.write("THTX", 132);
  bank.writeUInt16LE(1, 138);
  bank.writeUInt16LE(2, 140);
  bank.writeUInt16LE(1, 142);
  bank.writeUInt32LE(8, 144);
  bank.set([0, 0, 255, 128, 0, 0, 255, 128], 148);
  const runner = new ThtkRunner({thdat: "unused", thmsg: "unused"});
  runner.extractArchiveEntry = async (_, name) => {
    assert.equal(name, "title.anm");
    return bank;
  };
  const compiler = new ThcrapRuntimeCompiler({runner, archives: {th13: "th13.dat"}});
  const compile = png => compiler.processPack([mount("th13/title/title01.png", Buffer.from(png, "base64"), "image")]);
  const [texture] = await compile("iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAADklEQVR4nGNgAIH/DP8BBAUB/yMAzdYAAAAASUVORK5CYII=");
  assert.equal(texture.targetPath, "/thcrap/th13/title/title01.png");
  const data = texture.bytes.indexOf("IDAT");
  const row = inflateSync(texture.bytes.subarray(data + 4, data + 4 + texture.bytes.readUInt32BE(data - 4)));
  assert.deepEqual([...row], [0, 255, 0, 0, 128, 0, 255, 0, 255]);
  assert.deepEqual(await compile("iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAC0lEQVR4nGNggAIAAAkAAftSuKkAAAAASUVORK5CYII="), []);
});

test("TH13 keeps Simplified Chinese dialogue, endings and named textures", async () => {
  const files = {
    "th13/st01a.msg.jdiff": 1,
    "th13/e01.msg.jdiff": 2,
    "th13/title/title01.png": 3,
    "th13/help_01.png": 7,
    "th13/st01.ecl": 4,
    "th13/stringlocs.js": 5,
    "stringdefs.js": 6
  };
  const client = createThcrapClient({repository: root, fetchImpl: async url => Response.json(
    new URL(url).pathname.endsWith("/patch.js") ? {id: "lang_zh-hans"} : files
  )});
  const pack = await client.resolveLanguage("lang_zh-hans", "th13");
  assert.deepEqual(pack.assets.map(asset => asset.path).sort(), [
    "th13/e01.msg.jdiff", "th13/help_01.png", "th13/st01a.msg.jdiff", "th13/title/title01.png"
  ]);

  const runner = {
    async extractArchiveEntry(archive, entry, version) {
      assert.equal(archive, "th13.dat");
      assert.equal(version, 13);
      return Buffer.from(entry);
    },
    async dumpMessage(bytes, version) {
      assert.equal(version, 13);
      assert.equal(bytes.toString(), "st01a.msg");
      return Buffer.from("entry 0 (256)\n@10\n\t17;original\n");
    },
    async dumpEnding(bytes, version) {
      assert.equal(version, 13);
      assert.equal(bytes.toString(), "e01.msg");
      return Buffer.from("entry 0 (256)\n@0\n\t3;original\n");
    },
    async compileMessage(bytes, version) { assert.equal(version, 13); return bytes; },
    async compileEnding(bytes, version) { assert.equal(version, 13); return bytes; }
  };
  const compiler = new ThcrapRuntimeCompiler({runner, archives: {th13: "th13.dat"}});
  const [message, ending, texture] = await compiler.processPack([
    mount("th13/st01a.msg.jdiff", {0: {"10_0": {lines: ["简体对话"]}}}),
    mount("th13/e01.msg.jdiff", {0: {"0_0": {lines: ["简体结局"]}}}),
    mount("th13/help_01.png", Buffer.from("png"), "image")
  ]);
  assert.equal(message.targetPath, "/thcrap/th13/st01a.msg");
  assert.match(message.bytes.toString(), /17;\uFEFF简体对话/);
  assert.equal(ending.targetPath, "/thcrap/th13/e01.msg");
  assert.match(ending.bytes.toString(), /3;\uFEFF简体结局/);
  assert.equal(texture.targetPath, "/thcrap/th13/help_01.png");
  assert.equal(texture.bytes.toString(), "png");
});
