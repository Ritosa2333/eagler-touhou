#include <cassert>

#ifndef TEST_WEB
void checkRefreshBudget() {
    using namespace eagler::presentation;
    for (float rate : {0.f, 29.f, 1001.f, std::numeric_limits<float>::quiet_NaN()}) {
        screen.refresh_rate = rate;
        assert(DisplayRefreshHz(g_GameWindow.window) == 60.);
    }
    screen.refresh_rate = 120;
    now = frequency;
    delay = 0;
    WaitForDisplayRefresh(g_GameWindow.window, SDL_GetTicksNS() - 2'000'000);
    assert(delay == 6'333'333);
    delay = 0;
    WaitForDisplayRefresh(g_GameWindow.window, SDL_GetTicksNS() - 10'000'000);
    assert(delay == 0);
}
#endif

void sample(unsigned hz, bool limit, bool replay, unsigned gap) {
    screen.refresh_rate = hz;
    // All refresh-rate samples use the window that already showed the logo.
    g_GameWindow.lastPerformanceCounter = 0;
    g_GameWindow.accumulator = 0;
    g_WebStartupPhase = 0;
    g_LastPerfCounter = 0;
    g_GameManager.replay = g_GameManager.isInReplay = replay;
    eagler::io::callbackLaunch.limit60 = limit;
    now = 1;
    g_GameWindow.Render();
    count = {};
    unsigned maxTicks = 0, stallTicks = 0, paced = 0;
    for (unsigned frame = 1; frame <= 10 * hz; ++frame) {
        const bool stalled = gap && frame == 5 * hz;
        now += stalled ? frequency * gap / 1000 : frequency / hz;
        const auto start = count.steps;
        delay = 0;
        if (g_GameWindow.Render() != RENDER_RESULT_KEEP_RUNNING) std::exit(1);
        maxTicks = std::max(maxTicks, count.steps - start);
        if (stalled) stallTicks = count.steps - start;
        paced += delay == static_cast<u64>(1e9 / hz);
    }
    std::printf("%u %u %u %u %u %u %u %u\n", count.steps, count.swaps, count.draws, maxTicks, stallTicks, count.interpolated, count.audio, paced);
}

#ifdef TH_ENABLE_NETPLAY
void sampleRoom(bool spectator) {
    screen.refresh_rate = 120;
    g_GameWindow = {};
    count = {};
    g_LastPerfCounter = 0;
    eagler::io::callbackLaunch.limit60 = true;
    Netplay::Room::attempts = 0;
    Netplay::Room::spectator = spectator;
    Netplay::Room::stalled = !spectator;
    now = 1;
    const auto advance = [](u64 elapsed) {
        now += elapsed;
        delay = 0;
        if (g_GameWindow.Render() != RENDER_RESULT_KEEP_RUNNING || !delay || count.interpolated) std::exit(1);
        if (count.roomTicks != Netplay::Room::attempts) std::exit(1);
        std::printf("%u %u %u %u %u\n", Netplay::Room::attempts, count.steps, count.swaps, count.audio, count.sounds);
    };
    advance(0);
    advance(spectator ? frequency / 10 : frequency / 60);
    Netplay::Room::stalled = false;
    advance(frequency / 120);
}
#endif

void runCases();

int main() {
#ifndef TEST_WEB
    checkRefreshBudget();
#endif
    ConfigurePresentationSwap();
#ifdef EAGLER_CALLBACK_HOST
    eagler::io::callbackLaunch.noVsync = true;
    ConfigurePresentationSwap();
    eagler::io::callbackLaunch.noVsync = false;
    ConfigurePresentationSwap();
#endif
    for (int value : intervals) std::printf("%d ", value);
    std::puts("");
#ifdef TEST_WEB
    g_WebStartupPhase = 1;
    graphics.acceptSwap = false;
    assert(g_GameWindow.Render() == RENDER_RESULT_KEEP_RUNNING);
    assert(g_WebStartupPhase == 1 && firstFrames == 0 && count.swaps == 0);
    graphics.acceptSwap = true;
    assert(g_GameWindow.Render() == RENDER_RESULT_KEEP_RUNNING);
    assert(g_WebStartupPhase == 2 && firstFrames == 1 && firstSwap == 1);
#endif
    runCases();
    std::printf("%u %u\n", firstFrames, firstSwap);
}
