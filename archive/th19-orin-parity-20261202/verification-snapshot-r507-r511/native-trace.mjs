import {createReadStream} from "node:fs";
import {createHash} from "node:crypto";
import {StringDecoder} from "node:string_decoder";

// Preserve every parsed Present row while releasing source buffers as we read.
// A terminated observer may leave one incomplete, non-newline-terminated row.
export async function readNativeTrace(path, {projectRow = row => row} = {}) {
  const rows = [], hash = createHash("sha256"), decoder = new StringDecoder("utf8");
  let pending = "", incompleteTail = false;
  const append = row => {const projected = projectRow(row); if (projected !== undefined) rows.push(projected);};
  // Large observer logs sit on the Windows data volume. Batch reads avoid
  // thousands of small filesystem requests without retaining the whole source.
  for await (const bytes of createReadStream(path, {highWaterMark: 16 * 1024 * 1024})) {
    hash.update(bytes);
    pending += decoder.write(bytes);
    let start = 0, end;
    while ((end = pending.indexOf("\n", start)) >= 0) {
      append(JSON.parse(pending.slice(start, end)));
      start = end + 1;
    }
    pending = pending.slice(start);
  }
  pending += decoder.end();
  if (pending.trim()) {
    let row;
    try { row = JSON.parse(pending); }
    catch { incompleteTail = true; }
    if (!incompleteTail) append(row);
  }
  return {rows, sha256: hash.digest("hex"), incompleteTail};
}
