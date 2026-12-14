import {execFileSync} from 'node:child_process';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {launcherRuntimeInputs} from '../../th128/tools/package-launcher-runtime.mjs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {parseArgs} from 'node:util';
import {packageLauncherMultiplayerRuntime} from './package-managed-runtime.mjs';

process.env.TH128_BROWSER_ONLY = '1';
if (process.argv.length === 3 && process.argv[2] === '--print-inputs') {
  const owner = resolve(import.meta.dirname, '..');
  const normal = launcherRuntimeInputs();
  const inputs = Object.fromEntries(Object.entries(normal.inputs).map(([path, digest]) => [(path.startsWith('common/') ? '../../' : '../th128/') + path, digest]));
  const peer = '../../common/platform/web/netplay/BrowserPeerTransport.cpp';
  const files = execFileSync('git', ['ls-files', '-z', '--', 'native', 'runtime', 'site', 'transport'],
    {cwd: owner, encoding:'utf8'}).split('\0').filter(Boolean);
  for (const path of [...files, peer, '../../common/platform/web/netplay/BrowserPeerBridge.inc',
    '../../common/include/eagler/netplay/TransportProfile.hpp', '../../common/include/eagler/netplay/BrowserPeerTransport.hpp',
    '../../common/include/eagler/netplay/PeerTransport.hpp', ...['build-coop-core','build-coop-peer','package-launcher-runtime',
      'package-managed-runtime','project-browser-programs','project-coop-audio'].map(tool => 'tools/' + tool + '.mjs')]) {
    inputs[path] = createHash('sha256').update(await readFile(resolve(owner,path))).digest('hex');
  }
  const translationUnits = [...normal.translationUnits.map(path => '../th128/' + path), peer, 'transport/peer.cpp'];
  console.log(JSON.stringify({schema:normal.schema, inputs, translationUnits,
    compilerFlags:['-std=c++20','-O2','-fno-fast-math','-ffp-contract=off','-sENVIRONMENT=web']}));
  process.exit(0);
}

const {values} = parseArgs({options: {assets: {type:'string'}, output: {type:'string'}}});
const coreSite = values.assets ?? process.env.TH128_CORE_SITE;
if (!coreSite || !process.env.EMSDK) throw Error('Provide the packaged TH128 normal Runtime (--assets) and EMSDK 4.0.22');
const out = resolve(values.output ?? process.env.EAGLER_RUNTIME_OUTPUT ?? join(import.meta.dirname, '../build-eagler'));
const work = await mkdtemp(join(tmpdir(), 'th128-coop-'));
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
