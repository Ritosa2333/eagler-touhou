import {test} from 'vitest';
import assert from "node:assert/strict";
import {
  allocateReplayName,
  createReplayArchiveExtractionGuard,
  createReplayMutationQueue,
  isReplayFilePath,
  isReplayImportFileName,
  isReplayTargetAvailable,
  isSafeReplayArchivePath,
  isValidReplayName,
  planReplayArchiveImport,
  ReplayArchiveScanError,
  replayImportAccept,
  replayImportAcceptFor,
  selectReplayExportPaths,
} from "../.cache/build/browser/assets/launcher/replay-files.mjs";

test("HSoB uses native DAT paths and preserves occupied Replay slots", () => {
  const prefix = "Main_replay";
  const native = "Main_replay01.dat";
  const backup = "Package_common_SaveData.dat";
  assert.equal(replayImportAcceptFor("hsob"), ".zip,.dat");
  assert.equal(isReplayImportFileName(native, "hsob"), true);
  assert.equal(isReplayImportFileName(backup, "hsob"), false);
  assert.equal(isReplayImportFileName(native, "th06"), false);
  assert.equal(isReplayFilePath("replay/" + native), true);
  assert.equal(isReplayFilePath("replay/backup/" + native), false);
  assert.equal(allocateReplayName(prefix, [], native.toUpperCase()), native);
  const paths = ["replay/" + native];
  const guard = createReplayArchiveExtractionGuard({prefix, maxFileBytes: 1024, maxExpandedBytes: 2048});
  assert.equal(guard.filter({name: native, originalSize: 500}), true);
  assert.equal(guard.filter({name: backup, originalSize: 500}), false);
  assert.deepEqual(planReplayArchiveImport(prefix, guard.paths, paths), {
    ok: true,
    entries: [{sourcePath: native, targetPath: "replay/Main_replayud0000.dat", kind: "replay"}],
  });
  assert.deepEqual(selectReplayExportPaths([...paths, backup]), paths);
});

test("TH128 preserves named user Replays independently of numbered slots", () => {
  const prefix = "th128";
  const slots = Array.from({length: 25}, (_, index) => `replay/th128_${String(index).padStart(2, "0")}.rpy`);
  assert.equal(isValidReplayName(prefix, "th128_ud014c.rpy"), true);
  assert.equal(isValidReplayName(prefix, "th128_ud014c.rpyx"), false);
  assert.equal(isValidReplayName(prefix, "th128_25.rpy"), false);
  assert.equal(allocateReplayName(prefix, slots, "th128_ud014c.rpy"), "th128_ud014c.rpy");
  assert.equal(allocateReplayName(prefix, slots, "renamed.rpy"), "th128_ud0000.rpy");
});

