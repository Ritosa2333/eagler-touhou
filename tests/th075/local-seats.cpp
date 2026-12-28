// Linked only into the ordinary developer harness. Exercise the same input
// sample as th075_tick without initializing textures, audio or the game loop.
#include "../../ports/th075/web/cpp/sdl/Application.hpp"
#include <emscripten.h>

namespace th075::sdl {
extern std::unique_ptr<Application> app;
BattleSystemInput sample();
}

extern "C" EMSCRIPTEN_KEEPALIVE unsigned th075_probe_local_seats(
    unsigned active, const void* config, unsigned size) {
    using namespace th075::sdl;
    if (!app) app = std::make_unique<Application>();
    if (config && !app->settings.load(config, size)) return 0x10000;
    app->selection.activePlayer = active;
    const auto input = sample();
    return input.players[0].held() | (unsigned(input.players[1].held()) << 8);
}
