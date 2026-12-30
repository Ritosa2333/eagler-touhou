import assert from 'node:assert/strict';

// Build the production browser callback. Substitute the endpoints so that a
// batch reserved once and a batch actually sent to the game are distinguishable.
export function ordinaryClockCase(host) {
  function definition(signature) {
    const start = host.indexOf(signature);
    const end = host.indexOf('\n}', start);
    assert.ok(start >= 0 && end > start, 'Missing TH09 host function ' + signature);
    return host.slice(start, end + 2);
  }
  return `
#include <cassert>
#include <algorithm>
#include <cmath>
#include <cstdint>
#define __EMSCRIPTEN__ 1
#include <eagler/presentation/FrameCadence.hpp>
#include "multiplayer/FrameSchedule.hpp"
#define TH09_PERF_SCOPE(name, type)
#define TH09_PERF_STOP(name)

namespace th09 {
using u32 = std::uint32_t;
multiplayer::FrameSchedule cadence;
multiplayer::PresentationWatchdog presentation_watchdog;
struct { void Cancel() {} } recovery_schedule;
bool running = true, suspended, spectator_mode, room_preview, rollback_active, rollback_budget_yield;
u32 loop_epoch = 1;
double previous_frame = -1;
double now_ms() { return 0.; }
struct { bool active = false; } network;
struct {
    double PacedElapsedMs(double elapsed) { return elapsed; }
    double IntervalScale() { return 1.; }
} rollback;
unsigned steps, draws, idleDisplays, pumps;
struct Session { bool is_replay = false; } session;
struct {
    Session* session = &th09::session;
    bool in_title = false, motionEnabled = false;
    double motionBase = -1.;
    struct { bool ready() { return false; } } motionCapture;
    struct { void pump() { ++pumps; } void suspend(bool) {} } audio;
    void clock_pause(bool) {}
    void reset_motion() {}
    void invalidate_motion() {}
    void observe_refresh(double) {}
} app, *probe = &app;
void clear_inputs() {}
void queue_rollback_recovery() {}
void th09_browser_frame(int ok, double) { assert(ok); }
void present_extrapolated(double, double) { ++idleDisplays; }
u32 th09_game_tick(u32 render) { ++steps; draws += render; return 1; }
u32 spectator_tick(u32, u32 ticks) { steps += ticks; return 1; }

${definition('void th09_loop_pause(')}
${host.includes('static unsigned scheduled_ticks(') ? definition('static unsigned scheduled_ticks(') : ''}
${definition('static bool run_frame(')}

unsigned wake(double ms) {
    const auto before = steps;
    assert(run_frame(ms, loop_epoch, true));
    return steps - before;
}
void check() {
    constexpr double tick = 1000. / 60.;
    for (bool smooth : {false, true}) {
        probe->motionEnabled = smooth;
        th09_loop_pause(0);
        assert(wake(0) == 0);
        draws = idleDisplays = pumps = 0;
        assert(wake(100) == 1);
        assert(wake(100) == 0);
        assert(wake(100 + tick) == 1);
        assert(draws == 2 && pumps == 3 && idleDisplays == unsigned(smooth));

        assert(wake(100 + 1.5 * tick) == 0);
        th09_loop_pause(1);
        th09_loop_pause(0);
        assert(wake(10000) == 0 && wake(10000 + tick / 2) == 0);
        th09_loop_pause(1);
        assert(wake(20000) == 0);
        th09_loop_pause(0);
        assert(wake(30000) == 0 && wake(30000 + tick / 2) == 0);
        assert(wake(30000 + tick) == 1);

        for (unsigned hz : {60u, 120u, 144u}) {
            th09_loop_pause(0);
            assert(wake(0) == 0);
            eagler::presentation::FrameCadence reference;
            const auto before = steps;
            for (unsigned i = 1; i <= hz; ++i)
                assert(wake(i * 1000. / hz) == reference.advance(1. / hz));
            assert(steps - before == 60);
        }
    }

    // An early local menu tick can hand off to a batch clock in the same callback.
    // Neither the early-tick credit nor the single-step cap belongs to that clock.
    for (auto mode : {&room_preview, &spectator_mode, &network.active, &session.is_replay}) {
        th09_loop_pause(0);
        probe->in_title = true;
        assert(wake(0) == 0 && wake(15) == 1);
        *mode = true;
        probe->in_title = mode != &session.is_replay;
        assert(wake(15) == 0);
        assert(wake(115) == 4 && wake(115) == 2);
        *mode = false;
    }
}
}
int main() { th09::check(); }
`;
}
