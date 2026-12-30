import {copyFile, readFile, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const source = fileURLToPath(new URL('./user-files.mjs', import.meta.url));
export const userFileInputs = [fileURLToPath(import.meta.url), source];

// The same adapter is imported from source by Node and from a flat runtime by the browser.
export async function installUserFiles(output, runtime) {
  const adapter = resolve(output, 'managed-storage.mjs');
  const text = await readFile(adapter, 'utf8');
  const from = '../../../common/families/pc98/user-files.mjs';
  if (text.split(from).length !== 2) throw Error('Unexpected PC-98 storage adapter import');
  const name = 'pc98-user-files.mjs';
  await copyFile(source, resolve(output, name));
  await writeFile(adapter, text.replace(from, './' + name));
  runtime.push(name);
}
