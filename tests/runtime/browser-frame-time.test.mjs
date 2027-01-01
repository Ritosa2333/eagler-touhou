import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import test from 'node:test';
import {runNativeCpp} from '../../launcher/tests/support/native-cpp.mjs';

const repo = resolve(import.meta.dirname, '../..');
for (const game of ['th15', 'th17']) {
  test(game + ' ignores elapsed time already covered before a stale browser callback', async () => {
    // A test starting at FrameCadence::advance(delta) cannot catch a moved
    // time origin. Run the registration and callback, including delta sampling.
    const port = resolve(repo, 'ports', game);
    const host = readFileSync(resolve(port, 'web/cpp/sdl/BrowserRuntime.cpp'), 'utf8');
    const [cadence] = host.match(/\bFrameCadence\s+cadence\b[^;]*;/);
    const [registration] = host.match(/\bemscripten_request_animation_frame_loop\s*\([\s\S]*?\)\s*;(?=\s*#\s*endif)/);
    await runNativeCpp([
      '#define __EMSCRIPTEN__',
      game === 'th15' ? '#define HAS_INTERPOLATION' : '',
      '#include "browser-frame-devices.hpp"',
      'using touhou::sdl::FrameCadence;',
      cadence,
      'int main() {',
      registration,
      '    check_display_times();',
      '}',
    ].join('\n'), {includes: [import.meta.dirname, resolve(repo, 'common/include'), resolve(port, 'portable/sdl')]});
  });
}
