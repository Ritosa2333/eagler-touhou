#include "../../../ports/th20/web/cpp/sdl/ApplicationHost.cpp"

extern "C" {
// A deterministic, stopped-loop entry point for replay/regression runners.
__attribute__((export_name("sdl_loop_tick"))) int sdl_loop_tick(double seconds, std::uint32_t milliseconds) {
    if (running) return -1;
    elapsed += seconds;
    th20::web::audio::advance(milliseconds);
    sdl_native_input();
    return game_tick();
}
}
