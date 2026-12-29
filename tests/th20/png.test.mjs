import {execFileSync} from 'node:child_process';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';

test('TH20 screenshots encode both rows directly, preserve alpha and reject overflowing dimensions', () => {
    const dir = mkdtempSync(join(tmpdir(), 'th20-png-'));
    const cwd = fileURLToPath(new URL('.', import.meta.url));
    try {
        const output = join(dir, process.platform === 'win32' ? 'png.exe' : 'png');
        execFileSync(process.env.CXX || 'c++', ['-std=c++17', 'png.cpp',
            '../../ports/th20/web/cpp/platform/PngWriter.cpp', '-lz', '-o', output], {cwd});
        execFileSync(output, {cwd:dir});
    } finally {
        rmSync(dir, {force:true, recursive:true});
    }
});
