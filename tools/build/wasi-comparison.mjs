import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readdirSync, readFileSync, renameSync, rmSync, writeFileSync} from 'node:fs';
import {dirname, relative, resolve} from 'node:path';
import {createObjectCompiler} from './object-compiler.mjs';

const clang = process.platform === 'win32' ? 'clang++.exe' : 'clang++';

export async function buildComparison(entry, {
  game, wasm, report, bin, compiler, flagsFor = () => ({}), reportSharedHeaders = false,
  web = resolve(dirname(entry), '../..'), workspace = dirname(web),
  fixture = resolve(web, 'tests/cpp/core-exports.cpp'),
}) {
  const out = dirname(wasm);
  const staging = resolve(out, 'game-core-test.tmp.wasm');
  rmSync(staging, {force: true});
  const sdk = process.env.WASI_SDK_ROOT;
  const directory = bin || (sdk && resolve(sdk, 'bin'));
  const command = compiler || (directory && resolve(directory, clang));
  if (!command) throw new Error('Set WASI_SDK_ROOT to the WASI SDK directory');
  const compilerVersion = execFileSync(command, ['--version'], {cwd: web, windowsHide: true, encoding: 'utf8'}).trim();
  const commonRoot = resolve(process.env.EAGLER_COMMON_ROOT ?? resolve(import.meta.dirname, '../../common'));
  const include = resolve(commonRoot, 'include');
  const {compile = [], link = []} = flagsFor(dirname(command));
  const compileFlags = [
    ...compile, '--target=wasm32-wasip1', '-std=c++17', '-O2', '-g0', '-ffp-contract=off',
    '-fno-strict-aliasing', '-fno-exceptions', '-fno-rtti', '-I' + include,
  ];
  const flags = [
    ...compileFlags, ...link, '-mexec-model=reactor', '-Wl,--no-entry', '-Wl,-z,stack-size=1048576',
    '-Wl,--export-memory', '-Wl,--strip-all',
  ];
  const sources = readdirSync(resolve(web, 'cpp/game')).filter(file => file.endsWith('.cpp')).sort()
    .map(file => 'cpp/game/' + file);
  sources.push(relative(web, fixture).replaceAll('\\', '/'));
  const build = createObjectCompiler({
    workspace, cwd: web, command: [command], objects: resolve(out, 'objects'), sources, headers: [],
    commonRoot, inputs: [entry, import.meta.filename], responseDirectory: out,
  });
  const jobs = Math.max(1, Math.min(16, Number.parseInt(process.env.TH_BUILD_JOBS, 10) || 4));
  const objects = await build.compileAll(sources, compileFlags, jobs);
  try {
    const inputs = await build.link([...flags, ...objects, '-o', staging]);
    const sourceHashes = {}, headers = [], sharedHeaders = {};
    for (const [name, hash] of Object.entries(inputs)) {
      const path = resolve(workspace, name);
      const file = relative(web, path).replaceAll('\\', '/');
      sourceHashes[file] = hash;
      if (file.endsWith('.mjs') || sources.includes(file)) continue;
      headers.push(file);
      if (reportSharedHeaders) {
        const shared = relative(include, path).replaceAll('\\', '/');
        if (shared.startsWith('eagler/')) sharedHeaders[shared.replace(/^eagler\/(?:thprac\/)?/, '')] = hash;
      }
    }
    const bytes = readFileSync(staging);
    const data = JSON.stringify({
      kind: game + '-original-comparison-fixture', completeGame: false, sources, headers,
      ...(reportSharedHeaders && {sharedHeaders}), flags, compilerVersion,
      bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'),
      sourceHashes, imports: WebAssembly.Module.imports(new WebAssembly.Module(bytes)),
    }, null, 2);
    renameSync(staging, wasm);
    writeFileSync(report, data + '\n');
    console.log(data);
  } catch (error) {
    rmSync(staging, {force: true});
    rmSync(wasm, {force: true});
    rmSync(report, {force: true});
    throw error;
  }
}
