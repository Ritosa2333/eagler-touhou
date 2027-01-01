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

// Multiplayer budgets can spend several ticks or retry a pending one.
// Probe the elapsed seconds offered by the actual host before either policy.
for (const game of ['th15-mp', 'th17-mp']) {
  test(game + ' does not credit a second interval after a stale display callback', async () => {
    const host = readFileSync(resolve(repo, 'ports', game, 'web/cpp/sdl/BrowserRuntime.cpp'), 'utf8');
    const entry = game === 'th15-mp' ? 'emscripten_request_animation_frame_loop(' : 'bool run_paced_frame(';
    const [sample] = host.slice(host.indexOf(entry)).match(/const double begin\b[^{}]*?(?=\s*if\s*\(suspended)/);
    await runNativeCpp([
      '#include <cassert>',
      '#include <eagler/presentation/FrameDeadline.hpp>',
      'double previous_frame = -1;',
      'double emscripten_get_now() { return 0; }',
      'double runtime_milliseconds() { return 0; }',
      'double elapsed(double time) {',
      sample,
      '    return delta;',
      '}',
      'int main() {',
      '    assert(elapsed(40000) == 0);',
      '    assert(elapsed(40017) == .017);',
      '    const double stale = elapsed(39997);',
      '    assert(elapsed(40017) == 0);',
      '    assert(stale == 0);',
      '    assert(elapsed(40034) == .017);',
      '    assert(elapsed(40084) == .050);',
      '    previous_frame = -1;',
      '    assert(elapsed(20000) == 0);',
      '    assert(elapsed(20017) == .017);',
      '}',
    ].join('\n'), {includes: [resolve(repo, 'common/include')]});
  });
}
