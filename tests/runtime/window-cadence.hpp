void sample(unsigned hz, bool limit, bool replay, unsigned gap) {
    screen.refresh_rate = hz;
    g_GameWindow = {};
    g_WebStartupPhase = 0;
    g_LastPerfCounter = 0;
    g_GameManager.replay = g_GameManager.isInReplay = replay;
    locked = limit;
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

void runCases();

int main() {
#ifdef EAGLER_CALLBACK_HOST
    eagler::io::callbackLaunch.noVsync = true;
    ConfigurePresentationSwap();
    eagler::io::callbackLaunch.noVsync = false;
#endif
    ConfigurePresentationSwap();
    for (int value : intervals) std::printf("%d ", value);
    std::puts("");
#ifdef TEST_WEB
    g_WebStartupPhase = 1;
    g_GameWindow.Render();
#endif
    runCases();
    std::printf("%u %u\n", firstFrames, firstSwap);
}
