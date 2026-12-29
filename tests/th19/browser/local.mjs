import {mkdirSync} from 'node:fs';
import {resolve} from 'node:path';

const page = new URL(process.env.TH19_TEST_URL || 'http://127.0.0.1:8130/tests/harness.html');
page.searchParams.set('autolaunch','0');
export const harness = page.href;
export function output(name) {
  const directory = resolve(import.meta.dirname, '../../../artifacts/th19/browser');
  mkdirSync(name.endsWith(".json") ? directory : resolve(directory,name), {recursive:true});
  return resolve(directory, name);
}
