import {execFileSync} from 'node:child_process';
import {readFileSync, rmSync} from 'node:fs';

// Keep the partial file between attempts. curl's built-in retry truncates it.
export function downloadRuntimeInput(url, output, {maxBytes = 64 * 1024 * 1024, timeout = 300, attempts = 6} = {}) {
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      execFileSync('curl', ['-fsSL', '--header', 'Accept-Encoding: identity', '--proto-redir', '=https',
        '--connect-timeout', '10', '--max-time', String(timeout), '--max-filesize', String(maxBytes),
        '--continue-at', '-', '--output', output, String(url)]);
      return readFileSync(output);
    } catch (error) {
      if (attempt + 1 === attempts || !Number.isInteger(error.status)) throw error;
      // A server that ignores Range needs a fresh download, never an append.
      if (error.status === 33) rmSync(output, {force:true});
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,Math.min(4000,250*2**attempt));
    }
  }
}
