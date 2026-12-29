import {execFileSync} from 'node:child_process';
import {mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {basename, join} from 'node:path';
import {PreparedContent} from '../../ports/th12-mp/src/managed-data.mjs';

const [data, command, ...args] = process.argv.slice(2);
const content = await PreparedContent.open(await readFile(data));
const directory = await mkdtemp(join(tmpdir(), 'th12-multiplayer-'));
try {
  for (const name of content.files.keys()) {
    if (!/\.(?:anm|ecl|msg|sht|std)$/.test(name)) continue;
    const response = await content.fetch(name);
    await writeFile(join(directory, basename(name)), new Uint8Array(await response.arrayBuffer()));
  }
  execFileSync(command, [...args, directory], {stdio: 'inherit', windowsHide: true});
} finally {
  await rm(directory, {recursive: true, force: true});
}
