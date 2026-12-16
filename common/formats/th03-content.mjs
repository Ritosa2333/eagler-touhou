// The authenticated Replay Patch title retains its original Latin lettering.
// Pause text still uses runtime fonts; retain only its cursor graphic.
export const replayPatchPath = 'native-th03/AZINN.DAT';
export const replayPatchTitleHash = '5b584c0213e178a9f2123fb2d483a11fd91bf3b45fc39656f088750adfbbb581';
export const replayPatchTextHash = '9861cde32a11e37025ce66e3fdf53a8650bcade60116d9f947edd00a7cd3ebfc';
export const obsoleteGlyphAsset = path => /^native-th03\/(?:FONT\.ROM|PODDUI\/(?:T3UFN001|T3CSP001-ES-TEST)\.BIN)$/i.test(path) || /\.t3sb$/i.test(path);
export function stripReplayPatchPauseLetters(bytes) {
  const view = new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  if (bytes.length !== 157532 || view.getUint32(89014,true) !== 0x46503354 ||
      view.getUint32(92182,true) !== 0x47503354) throw Error('Unsupported TH03 Replay Patch art archive');
  const clean = Uint8Array.from(bytes), fields = new DataView(clean.buffer);
  clean.fill(0,92182+32,93462);
  const sum = clean.subarray(92182+32,93494).reduce((total,byte)=>(total+byte)&65535,0);
  fields.setUint16(92182+22,sum,true);
  return clean;
}
