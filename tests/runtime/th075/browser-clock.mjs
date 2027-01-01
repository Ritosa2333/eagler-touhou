import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {runNativeCpp} from '../../../launcher/tests/support/native-cpp.mjs';

// Compile both exported callbacks with their real scheduler. The endpoints
// count input, updates and device service independently of the tick budget.
const multiplayer = process.argv.includes('--multiplayer');
const root = resolve(import.meta.dirname, '../../..');
const port = resolve(root, multiplayer ? 'ports/th075-mp' : 'ports/th075');
const host = readFileSync(resolve(port, 'web/cpp/sdl/BrowserRuntime.cpp'), 'utf8');
function callback(name) {
  const start = host.indexOf('EMSCRIPTEN_KEEPALIVE ' + name);
  const end = host.indexOf('EMSCRIPTEN_KEEPALIVE ', start + 1);
  assert.ok(start >= 0 && end > start, 'Missing TH075 callback ' + name);
  return host.slice(start, end);
}

await runNativeCpp(`
#include <cassert>
#include <cstdint>
#define EMSCRIPTEN_KEEPALIVE
#define __EMSCRIPTEN__ 1
#define TH075_MULTIPLAYER ${Number(multiplayer)}
#include "FrameCadence.hpp"

namespace th075::sdl {
touhou::sdl::FrameCadence cadence;
bool suspended = false;
double previous = -1;
unsigned sampled, steps, commits, pumps;
void clear_inputs() {}
unsigned sample() { return ++sampled; }
struct {
    struct {
        struct {
            bool defer = false;
            bool commit() { ++commits; return true; }
        } renderer;
    } graphics;
    struct { void suspend(bool) {} void pump() { ++pumps; } } audio;
    bool room_preview = false;
    void preview_title_tick(unsigned) {}
    bool tick(unsigned key, unsigned) { assert(key == ++steps); return true; }
} game, *app = &game;
#if TH075_MULTIPLAYER
double emscripten_get_now() { return 0.; }
namespace multiplayer {
    bool connected = false, waiting = false;
    unsigned networkSteps = 0;
    bool active() { return connected; }
    bool pump(double) { return true; }
    double pace(double dt) { return dt; }
    void update_spectator_audio() {}
    bool spectator_fast_forward() { return false; }
    bool advance_spectator(double) { return false; }
    bool step(double, bool, bool& advanced) {
        if ((advanced = !waiting)) ++networkSteps;
        return true;
    }
}
#endif
}
namespace Netplay::FrameBudget { bool CanStartTick(unsigned, std::uint64_t) { return true; } }
${callback('int th075_tick(')}
${callback('void th075_loop_pause(')}
int main() {
    using namespace th075::sdl;
    const auto wake = [](double time) {
        const auto before = steps;
        assert(th075_tick(time));
        return steps - before;
    };
    const double period = 1000. / 60.;
    assert(wake(0.) == 1);
    assert(wake(100.) == 1);
    assert(wake(100.) == 0);
    assert(wake(100. + period) == 1);
    assert(sampled == 3 && commits == 4 && pumps == 4);
    assert(wake(100. + 1.5 * period) == 0);
    th075_loop_pause(1);
    assert(wake(2000.) == 0 && commits == 5 && pumps == 5);
    th075_loop_pause(0);
    assert(wake(5000.) == 1 && wake(5000. + period / 2.) == 0);
    for (unsigned hz : {60u, 75u, 90u, 120u, 144u, 165u, 240u}) {
        th075_loop_pause(0);
        assert(wake(0.) == 1);
        const auto before = steps;
        for (unsigned i = 1; i <= hz * 10; ++i)
            assert(wake(i * 1000. / hz) <= 1);
        assert(steps - before == 600);
    }
    cadence.reset();
    assert(cadence.advance(0.) == 0 && cadence.advance(-1.) == 0);
#if TH075_MULTIPLAYER
    assert(wake(10015.) == 1);
    multiplayer::connected = true;
    assert(wake(10015. + period) == 0 && multiplayer::networkSteps == 1);
    multiplayer::waiting = true;
    assert(wake(10115. + period) == 0 && multiplayer::networkSteps == 1);
    multiplayer::waiting = false;
    assert(wake(10115. + period) == 0 && multiplayer::networkSteps == 5);
    assert(wake(10115. + period) == 0 && multiplayer::networkSteps == 7);
#endif
}`, {includes: [resolve(port, 'portable/sdl'), resolve(root, 'common/include')]});
