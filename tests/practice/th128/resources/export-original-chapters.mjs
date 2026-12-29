import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { openArchive, chapterLayout, sha } from './source.mjs';
const out = process.argv[2],
  { dat: archive } = openArchive(),
  report = chapterLayout(),
  rows = [],
  pins = [];
fs.mkdirSync(out, { recursive: false });
for (const stage of report.stages) {
  const bytes = archive.read(stage.name);
  assert.equal(bytes.length, stage.bytes);
  assert.equal(sha(bytes), stage.sha256);
  fs.writeFileSync(path.join(out, stage.name), bytes, { flag: 'wx' });
  pins.push({ name: stage.name, bytes: bytes.length, sha256: sha(bytes) });
  for (const chapter of stage.chapters) {
    assert(chapter.ops.length <= 2);
    const words = chapter.ops.flatMap((o) => [o.start, o.dest, o.eclTime, o.atFrame]);
    while (words.length < 8) words.push(0);
    rows.push([stage.stage, chapter.chapter, stage.name, chapter.ops.length, ...words].join('\t'));
  }
}
assert.equal(rows.length, 126);
fs.writeFileSync(path.join(out, 'plans.tsv'), rows.join('\n') + '\n', { flag: 'wx' });
fs.writeFileSync(path.join(out, 'source-pins.json'), JSON.stringify(pins, null, 2) + '\n', { flag: 'wx' });
console.log(
  JSON.stringify({
    actualOriginalStages: pins.length,
    chapterPlans: rows.length,
    originalDATUnchanged: true,
    worlds: 0,
  }),
);
