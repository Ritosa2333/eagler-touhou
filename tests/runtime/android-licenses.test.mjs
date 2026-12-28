import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import test from 'node:test';

test('Android packaging checks declared license sources against the APK', () => {
    const suite = fileURLToPath(new URL('./android-licenses.py', import.meta.url));
    execFileSync(process.platform === 'win32' ? 'python' : 'python3', ['-B', suite], {stdio: 'inherit'});
});
