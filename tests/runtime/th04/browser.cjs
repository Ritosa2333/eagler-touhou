const {mkdirSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {resolve} = require('node:path');

const reportsDir = resolve(process.env.PC98_TEST_OUTPUT_DIR || tmpdir(), 'th04/reports');
mkdirSync(reportsDir, {recursive: true});

async function launchBrowser(options) {
  const browser = await import('../../../tools/browser/launch.mjs');
  return browser.launchBrowser(options);
}

module.exports = {launchBrowser, reportsDir};
