import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const root = fileURLToPath(new URL('../', import.meta.url));
const evidence = path.join(root, 'docs/evidence');
const failures = [];
const current = process.argv.includes('--current');
const manifest = JSON.parse(await readFile(path.join(evidence, 'current/manifest.json'), 'utf8'));
const handoff = JSON.parse(await readFile(path.join(evidence, 'windows/ui-handoff.json'), 'utf8'));
const build = manifest.productionSourceMatchesWindowsPackage;
if (!build?.sha256 || !build?.aotSha256 || !Object.keys(build?.source ?? {}).length) {
  failures.push('Current screenshots have no Windows package source receipt');
}
if (handoff.packageSha256 !== build?.sha256 || handoff.aotSha256 !== build?.aotSha256) {
  failures.push('Windows handoff does not identify the package recorded with current screenshots');
}
const mismatches = Object.entries(build?.source ?? {}).filter(([file, expected]) =>
  handoff.source?.[file] !== expected,
).map(([file]) => file);
if (mismatches.length) {
  failures.push(`Windows handoff source differs from its package: ${mismatches.join(', ')}`);
}
for (const [file, expected] of Object.entries(build?.source ?? {})) {
  if (manifest.source[file] && manifest.source[file] !== expected) {
    failures.push(`Screenshot and Windows package source disagree: ${file}`);
  }
}
const inputs = current ? { ...manifest.source, ...build?.source } : {};
for (const [file, expected] of [
  ...Object.entries(inputs),
  ...manifest.captures.map(item => [item.file, item.sha256]),
]) {
  try {
    const actual = createHash('sha256').update(await readFile(path.join(root, file))).digest('hex');
    if (actual !== expected) failures.push(`Current screenshots are stale or changed: ${file}`);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    failures.push(`Current screenshots refer to a removed source file: ${file}`);
  }
}

if (failures.length) {
  console.error(failures.join('\n'));
  process.exitCode = 1;
} else {
  const scope = current ? 'images and current source' : 'images';
  console.log(`${manifest.captures.length} screenshots verified | ${scope} and Windows package receipts match`);
}
