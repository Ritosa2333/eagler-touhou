#pragma once
#include "harness/test_paths.hpp"
#include "sdl/BrowserRuntime.cpp"

using namespace th13;
using namespace th13::sdl;

bool th13_desktop_event(const SDL_Event&) { return false; }
void th13_desktop_request_replay() {}
bool th13_desktop_timing() { return false; }
void th13_desktop_record(FrameSection, std::uint64_t) {}
void th13_browser_work_frame(double, double, double, int, int, int, unsigned, unsigned, unsigned, unsigned, unsigned,
                             double, int) {}

static unsigned checks = 0;
static void check(bool ok, const char* name) {
    ++checks;
    if (!ok) {
        std::fprintf(stderr, "FAIL %s: %s\n", name, last_error.c_str());
        std::exit(EXIT_FAILURE);
    }
}

struct State {
    u64 world = 0, host = 0;
    u32 game_index = 0, visual_index = 0;
    int stage = 0, sim = 0, chapter = 0;
    std::string domains, detail, host_detail;
    bool operator==(const State& b) const {
        return world == b.world && host == b.host && game_index == b.game_index && visual_index == b.visual_index &&
               stage == b.stage && sim == b.sim && chapter == b.chapter;
    }
};
static State state() {
    multiplayer::WorldState world;
    State s;
    if (!app->run) {
        check(false, "state requires live world");
        return s;
    }
    const bool captured = world.capture(app->run->battle, app->visual, nullptr, app->run->presentation.get(),
                                        app->run.get(), app->run_transition.handle());
    check(captured, "complete world capture");
    if (!captured) return s;
    s.world = world.digest();
    s.host = app->digest_multiplayer_host();
    s.game_index = app->game_random.index();
    s.visual_index = app->visual.index();
    s.stage = app->progress.stage;
    s.sim = app->run->battle.sim.frame;
    s.chapter = app->progress.chapter_frame;
    char domain[4096]{};
    world.digest_domains(domain, sizeof domain);
    s.domains = domain;
    s.detail = world.diagnostic_detail();
    multiplayer::HostState host;
    app->capture_multiplayer_host_state(host);
    s.host_detail = multiplayer::WorldState::diagnostic_host_detail(host);
    return s;
}
static void compare(const State& actual, const State& expected, const char* name) {
    const bool ok = actual == expected;
    if (!ok) {
        printf("DIFF name=%s world=%llx/%llx host=%llx/%llx gi=%u/%u vi=%u/%u stage=%d/%d sim=%d/%d chapter=%d/%d\n",
               name, (unsigned long long)actual.world, (unsigned long long)expected.world,
               (unsigned long long)actual.host, (unsigned long long)expected.host, actual.game_index,
               expected.game_index, actual.visual_index, expected.visual_index, actual.stage, expected.stage,
               actual.sim, expected.sim, actual.chapter, expected.chapter);
        printf("ACTUAL_DOMAINS %s\nEXPECTED_DOMAINS %s\nACTUAL_DETAIL %s\nEXPECTED_DETAIL %s\nACTUAL_HOST "
               "%s\nEXPECTED_HOST %s\n",
               actual.domains.c_str(), expected.domains.c_str(), actual.detail.c_str(), expected.detail.c_str(),
               actual.host_detail.c_str(), expected.host_detail.c_str());
    }
    check(ok, name);
}
