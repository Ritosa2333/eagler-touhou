import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {launcher} from './paths.mjs';

const {launch} = createRequire(resolve(launcher, 'package.json'))('puppeteer-core');
const {findChromiumExecutable} = await import(pathToFileURL(resolve(launcher, 'lib/chromium-executable.mjs')));

export async function launchRoomBrowser(options) {
  return launch({executablePath: await findChromiumExecutable(), headless: true, ...options});
}