test("replay files", async () => {
assert.equal(replayImportAccept, ".zip,.rpy,.rpyx,.th01r,.th02r,.th03r,.th04r,.trpy,.rep");
assert.equal(isReplayFilePath("replay/replay000.rep"), true);
assert.equal(isValidReplayName("th075", "replay000.rep"), true);
assert.equal(isValidReplayName("th075", "../replay000.rep"), false);
assert.equal(allocateReplayName("th075", [], "recorded match.rep"), "recorded_match.rep");
assert.equal(allocateReplayName("th075", ["replay/replay000.rep"], "replay000.rep"), "th075_ud0000.rep");
assert.equal(allocateReplayName("th6", [], "replay000.rep"), null);
assert.equal(allocateReplayName("th075", [], "th6_01.rpy"), null);
assert.equal(isReplayFilePath("replay/th6_01.rpy"), true);
assert.equal(isReplayFilePath("replay/th7_ud00af.rpyx"), true);
assert.equal(isReplayFilePath("replay/th6_01.rpy.thprac.json"), false);
assert.equal(isReplayFilePath("other/th6_01.rpy"), false);

assert.equal(isValidReplayName("th05", "replay00.rpy"), true);
assert.equal(isValidReplayName("th05", "REPLAY99.RPY"), true);
assert.equal(isValidReplayName("th05", "replay100.rpy"), false);
assert.equal(isValidReplayName("th05", "replay0.rpy"), false);
assert.equal(isValidReplayName("th05", "replay00.rpyx"), false);
assert.equal(isValidReplayName("th05", "th05_01.rpy"), false);
assert.equal(isValidReplayName("th05", "folder/replay00.rpy"), false);
assert.equal(isReplayFilePath("replay/replay00.rpy"), true);
assert.equal(isReplayFilePath("replay/slotA/replay00.rpy"), true);
assert.equal(isReplayFilePath("replay/slotA/nested/replay00.rpy"), false);
assert.equal(allocateReplayName("th05", [], "replay00.rpy"), "replay00.rpy");
assert.equal(allocateReplayName("th05", ["replay/REPLAY00.RPY"], "replay00.rpy"), "replay01.rpy");
assert.equal(allocateReplayName("th05", ["replay/replay00.rpy"], "other.rpy", false, "replay/slotA"), "replay00.rpy",
  "a slot occupied in the root replay directory must remain available in a selected subdirectory");
assert.equal(allocateReplayName("th05", ["replay/slotA/replay00.rpy"], "other.rpy", false, "replay/slotA"), "replay01.rpy");
assert.equal(allocateReplayName("th05", Array.from({length: 100}, (_, index) =>
  `replay/replay${String(index).padStart(2, "0")}.rpy`), "other.rpy"), null,
  "TH05 must stop after all 100 retail slots are occupied");
const th05FullArchive = planReplayArchiveImport("th05", [
  ...Array.from({length: 100}, (_, index) => `backup/replay${String(index).padStart(2, "0")}.rpy`),
  "backup/extra.rpy",
], []);
assert.deepEqual(th05FullArchive, {ok: false, reason: "slots-exhausted"});
const th05NestedImport = planReplayArchiveImport("th05", [
  "backup/slotA/replay00.rpy",
  "backup/slotA/bonus.rpy",
], ["replay/slotA/REPLAY00.RPY"], false, source => `replay/${source.split("/")[1]}`);
assert.deepEqual(th05NestedImport, {
  ok: true,
  entries: [
    {sourcePath: "backup/slotA/bonus.rpy", targetPath: "replay/slotA/replay01.rpy", kind: "replay"},
    {sourcePath: "backup/slotA/replay00.rpy", targetPath: "replay/slotA/replay02.rpy", kind: "replay"},
  ],
}, "archive slot allocation must stay within the selected subdirectory and skip occupied names");
assert.equal(isValidReplayName("thSSS", "thSSS_01.rpy"), true);
assert.equal(isValidReplayName("thSSS", "thSSS_01.trpy"), true);
assert.equal(isValidReplayName("thSSS", "thSSS_ud00af.trpy"), true);
assert.equal(isReplayFilePath("replay/thSSS_01.trpy"), true);
assert.equal(allocateReplayName("thSSS", [], "thSSS_01.trpy"), "thSSS_01.trpy");
assert.equal(isValidReplayName("th6", "th6_01.rpy"), true);
assert.equal(allocateReplayName("th6", [], "th6_01.rpy"), "th6_01.rpy");
assert.equal(allocateReplayName("th6", ["replay/th6_01.rpy"], "th6_01.rpy"), "th6_ud0000.rpy",
  "the existing non-TH05 collision naming scheme must remain unchanged");

assert.deepEqual(selectReplayExportPaths([
  "replay/orphan.rpy.thprac.json",
  "replay/th6_01.rpy.thprac.json",
  "replay/th6_01.rpy",
  "replay/th6_02.rpyx",
  "replay/notes.txt",
]), [
  "replay/th6_01.rpy",
  "replay/th6_02.rpyx",
], "Replay export must include only actual replay files");

for (const safe of ["replay/th6_01.rpy", "nested/th6_01.rpy", "notes.txt"]) {
  assert.equal(isSafeReplayArchivePath(safe), true, safe);
}
for (const unsafe of ["", "/absolute.rpy", "../escape.rpy", "a/../b.rpy", "a\\b.rpy", "a//b.rpy"]) {
  assert.equal(isSafeReplayArchivePath(unsafe), false, unsafe);
}

assert.equal(isValidReplayName("th6", "th6_01.rpy"), true);
assert.equal(isValidReplayName("th6", "TH6_ud00AF.RPYX"), true);
assert.equal(isValidReplayName("th8", "th8_15.rpy"), true);
assert.equal(isValidReplayName("th10", "th10_01.rpyx"), true);
assert.equal(isValidReplayName("th10", "TH10_ud00AF.RPY"), true);
assert.equal(isValidReplayName("th6", "th6_ud10000.rpy"), false);
assert.equal(isValidReplayName("th6", "other_01.rpy"), false);
assert.equal(isReplayImportFileName("run.RPYX"), true);
assert.equal(isReplayImportFileName("backup.zip"), true);
assert.equal(isReplayImportFileName("score.dat"), false);

const occupied = [
  "replay/th6_01.rpy",
  "replay/th6_ud0000.rpy.thprac.json",
];
assert.equal(isReplayTargetAvailable(occupied, "replay/th6_ud0000.rpy"), true,
  "unsupported sidecar-like files must not reserve replay identities");
assert.equal(allocateReplayName("th6", occupied, "my replay.rpy"), "th6_ud0000.rpy");
assert.equal(allocateReplayName('th9',['replay/th9_ud0000.rpyx'],'th9_ud0000.rpy',true),'th9_ud0001.rpy');
assert.equal(allocateReplayName('th9',['replay/th9_ud0000.rpy'],'th9_ud0000.rpyx',true),'th9_ud0001.rpyx');
assert.deepEqual(planReplayArchiveImport('th9',['one/th9_ud0000.rpy','two/th9_ud0000.rpyx'],[],true).entries.map(entry=>entry.targetPath),['replay/th9_ud0000.rpy','replay/th9_ud0001.rpyx']);
assert.equal(allocateReplayName("th6", occupied, "my replay.rpyx"), "th6_ud0000.rpyx",
  "collision renaming must preserve ReplayX identity");
assert.equal(allocateReplayName("th6", occupied, "th6_02.rpyx"), "th6_02.rpyx");
assert.equal(allocateReplayName("th10", ["replay/th10_01.rpyx"], "th10_02.rpyx"), "th10_02.rpyx");

const planned = planReplayArchiveImport("th6", [
  "backup/th6_01.rpy",
  "backup/th6_01.rpy.thprac.json",
  "backup/pretty name.rpyx",
  "backup/readme.txt",
], ["replay/th6_01.rpy"]);
assert.equal(planned.ok, true);
assert.deepEqual(planned.entries, [
  { sourcePath: "backup/pretty name.rpyx", targetPath: "replay/th6_ud0000.rpyx", kind: "replay" },
  { sourcePath: "backup/th6_01.rpy", targetPath: "replay/th6_ud0000.rpy", kind: "replay" },
]);
assert.deepEqual(planReplayArchiveImport("th6", ["../bad.rpy"], []), { ok: false, reason: "unsafe-path" });
assert.deepEqual(planReplayArchiveImport("th6", ["a/th6_01.rpy", "A/TH6_01.RPY"], []),
  { ok: false, reason: "duplicate-path" });

const guard = createReplayArchiveExtractionGuard({ maxFileBytes: 64, maxExpandedBytes: 96 });
assert.equal(guard.filter({ name: "docs/readme.txt", originalSize: 4000 }), false,
  "non-Replay files must not be decompressed into memory");
assert.equal(guard.filter({ name: "backup/th6_01.rpy", originalSize: 48 }), true);
assert.equal(guard.filter({ name: "backup/th6_02.rpyx", originalSize: 48 }), true);
assert.deepEqual(guard.paths, ["docs/readme.txt", "backup/th6_01.rpy", "backup/th6_02.rpyx"]);
assert.throws(
  () => guard.filter({ name: "backup/th6_03.rpy", originalSize: 1 }),
  error => error instanceof ReplayArchiveScanError && error.reason === "archive-too-large",
  "expanded Replay bytes must be bounded before decompression",
);
const oversized = createReplayArchiveExtractionGuard({ maxFileBytes: 64, maxExpandedBytes: 128 });
assert.throws(
  () => oversized.filter({ name: "backup/th6_01.rpy", originalSize: 65 }),
  error => error instanceof ReplayArchiveScanError && error.reason === "file-too-large",
);
const duplicate = createReplayArchiveExtractionGuard({ maxFileBytes: 64, maxExpandedBytes: 128 });
duplicate.filter({ name: "backup/th6_01.rpy", originalSize: 1 });
assert.throws(
  () => duplicate.filter({ name: "BACKUP/TH6_01.RPY", originalSize: 1 }),
  error => error instanceof ReplayArchiveScanError && error.reason === "duplicate-path",
);

const queue = createReplayMutationQueue();
const order = [];
let releaseFirst;
let markFirstStarted;
const firstStarted = new Promise(resolve => { markFirstStarted = resolve; });
const first = queue.run(async () => {
  order.push("first-start");
  markFirstStarted();
  await new Promise(resolve => { releaseFirst = resolve; });
  order.push("first-end");
  return 1;
});
const second = queue.run(async () => {
  order.push("second");
  return 2;
});
await firstStarted;
assert.deepEqual(order, ["first-start"], "Replay mutations must serialize instead of interleaving stale snapshots");
releaseFirst();
assert.deepEqual(await Promise.all([first, second]), [1, 2]);
await queue.idle();
assert.deepEqual(order, ["first-start", "first-end", "second"]);

const afterFailure = createReplayMutationQueue();
await assert.rejects(afterFailure.run(async () => { throw new Error("expected"); }), /expected/);
assert.equal(await afterFailure.run(async () => 3), 3, "a failed Replay mutation must not poison the queue");

console.log(JSON.stringify({
  replayFiles: "PASS",
  imports: ["rpy", "rpyx", "zip"],
  replayMetadata: "embedded-prac-only",
  collision: "case-insensitive",
}));
});


