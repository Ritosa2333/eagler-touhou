#!/usr/bin/env node
import {spawn, spawnSync} from 'node:child_process';
import {copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {captureInputs, here, repo} from './inputs.mjs';
import {resourceRoots} from './identity.mjs';
import {writeTraceFromRaw} from './observation.mjs';

const {fixture, output, assets, retail, replay, identity} = captureInputs();
const stage = String(fixture.stage || 1);
const rawPath = resolve(output, `${fixture.id}.original.raw.jsonl`);
const rngPath = resolve(output, `${fixture.id}.original.rng`);
const tracePath = resolve(output, `${fixture.id}.original.jsonl`);
const work = resolve(output, 'original');
mkdirSync(work, {recursive: true});

// Windows runs the retail binary directly: it is a 32-bit .NET Framework
// application and this machine has that runtime, so the Proton lane is only
// needed for hosts without it.
const native = process.platform === 'win32' && process.env.THSSS_FORCE_PROTON !== '1';

const rewrite = spawnSync('dotnet', [
  'build', resolve(here, 'original/Rewrite/Rewrite.csproj'), '-c', 'Release',
  '--artifacts-path', work, '-o', resolve(work, 'rewrite'), '--nologo', '-v', 'q',
], {cwd: repo, stdio: 'inherit'});
if (rewrite.status !== 0) process.exit(rewrite.status ?? 1);
const rewriteDll = resolve(work, 'rewrite/Rewrite.dll');
const observeDll = resolve(work, 'THSSS.Observe.dll');
const csc = buildObserver(observeDll);
if (csc !== 0) process.exit(csc);
// Only resource folders are shared. Keep the retail run's INI, saves and binary in its own directory.
const run = mkdtempSync(resolve(work, 'retail-'));
process.on('exit', () => rmSync(run, {recursive: true, force: true}));
for (const root of resourceRoots) {
  symlinkSync(resolve(assets, root), resolve(run, root), process.platform === 'win32' ? 'junction' : 'dir');
}
for (const entry of readdirSync(assets, {withFileTypes: true})) {
  if (entry.isFile() && /^(?!THSSS\.Observe\.dll$).+\.(dll|ini|dat)$/i.test(entry.name)) {
    copyFileSync(resolve(assets, entry.name), resolve(run, entry.name));
  }
}
mkdirSync(resolve(run, 'Replay'));
const rewritten = resolve(run, 'THSSS.verify.exe');
const rewrittenRun = spawnSync('dotnet', [rewriteDll, retail, observeDll, rewritten], {stdio: 'inherit'});
if (rewrittenRun.status !== 0) process.exit(rewrittenRun.status ?? 1);
copyFileSync(rewritten + '.tokens.txt', resolve(work, 'THSSS.verify.exe.tokens.txt'));
// The retail exe is a v2.0 assembly with a mixed-mode SlimDX reference. On a
// host with only the 4.x runtime it needs both the forward and the legacy
// activation policy to load the v4 observer.
writeFileSync(resolve(run, 'THSSS.verify.exe.config'), '<?xml version="1.0" encoding="utf-8"?>\n<configuration>\n  <startup useLegacyV2RuntimeActivationPolicy="true">\n    <supportedRuntime version="v4.0" sku=".NETFramework,Version=v4.0" />\n  </startup>\n</configuration>\n');
copyFileSync(observeDll, resolve(run, 'THSSS.Observe.dll'));
const mathPath = resolve(output, `${fixture.id}.original.math`);
const dirPath = resolve(output, `${fixture.id}.original.dir`);
const settings = {REPLAY: replay, STAGE: stage, OUT: rawPath, RNG: rngPath, MATHTAPE: process.env.THSSS_MATH_TAPE === '1' ? mathPath : '', DIRTAPE: process.env.THSSS_DIR_TAPE === '1' ? dirPath : '', MAX: process.env.THSSS_VERIFY_MAX || '0'};
writeFileSync(resolve(run, 'THSSS.verify.cfg'), Object.entries(settings).map(([key, value]) => `${key}=${native ? value : winePath(value)}`).join('\n') + '\n');
ensureWindowed(resolve(run, 'Setting.INI'));

const env = native ? nativeEnv(settings) : protonEnv(settings);
const command = native ? [rewritten] : [proton(), 'run', rewritten];
const child = spawn(command[0], command.slice(1), {cwd: run, env, stdio: ['ignore', 'inherit', 'inherit']});
const timer = setTimeout(() => child.kill('SIGTERM'), Number(process.env.THSSS_VERIFY_TIMEOUT_MS || 180000));
const code = await new Promise(accept => child.on('exit', accept));
clearTimeout(timer);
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
