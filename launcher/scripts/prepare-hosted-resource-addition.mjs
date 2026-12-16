import {readFile, writeFile, mkdir, copyFile} from 'node:fs/promises';
import {resolve, dirname} from 'node:path';
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {validateSiteManifest} from '../lib/contracts/site-manifest.mjs';
import {PRODUCT_GAMES} from '../lib/contracts/product-catalog.mjs';
import {originalResourceFileIds} from '../lib/contracts/resource-mode.mjs';
import {validatePackageDescriptor, canonicalPackagePayload} from '../package/package-descriptor.mjs';
import {createFileIdentityReader} from '../lib/file-identity.mjs';

const [input, game, baseReleaseId, destination] = process.argv.slice(2);
if (process.argv.length !== 6 || !PRODUCT_GAMES[game]?.testOnly || PRODUCT_GAMES[game].importOnly ||
    !/^sha256-[a-f0-9]{64}$/.test(baseReleaseId || '')) {
  throw Error('Usage: prepare-hosted-resource-addition.mjs HOSTED_SITE GAME BASE_RELEASE_ID NEW_OUTPUT');
}
const source = resolve(input), output = resolve(destination);
const read = async path => JSON.parse(await readFile(path, 'utf8'));
const save = async (path, value) => writeFile(path, JSON.stringify(value, null, 2) + '\n');
const manifest = validateSiteManifest(await read(resolve(source, 'site-manifest.json')));
if (manifest.shared.resourceMode !== 'hosted' || Object.keys(manifest.games).join(',') !== game) {
  throw Error('Expected a single-game Hosted input from the standard packager');
}
const entry = manifest.games[game];
const descriptor = validatePackageDescriptor(await read(resolve(source, entry.package.descriptor)));
const original = new Set(originalResourceFileIds(descriptor));
const snapshot = createHash('sha256').update(canonicalPackagePayload(descriptor)).digest('hex');
const prefix = `games/${game}/original/${snapshot}/`;
const inventory = {}, identity = createFileIdentityReader();
await mkdir(output);
await mkdir(resolve(output, 'metadata'));
for (const [id, file] of Object.entries(descriptor.files)) {
  const local = resolve(source, file.source);
  const expected = {bytes:file.bytes, sha256:file.sha256};
  if (!isDeepStrictEqual(await identity(local), expected)) throw Error(`Prepared resource changed: ${file.source}`);
  if (original.has(id)) {
    file.source = prefix + file.target.slice(1);
    delete file.parts;
  } else if (file.parts) {
    throw Error('Prepare unfragmented support resources before first publication');
  }
  const target = resolve(output, 'payloads', file.source);
  await mkdir(dirname(target), {recursive:true});
  await copyFile(local, target);
  inventory['/' + file.source] = expected;
}
if (entry.music?.ogg?.files.length) entry.music.ogg.base = prefix + entry.music.ogg.mount.replace(/^\//, '') + '/';
descriptor.revision = createHash('sha256').update(canonicalPackagePayload(descriptor)).digest('hex').slice(0,16);
entry.package = {descriptor:game + '.package.json', revision:descriptor.revision};
await save(resolve(output, 'metadata', entry.package.descriptor), validatePackageDescriptor(descriptor));
await save(resolve(output, 'metadata/site-manifest.json'), validateSiteManifest(manifest));
await writeFile(resolve(output, 'metadata/base-release-id'), baseReleaseId + '\n');
await save(resolve(output, 'expected-inventory.json'), inventory);
console.log(JSON.stringify({game, files:Object.keys(inventory).length, snapshot,
  next:'Verify published files and HTTP contracts before approving resource-inventory.json'}));
