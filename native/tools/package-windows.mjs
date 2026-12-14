import {execFileSync} from 'node:child_process';
import {cp, lstat, mkdir, mkdtemp, open, readFile, realpath, rename, rm, stat} from 'node:fs/promises';
import {dirname, isAbsolute, join, relative, resolve, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {packageNativeRuntimes} from '../../launcher/lib/native-runtime-release.mjs';

async function windowsTarget(file) {
  const handle = await open(file, 'r');
  try {
    const header = Buffer.alloc(64);
    await handle.read(header, 0, header.length, 0);
    if (header.readUInt16LE() === 0x5a4d) {
      const pe = Buffer.alloc(6);
      await handle.read(pe, 0, pe.length, header.readUInt32LE(60));
      if (pe.readUInt32LE() === 0x4550) {
        const target = new Map([[0x8664, 'windows-x64'], [0xaa64, 'windows-arm64']]).get(pe.readUInt16LE(4));
        if (target) return target;
      }
    }
    throw new Error('Unsupported Windows executable: ' + file);
  } finally {
    await handle.close();
  }
}

async function requireAbsent(path) {
  try { await lstat(path); } catch (error) {
    if (error.code === 'ENOENT') return;
    throw error;
  }
  throw new Error('Expected an unused path: ' + path);
}

export async function packageWindows(release, destination, inputs) {
  if (!release || !destination || !inputs.length)
    throw new Error('Usage: node tools/package-windows.mjs RELEASE NEW_OUTPUT PRODUCT=BUILD_DIR ...');
  release = await realpath(release);
  await requireAbsent(join(release, 'native-runtime'));
  const target = await windowsTarget(join(release, 'touhouonline.exe'));
  await stat(join(release, 'data/app.so'));
  const catalog = JSON.parse(await readFile(join(release, 'data/flutter_assets/assets/game_catalog.json'), 'utf8'));
  const profiles = catalog.flatMap(game => Object.values(game.settings?.nativeLaunch ?? {}));
  const products = new Map();
  for (const arg of inputs) {
    const split = arg.indexOf('=');
    const product = arg.slice(0, split);
    const profile = profiles.find(item => item?.product === product);
    if (split < 1 || !arg.slice(split + 1) || !profile || !/^th\d+(mp)?$/.test(product) ||
        !/^th\d+(-mp)?$/.test(profile.target) || products.has(product))
      throw new Error('Invalid or duplicate Windows runtime: ' + arg);
    const build = await realpath(arg.slice(split + 1));
    const cache = await readFile(join(build, 'CMakeCache.txt'), 'utf8');
    if (!/^CMAKE_BUILD_TYPE:STRING=Release\r?$/m.test(cache) &&
        !/^CMAKE_CONFIGURATION_TYPES:STRING=.*\bRelease\b/m.test(cache))
      throw new Error('Expected a Release build: ' + build);
    products.set(product, {build, entry:profile.target});
  }
  destination = resolve(destination);
  await requireAbsent(destination);
  const parent = dirname(destination);
  await mkdir(parent, {recursive:true});
  const path = relative(release, await realpath(parent));
  if (path !== '..' && !path.startsWith('..' + sep) && !isAbsolute(path))
    throw new Error('Output must be outside the Flutter release');
  const staging = await mkdtemp(join(parent, '.windows-'));
  try {
    const bundle = join(staging, 'bundle');
    await cp(release, bundle, {recursive:true, filter:async file => {
      if ((await lstat(file)).isSymbolicLink()) throw new Error('Link in Flutter release: ' + file);
      return true;
    }});
    const runtimes = join(bundle, 'native-runtime');
    await mkdir(runtimes);
    for (const [product, {build, entry}] of products) {
      const mp = product.endsWith('mp');
      const output = join(runtimes, product);
      const root = mp ? join(staging, product) : output;
      const options = {stdio:'inherit', windowsHide:true};
      execFileSync('cmake', ['--install', build, '--config', 'Release', '--component', 'NativeRuntime', '--prefix', root], options);
      const executable = 'bin/' + entry + '.exe';
      if (await windowsTarget(join(root, executable)) !== target)
        throw new Error('Launcher and game architecture differ: ' + product);
      if (mp) {
        const receipt = JSON.parse(await readFile(join(root, 'native-build.json'), 'utf8'));
        const installManifest = join(build, 'install_manifest_NativeRuntime.txt');
        const [prepared] = await packageNativeRuntimes({product, sources:{native:receipt},
          packages:[{root, target, entry:executable, installManifest}]}, join(staging, 'prepared'));
        await rename(prepared.root, output);
      }
    }
    await requireAbsent(destination);
    await rename(bundle, destination);
  } finally {
    await rm(staging, {recursive:true, force:true});
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  await packageWindows(process.argv[2], process.argv[3], process.argv.slice(4));
