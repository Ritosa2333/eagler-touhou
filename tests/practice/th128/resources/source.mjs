import fs from 'node:fs';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import path from 'node:path';
import { openTh128Dat } from '../../../../ports/th128/site/runtime/th128-dat.mjs';

export const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
export function resource(variable, ...parts) {
  const root = process.env[variable];
  assert.ok(root, 'Set ' + variable + ' to the path of the supplied TH128 resource');
  return path.join(root, ...parts);
}
function verified(file, expected) {
  const bytes = fs.readFileSync(file);
  assert.equal(sha(bytes), expected, file);
  return bytes;
}
export function openArchive() {
  const raw = verified(resource('TH128_DAT'), '38be25a5f1b0bf5e88dd7f66e34e295338d6bb968794a1ff587337f46b3db045');
  return { dat: openTh128Dat(raw), raw };
}
export const languageData = () =>
  verified(resource('TH128_LANGUAGE_ZIP'), '841a7665c681d60c4a41eaef562f6a6aa9fcdd32d16629cded616f69cde11ad4');
export const chapterLayout = () =>
  JSON.parse(
    verified(resource('TH128_CHAPTER_LAYOUT'), 'e8192ab0ec8aaac8873552d004b0d653f8d4076457a1d676cc0250651e38ca8b'),
  );
export const profile8 = () =>
  verified(
    resource('TH128_ASSETS', 'runtime', 'bullet-profile-8.bin'),
    '7427ad4aa6459742ffaa628c7a8e303029a9692b7b3ffbdd5b7f9a3207f0d80e',
  );
