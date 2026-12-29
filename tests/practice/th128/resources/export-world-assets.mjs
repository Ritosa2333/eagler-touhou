import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { resource, openArchive, profile8, sha } from './source.mjs';
const out = process.argv[2],
  { dat, raw: b } = openArchive(),
  names = dat.names.filter((n) => n.endsWith('.ecl')).sort(),
  pins = [];
fs.mkdirSync(out);
for (const name of dat.names.filter((n) => /\.(ecl|anm|msg|sht)$/.test(n)).sort()) {
  const bytes = dat.read(name);
  fs.writeFileSync(path.join(out, name), bytes, { flag: 'wx' });
  pins.push({ name, bytes: bytes.length, sha256: sha(bytes) });
}
fs.writeFileSync(path.join(out, 'files.txt'), names.join('\n') + '\n', { flag: 'wx' });
const p = profile8();
fs.writeFileSync(path.join(out, 'bullet-profile-8.bin'), p, { flag: 'wx' });
pins.push({ name: 'bullet-profile-8.bin', bytes: p.length, sha256: sha(p) });
fs.writeFileSync(path.join(out, 'source-pins.json'), JSON.stringify(pins, null, 2) + '\n', { flag: 'wx' });
console.log(
  JSON.stringify({
    originalDATBytes: b.length,
    originalECLs: names.length,
    actualSHTANM: true,
    Factories: 0,
    Worlds: 0,
  }),
);

if (process.env.TH128_ANIMATIONS) {
  const mask = JSON.parse(fs.readFileSync(resource('TH128_ANIMATIONS', 'ice-masks.json'), 'utf8'));
  assert.equal(mask.schema, 'th128-original-ice-masks/1');
  assert.equal(mask.sourceExeSha256, 'ba515750ece845b56640fe440592fc39ebb7bdd1ed87c541b67a19b148e767d4');
  const masks = Buffer.concat(
    mask.profiles.map((p) => {
      const b = Buffer.from(p.hex, 'hex');
      assert.equal(sha(b), p.sha256);
      return b;
    }),
  );
  assert.equal(masks.length, 1228);
  fs.writeFileSync(path.join(out, 'ice-masks.bin'), masks, { flag: 'wx' });

  const assets = resource('TH128_ASSETS');
  const profileRows = [];
  for (const type of [18, 20]) {
    const bytes = fs.readFileSync(assets + '/runtime/bullet-profile-' + type + '.bin');
    fs.writeFileSync(path.join(out, 'profile-' + type + '.bin'), bytes, { flag: 'wx' });
    profileRows.push(type);
  }
  for (const file of fs
    .readdirSync(resource('TH128_ANIMATIONS'))
    .filter((n) => /^bullet-.*profiles?\.json$/.test(n))) {
    const value = JSON.parse(fs.readFileSync(resource('TH128_ANIMATIONS', file), 'utf8'));
    for (const p of value.profiles ?? [value])
      if (Number.isSafeInteger(p.type) && typeof p.hex === 'string' && p.hex.length === 576) {
        const bytes = Buffer.from(p.hex, 'hex');
        assert.equal(sha(bytes), p.sha256);
        if (profileRows.includes(p.type)) continue;
        fs.writeFileSync(path.join(out, 'profile-' + p.type + '.bin'), bytes, { flag: 'wx' });
        profileRows.push(p.type);
      }
  }
  fs.writeFileSync(path.join(out, 'profiles.txt'), profileRows.join('\n') + '\n', { flag: 'wx' });
}
