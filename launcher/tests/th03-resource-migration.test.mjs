import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createHash} from 'node:crypto';
import {migrateNativeTH03Data,validateNativeTH03Data} from '../lib/th03-data-publication.mjs';
function pack(rows) {
  let offset=0;const payload=[],files=[];
  for(const [path,text] of rows){const body=Buffer.from(text);files.push({path,offset,bytes:body.length,sha256:createHash('sha256').update(body).digest('hex')});payload.push(body);offset+=body.length;}
  const manifest=Buffer.from(JSON.stringify({schema:'eagler-touhou/pc98-content/1',game:'th03',files})),header=Buffer.alloc(12);
  header.write('EPC98PK1');header.writeUInt32LE(manifest.length,8);return Buffer.concat([header,manifest,...payload]);
}
test('th03 migration removes obsolete fonts while preserving original bodies',()=>{
  const before=pack([['native-th03/TH3.DAT','original'],['native-th03/FONT.ROM','legacy font'],['native-th03/PODDUI/T3UFN001.BIN','glyph bank']]);
  const result=migrateNativeTH03Data(before);
  assert.deepEqual([...validateNativeTH03Data(result,{hosted:true})],['native-th03/TH3.DAT']);
  assert.equal(result.subarray(-8).toString(),'original');
  assert.deepEqual(migrateNativeTH03Data(result),result);
  const corrupt=Buffer.from(before);corrupt[corrupt.length-1]^=1;
  assert.throws(()=>migrateNativeTH03Data(corrupt),/Corrupt TH03 DATA/);
});
test('th03 migration rejects unidentified Replay Patch art and unreviewed story assets',()=>{
  assert.throws(()=>migrateNativeTH03Data(pack([['native-th03/AZINN.DAT','invalid']])),/Unsupported TH03/);
  assert.throws(()=>migrateNativeTH03Data(pack([['native-th03/story/other.t3st','invalid']])),/Unsupported TH03 story/);
});
