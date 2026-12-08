// Keep authenticated Replay Patch art, proportional advances, and the cursor
// graphic. The bitmap letters in AZINN.DAT are not Web Runtime assets.
export const replayPatchPath = 'native-th03/AZINN.DAT';
export const replayPatchTextHash = '9861cde32a11e37025ce66e3fdf53a8650bcade60116d9f947edd00a7cd3ebfc';
export function stripReplayPatchLetters(bytes) {
  const view = new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  if (bytes.length !== 157532 || view.getUint32(89014,true) !== 0x46503354 ||
      view.getUint32(92182,true) !== 0x47503354) throw Error('Unsupported TH03 Replay Patch art archive');
  const clean = Uint8Array.from(bytes), fields = new DataView(clean.buffer);
  for (const [at,end,first,last,checksum] of [[89014,92182,128,92182,24],[92182,93494,32,93462,22]]) {
    clean.fill(0,at+first,last);
    const sum = clean.subarray(at+32,end).reduce((total,byte)=>(total+byte)&65535,0);
    fields.setUint16(at+checksum,sum,true);
  }
  return clean;
}
