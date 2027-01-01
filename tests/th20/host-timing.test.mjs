import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import test from 'node:test';
import {runNativeCpp} from '../../launcher/tests/support/native-cpp.mjs';

const root = resolve(import.meta.dirname, '../..');
const port = resolve(root, 'ports/th20');
// Compile the callback and recovered schedulers together. The fixture supplies
// the device and dispatch endpoints without requiring a 32-bit Windows ABI.
const source = path => readFileSync(resolve(port, path), 'utf8')
    .replace(/^#include (?:"(?:.*\/)?(?:program_entry|unrecovered_dependencies|Audio|Time)\.hpp"|<(?:SDL3|emscripten).*>)\s*$/gm, '');
const schedule = source('src/program_entry/frame_schedulers.cpp');
const host = source('web/cpp/sdl/ApplicationHost.cpp');

for (const native of [false, true]) {
    test('TH20 ' + (native ? 'SDL deadline' : 'browser callback') + ' consumes input only on an update', async () => {
        await runNativeCpp([
            native ? '#define TH20_NATIVE_HOST' : '#define __EMSCRIPTEN__',
            '#define TH_SDL3',
            '#include "timing-devices.hpp"',
            schedule,
            '#pragma GCC diagnostic ignored "-Wattributes"',
            host,
            '#include "timing-cases.hpp"',
        ].join('\n'), {includes: [import.meta.dirname, resolve(root, 'common/include'), resolve(port, 'portable/sdl')]});
    });
}

test('TH20 standalone software clock still waits for its own deadline', async () => {
    await runNativeCpp(`
#include "timing-devices.hpp"
double sdl_loop_time() { return wall_ms * .001; }
unsigned waits;
void Sleep(unsigned ms) { waits += ms; }
${schedule}
int main() {
    using namespace th20::source::program_entry;
    auto& w = window_state;
    w.next_update_time = .100;
    wall_ms = 98.;
    assert(run_timed_frame(w) == 0 && waits == 1 && !updates);
    wall_ms = 100.;
    assert(run_timed_frame(w) == 0 && waits == 1 && !updates);
    wall_ms = 101.;
    ++samples;
    assert(run_timed_frame(w) == 0 && updates == 1 && draws == 1);
    wall_ms = 95.;
    assert(run_timed_frame(w) == 0 && updates == 1 && draws == 1);
}`, {includes: [import.meta.dirname]});
});
