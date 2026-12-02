#!/usr/bin/env node
import {spawn, spawnSync} from 'node:child_process';
import {copyFileSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {dirname, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {comparisonIdentity} from './identity.mjs';
import {writeTraceFromRaw} from './observation.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '../..');
const args = options(process.argv.slice(2));
const corpus = JSON.parse(readFileSync(resolve(here, 'corpus.json'), 'utf8'));
const fixture = corpus.cases.find(item => item.id === args.case);
if (!fixture) throw Error('Unknown case ' + args.case);
const output = resolve(args.output || resolve(repo, 'artifacts/replay-verifier'));
mkdirSync(output, {recursive: true});
const assets = resolve(repo, 'Assets');
const retail = resolve(assets, 'THSSS.exe');
const replay = resolve(repo, fixture.source);
const stage = String(fixture.stage || 1);
const rawPath = resolve(output, `${fixture.id}.original.raw.jsonl`);
const rngPath = resolve(output, `${fixture.id}.original.rng`);
const tracePath = resolve(output, `${fixture.id}.original.jsonl`);
const work = resolve(repo, 'artifacts/replay-verifier/original');
mkdirSync(work, {recursive: true});

// Windows runs the retail binary directly: it is a 32-bit .NET Framework
// application and this machine has that runtime, so the Proton lane is only
// needed for hosts without it.
const native = process.platform === 'win32' && process.env.THSSS_FORCE_PROTON !== '1';

const rewrite = spawnSync('dotnet', ['build', resolve(here, 'original/Rewrite/Rewrite.csproj'), '-c', 'Release', '--nologo', '-v', 'q'], {stdio: 'inherit'});
if (rewrite.status !== 0) process.exit(rewrite.status ?? 1);
const rewriteDll = resolve(here, 'original/Rewrite/bin/Release/net10.0/Rewrite.dll');
const observeDll = resolve(work, 'THSSS.Observe.dll');
const csc = buildObserver(observeDll);
if (csc !== 0) process.exit(csc);
const rewritten = resolve(assets, 'THSSS.verify.exe');
const rewrittenRun = spawnSync('dotnet', [rewriteDll, retail, observeDll, rewritten], {stdio: 'inherit'});
if (rewrittenRun.status !== 0) process.exit(rewrittenRun.status ?? 1);
// The retail exe is a v2.0 assembly with a mixed-mode SlimDX reference. On a
// host with only the 4.x runtime it needs both the forward and the legacy
// activation policy to load the v4 observer.
writeFileSync(resolve(assets, 'THSSS.verify.exe.config'), '<?xml version="1.0" encoding="utf-8"?>\n<configuration>\n  <startup useLegacyV2RuntimeActivationPolicy="true">\n    <supportedRuntime version="v4.0" sku=".NETFramework,Version=v4.0" />\n  </startup>\n</configuration>\n');
copyFileSync(observeDll, resolve(assets, 'THSSS.Observe.dll'));
const mathPath = resolve(output, `${fixture.id}.original.math`);
const dirPath = resolve(output, `${fixture.id}.original.dir`);
const settings = {REPLAY: replay, STAGE: stage, OUT: rawPath, RNG: rngPath, MATHTAPE: process.env.THSSS_MATH_TAPE === '1' ? mathPath : '', DIRTAPE: process.env.THSSS_DIR_TAPE === '1' ? dirPath : '', MAX: process.env.THSSS_VERIFY_MAX || '0'};
writeFileSync(resolve(assets, 'THSSS.verify.cfg'), Object.entries(settings).map(([key, value]) => `${key}=${native ? value : winePath(value)}`).join('\n') + '\n');
ensureWindowed(resolve(assets, 'Setting.INI'));

const env = native ? nativeEnv(settings) : protonEnv(settings);
const command = native ? [rewritten] : [proton(), 'run', rewritten];
const child = spawn(command[0], command.slice(1), {cwd: assets, env, stdio: ['ignore', 'inherit', 'inherit']});
const timer = setTimeout(() => child.kill(native ? 'SIGTERM' : 'SIGTERM'), Number(process.env.THSSS_VERIFY_TIMEOUT_MS || 180000));
const code = await new Promise(accept => child.on('exit', accept));
clearTimeout(timer);
const identity = comparisonIdentity({assets, replay, executable: retail});
const summary = await writeTraceFromRaw(rawPath, tracePath, {
  identity,
  provider: native ? 'thsss/retail-native-inject' : 'thsss/retail-proton-inject',
  provenance: {injector: 'THSSS.Observe', rewrite: 'MainProcess.UpdateData'},
});
if (!summary.ticks || !summary.reason) {
  console.error('original capture incomplete', summary, {code});
  process.exit(code || 1);
}
console.log(`${fixture.id}.original ${summary.ticks} ticks ${summary.reason}`);
if (!summary.complete) process.exit(summary.reason === 'frame-budget' ? 0 : (code || 2));

function nativeEnv(settings) {
  return {
    ...process.env,
    THSSS_VERIFY_REPLAY: settings.REPLAY,
    THSSS_VERIFY_STAGE: settings.STAGE,
    THSSS_VERIFY_OUT: settings.OUT,
    THSSS_VERIFY_RNG: settings.RNG,
    THSSS_VERIFY_MAX: settings.MAX,
    THSSS_VERIFY_MATHTAPE: settings.MATHTAPE,
    THSSS_VERIFY_DIRTAPE: settings.DIRTAPE,
  };
}

function proton() {
  return process.env.THSSS_PROTON || '/usr/share/steam/compatibilitytools.d/proton-cachyos-slr/proton';
}

function protonEnv(settings) {
  return {
    ...process.env,
    STEAM_COMPAT_CLIENT_INSTALL_PATH: process.env.STEAM_COMPAT_CLIENT_INSTALL_PATH || `${process.env.HOME}/.local/share/Steam`,
    STEAM_COMPAT_DATA_PATH: process.env.STEAM_COMPAT_DATA_PATH || `${process.env.HOME}/.local/share/Steam/steamapps/compatdata/thsss-local`,
    LANG: 'zh_CN.UTF-8',
    LC_ALL: 'zh_CN.UTF-8',
    LOCPATH: process.env.LOCPATH || `${process.env.HOME}/.local/lib/locale`,
    DISPLAY: process.env.DISPLAY || ':0',
    WINEDLLOVERRIDES: 'd3dx9_43=n;d3dcompiler_43=n;xaudio2_7=n',
    THSSS_VERIFY_REPLAY: winePath(settings.REPLAY),
    THSSS_VERIFY_STAGE: settings.STAGE,
    THSSS_VERIFY_OUT: winePath(settings.OUT),
    THSSS_VERIFY_RNG: winePath(settings.RNG),
    THSSS_VERIFY_MAX: settings.MAX,
    THSSS_VERIFY_MATHTAPE: settings.MATHTAPE,
    THSSS_VERIFY_DIRTAPE: settings.DIRTAPE,
  };
}

function buildObserver(output) {
  const sources = [resolve(here, 'observe/VerifySnapshot.cs'), resolve(here, 'observe/VerifyHost.cs'), resolve(here, 'observe/MathTape.cs'), resolve(here, 'observe/DirTape.cs')];
  if (native) {
    const framework = resolve(process.env.WINDIR || 'C:\\Windows', 'Microsoft.NET/Framework/v4.0.30319');
    const run = spawnSync(resolve(framework, 'csc.exe'), ['/nologo', '/t:library', '/define:THSSS_OBSERVE', '/r:System.Drawing.dll', `/out:${output}`, ...sources], {stdio: 'inherit'});
    return run.status ?? 1;
  }
  const run = spawnSync(proton(), ['run', 'C:\\windows\\Microsoft.NET\\Framework\\v4.0.30319\\csc.exe', '/nologo', '/t:library', '/define:THSSS_OBSERVE', '/r:System.Drawing.dll', `/out:${winePath(output)}`, ...sources.map(winePath)], {env: protonEnv({REPLAY: '', STAGE: '', OUT: '', RNG: '', MAX: '0'}), stdio: 'inherit'});
  return run.status ?? 1;
}

function winePath(path) {
  return 'Z:' + path.replaceAll('/', '\\');
}

function ensureWindowed(path) {
  let text = '';
  try { text = readFileSync(path).toString('latin1'); } catch { text = ''; }
  if (!text.includes('[DirectX]')) {
    text = `[DirectX]\nFullWindow=0\nAntiAlias=0\nVerticalSync=0\n[Mode]\nPresentInterval=1\nWindowSize=0\n${text}`;
  }
  text = text.replace(/FullWindow=\d+/, 'FullWindow=0').replace(/PresentInterval=\d+/, 'PresentInterval=1');
  if (!text.endsWith('\n')) text += '\n';
  writeFileSync(path, Buffer.from(text, 'latin1'));
}

function options(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 2) out[argv[i].replace(/^--/, '')] = argv[i + 1];
  if (!out.case) throw Error('--case is required');
  return out;
}
