import {execFileSync} from 'node:child_process';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {parseArgs} from 'node:util';
import {packageLauncherMultiplayerRuntime} from './package-managed-runtime.mjs';

const {values} = parseArgs({options: {assets: {type:'string'}, output: {type:'string'}}});
const coreSite = values.assets ?? process.env.TH128_CORE_SITE;
if (!coreSite || !process.env.EMSDK) throw Error('Provide the packaged TH128 normal Runtime (--assets) and EMSDK 4.0.22');
const out = resolve(values.output ?? process.env.EAGLER_RUNTIME_OUTPUT ?? join(import.meta.dirname, '../build-eagler'));
const work = await mkdtemp(join(tmpdir(), 'th128-coop-'));
process.env.TH128_BROWSER_ONLY = '1';
const env = {...process.env, EMSDK_PYTHON: process.env.EMSDK_PYTHON || 'python3',
  TH128_EMCC: process.env.TH128_EMCC || resolve(process.env.EMSDK, 'upstream/emscripten/emcc.py')};
function compile(tool, directory) {
  const result = execFileSync(process.execPath, [join(import.meta.dirname, tool), join(work, directory)],
    {env, encoding:'utf8', stdio:['ignore','pipe','inherit']});
  return JSON.parse(result.trim()).dst;
}
try {
  const coopSite = compile('build-coop-core.mjs', 'core');
  const transportSite = compile('build-coop-peer.mjs', 'peer');
  console.log(JSON.stringify(packageLauncherMultiplayerRuntime({coreSite, transportSite, coopSite, out})));
} finally {
  await rm(work, {recursive:true, force:true});
}