test('海恵堂原版与扩展录像统一支持导入、存储和导出',()=>{
 assert.equal(replayImportAcceptFor('thkkd'),'.zip,.rpy');
 assert.equal(isReplayImportFileName('run.rpy','thkkd'),true);
 assert.equal(isReplayImportFileName('run.thkkdr','thkkd'),false);
 assert.equal(isReplayImportFileName('run.thkkdr','th06'),false);
 assert.equal(isReplayFilePath('replay/run.rpy'),true);
 assert.equal(isReplayFilePath('replay/run.thkkdr'),false);
 assert.equal(isValidReplayName('thkkd','run.rpy'),true);
 assert.equal(allocateReplayName('thkkd',[],'run.rpy'),'run.rpy');
 assert.deepEqual(selectReplayExportPaths(['replay/run.rpy','replay/extended.rpy']),['replay/extended.rpy','replay/run.rpy']);
 assert.equal(planReplayArchiveImport('thkkd',['extended.rpy'],[]).entries[0].targetPath,'replay/extended.rpy');
});


test('录像 ZIP 按目标游戏筛选支持的格式',()=>{
 const guard=createReplayArchiveExtractionGuard({prefix:'th6',maxFileBytes:100,maxExpandedBytes:200});
 assert.equal(guard.filter({name:'run.rpy',originalSize:20}),true);
 assert.equal(guard.filter({name:'run.thkkdr',originalSize:20}),false);
 assert.equal(planReplayArchiveImport('th6',guard.paths,[]).entries.length,1);
 const thkkd=createReplayArchiveExtractionGuard({prefix:'thkkd',maxFileBytes:100,maxExpandedBytes:200});
 assert.equal(thkkd.filter({name:'extended.rpy',originalSize:20}),true);
 assert.equal(thkkd.filter({name:'run.rpyx',originalSize:20}),false);
});

test('海恵堂多人录像使用独立格式与文件命名规则',()=>{
 assert.equal(replayImportAcceptFor('thkkdmp'),'.zip,.thkkdmpr');
 assert.equal(isReplayImportFileName('team.thkkdmpr','thkkdmp'),true);
 assert.equal(isReplayImportFileName('team.thkkdmpr','thkkd'),false);
 assert.equal(isReplayImportFileName('solo.rpy','thkkdmp'),false);
 assert.equal(isValidReplayName('thkkdmp','team.thkkdmpr'),true);
 assert.equal(allocateReplayName('thkkdmp',[],'team.thkkdmpr'),'team.thkkdmpr');
 assert.deepEqual(selectReplayExportPaths(['replay/team.thkkdmpr']),['replay/team.thkkdmpr']);
 assert.equal(planReplayArchiveImport('thkkdmp',['team.thkkdmpr'],[]).entries[0].targetPath,'replay/team.thkkdmpr');
});
