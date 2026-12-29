import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {launchWorld} from '../../input/th128/world-launch.mjs';

// Rebuild the two 288-byte profiles from the original script and colour tables.
// The independent checksums also cover binary fields absent from the JSON metadata.
function profile(type, fields, cancellationMode) {
  const bytes = Buffer.alloc(288);
  bytes.writeInt32LE(fields.script);
  fields.colorRemaps.flat().forEach((value, i) => bytes.writeInt32LE(value, 4 + 4 * i));
  bytes.writeFloatLE(fields.hitboxSize, 260);
  bytes.writeFloatLE(fields.auxiliarySize, 264);
  const tail = [fields.appearance, cancellationMode, fields.opaque114, fields.freezePolicy, fields.secondaryScript];
  tail.forEach((value, i) => bytes.writeInt32LE(value, 268 + 4 * i));
  assert.equal(createHash('sha256').update(bytes).digest('hex'), fields.sha256);
  return {schema:'th128-original-typed-bullet-profile/1', type, ...fields, supportedTypes:[type], hex:bytes.toString('hex')};
}

export const type6 = profile(6, {
  sourceExeSha256:'ba515750ece845b56640fe440592fc39ebb7bdd1ed87c541b67a19b148e767d4',
  sourceAddress:'0x4b2b90',
  bytes:288,
  sha256:'e26b6619e74337ad7e27614e55b095221b8555a8d8152f520e4c74d53c3a93f0',
  script:41,
  secondaryScript:0,
  hitboxSize:4,
  auxiliarySize:16,
  appearance:3,
  selector:6,
  freezePolicy:0,
  opaque114:30,
  identitySpriteRemap:false,
  colorRemaps:[
    [96,323,336,337],[97,324,337,339],[98,324,338,341],[99,325,339,343],
    [100,325,340,345],[101,326,341,347],[102,326,342,349],[103,327,343,351],
    [104,327,344,353],[105,328,345,355],[106,328,346,357],[107,328,347,359],
    [108,329,348,361],[109,329,349,363],[110,329,350,365],[111,330,351,367],
  ],
  cancellationScripts:[337,339,341,343,345,347,349,351,353,355,357,359,361,363,365,367],
  callback:'per-color four-sprite remap table; no identity 0x40ccb0 callback',
}, 6);
export const type30 = profile(30, {
  sourceExeSha256:type6.sourceExeSha256, sourceAddress:'0x4b4690', bytes:288,
  sha256:'4950c5e4d6027c3d401708d3ca097ec0a337c642a1068b8287926423460ba5a3',
  script:285, secondaryScript:286, hitboxSize:4, auxiliarySize:22, appearance:2,
  selector:6, freezePolicy:1, opaque114:60, identitySpriteRemap:true,
  colorRemaps:[[-1,-1,0,373], ...Array.from({length:14}, () => [-1,-1,-1,0]), [0,0,0,0]],
  cancellationScripts:[381], callback:'identity sprite remap; native cancellation mode9 fixed script381',
}, 9);

export async function openProfile(record, changes = {}, accept = true) {
  const uploads = [];
  const run = await launchWorld({
    supportedBulletTypes:[record.type],
    assets:{[`bullet-type${record.type}-profile.json`]:{...record, ...changes}},
    onBulletProfile(type, bytes, pointer) {
      if (type !== record.type) return 1;
      uploads.push({bytes:Buffer.from(bytes).toString('hex'), pointer});
      return Number(accept);
    },
  });
  run.release();
  return {...run, uploads};
}
