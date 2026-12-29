import {mkdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const repository = fileURLToPath(new URL('../../../../', import.meta.url));
export const evidenceArchive = resolve(repository, 'archive/th09-multiplayer-20261018');

// Reproductions and failed attempts must never update the retained measurements.
export function evidenceOutput(name) {
  const directory = resolve(process.env.EAGLER_TEST_OUTPUT_DIR || resolve(repository, 'artifacts'), 'th09/multiplayer');
  mkdirSync(directory, {recursive: true});
  return resolve(directory, name);
}
