import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const filename = (value) => (value instanceof URL ? fileURLToPath(value) : value);

export function compileNative(sources, output, { includes = [], cwd, flags = [] } = {}) {
  const args = ['-std=c++20', ...includes.map((dir) => '-I' + filename(dir)), ...flags, ...sources.map(filename)];
  if (output) args.push('-o', filename(output));
  execFileSync(process.env.CXX || 'g++', args, { cwd, windowsHide: true });
}

export function runNativeCpp(sources, { includes, args = [], cwd, flags } = {}) {
  const directory = mkdtempSync(join(tmpdir(), 'th128-native-'));
  try {
    const program = join(directory, process.platform === 'win32' ? 'check.exe' : 'check');
    compileNative(sources, program, { includes, cwd: cwd ?? directory, flags });
    return execFileSync(program, args, { cwd: cwd ?? directory, windowsHide: true });
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}
