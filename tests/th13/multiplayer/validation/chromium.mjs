import {existsSync} from 'node:fs';
import {createRequire} from 'node:module';
import {homedir} from 'node:os';
import {join} from 'node:path';

export async function loadChromium() {
  const installed = process.env.PLAYWRIGHT_MODULE || [
    join(process.env.NODE_PATH ?? '/opt/shot/node_modules', 'playwright-core'),
    join(homedir(), 'work/pw/node_modules/playwright-core'),
  ].find(existsSync);
  if (installed) return createRequire(import.meta.url)(installed).chromium;
  const {loadPlaywright} = await import('../../../../tools/browser/playwright.mjs');
  return (await loadPlaywright()).chromium;
}
