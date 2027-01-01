#pragma once
int main() {
    constexpr double period = 1000. / 60.;
    enum Mode { Present, Unlimited, Timed, SkipOne };
    for (auto mode : {Present, Unlimited, Timed, SkipOne}) {
        const bool skip = mode == SkipOne;
        auto reset = [&] {
            sdl_loop_stop();
            pe::window_state = {};
            pe::window_state.flags = mode == Unlimited ? 4 : 0;
            pe::graphics_state.presentation.PresentationInterval = mode == Timed ? 0 : 1;
            pe::graphics_state.configuration.frame_skip = skip;
            samples = updates = draws = audio_ms = 0;
            sdl_loop_start();
        };
        auto step = [&](double time, int expected, double cost = 0.) {
            const int before = updates;
            wall_ms = std::max(wall_ms, time);
            preparation_ms = cost;
#ifdef TH20_NATIVE_HOST
            assert(th20_display_frame(time) == 0);
#else
            assert(callback(time, argument));
#endif
            assert(samples == before + expected);
            assert(updates == samples);
            assert(draws == updates / (skip ? 2 : 1));
        };
        reset();
#ifdef TH20_NATIVE_HOST
        // SDL has already waited for this tick, even on a slightly early sample.
        step(0., 1);
        step(16., 1);
        step(116., 1);
        sdl_loop_pause(1);
        step(116., 0);
        sdl_loop_pause(0);
        step(900., 1);
#else
        step(0., 0);
        step(period, 1, 35.);
        step(period, 0);
        step(2 * period, 1);
        step(2 * period + 100., 1);
        step(2 * period + 100., 0);
        step(3 * period + 100., 1);
        step(period, 0);
        step(3 * period + 100., 0);
        assert(audio_ms >= 149 && audio_ms <= 150);
        step(4 * period + 100., 1);
        sdl_loop_pause(1);
        step(800., 0);
        sdl_loop_pause(0);
        step(900., 0);
        step(900. + period, 1);
        for (bool round : {false, true}) {
            reset();
            step(0., 0);
            for (int n = 1; n <= 60; ++n) {
                const double stamp = round ? std::round(n * period) : std::floor(n * period);
                step(stamp, 1);
                step(stamp, 0);
            }
        }
#endif
    }
}
