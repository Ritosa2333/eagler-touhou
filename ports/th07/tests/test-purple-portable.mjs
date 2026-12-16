import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';

const build = process.argv[2];
if (!build) throw new Error('Supply a Linux CMake build directory with TH_ENABLE_THPRAC=ON');
const target = 'th07-practice-replay';
execFileSync('cmake', ['--build', build, '--target', target], {stdio: 'inherit'});
execFileSync(resolve(build, target), [], {stdio: 'inherit'});
