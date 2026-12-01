#include "ApplicationState.hpp"
#include "GameKeyboard.hpp"
#include "PhysicalInput.hpp"
#include "../sdl/FrameCadence.hpp"
#include <SDL3/SDL_main.h>
#include <cstdio>
#include <filesystem>
#include <memory>
#include <string_view>

namespace {
using namespace th17;
using namespace th17::sdl;

int run() {
    // ApplicationState owns large gameplay pools. Keep it off the host's main stack.
    auto app = std::make_unique<ApplicationState>();
    std::unique_ptr<char, decltype(&SDL_free)> save(SDL_GetPrefPath("eagler-touhou", "th17"), SDL_free);
    if (!save) {
        std::fprintf(stderr, "Save directory: %s\n", SDL_GetError());
        return 1;
    }
    app->files = FileStore(save.get());
    if (!app->initialize(true)) {
        std::fprintf(stderr, "%s\n", app->failure.c_str());
        return 1;
    }

    for (auto& key : physical_input::keyboard_map) key.native = SDL_GetScancodeFromName(key.sdl);
    SDL_InitSubSystem(SDL_INIT_JOYSTICK);
    std::unique_ptr<SDL_Joystick, decltype(&SDL_CloseJoystick)> joystick(nullptr, SDL_CloseJoystick);
    GameInput input;
    touhou::sdl::FrameCadence cadence;
    auto previous = SDL_GetTicksNS();
    bool lost_focus = false;
    while (!app->exiting) {
        SDL_Event event;
        while (SDL_PollEvent(&event)) {
            if (event.type == SDL_EVENT_QUIT) return app->shutdown() ? 0 : 1;
            if (event.type == SDL_EVENT_WINDOW_FOCUS_LOST) {
                SDL_ResetKeyboard();
                input = {};
                lost_focus = true;
            }
            if (event.type == SDL_EVENT_JOYSTICK_ADDED && !joystick)
                joystick.reset(SDL_OpenJoystick(event.jdevice.which));
            if (event.type == SDL_EVENT_JOYSTICK_REMOVED && joystick &&
                event.jdevice.which == SDL_GetJoystickID(joystick.get())) joystick.reset();
        }
        const auto now = SDL_GetTicksNS();
        const auto ticks = cadence.advance(double(now - previous) / 1e9);
        previous = now;
        if (!ticks) {
            SDL_Delay(1);
            continue;
        }
        for (unsigned tick = 0; tick < ticks && !app->exiting; ++tick) {
            bool keys[256]{};
            physical_input::sample_keyboard(keys, false);
            app->keyboard_state.format = 2;
            for (unsigned i = 0; i < 256; ++i) app->keyboard_state.keys[i] = keys[i] ? 128 : 0;
            const u32 pad = physical_input::sample_controller(joystick.get(), app->controller, app->controller_buttons);
            input.update(keyboard_keys(keys) | pad);
            if (!app->step(input.held, input.pressed, input.repeated, 60, lost_focus)) {
                std::fprintf(stderr, "%s\n", app->failure.c_str());
                return 1;
            }
            lost_focus = false;
        }
        app->graphics.backend.commit();
        app->audio_device.pump();
    }
    return 0;
}
}

int main(int argc, char** argv) {
    if (argc > 2 || (argc == 2 && std::string_view(argv[1]) == "--help")) {
        std::puts("Usage: touhou17 [DATA_DIRECTORY]\n"
                  "Data directory: th17.dat (or assets/), msgothic.ttc, fonts/cp932.bin, optional music/.");
        return argc > 2 ? 1 : 0;
    }
    if (argc == 2) {
        std::error_code error;
        std::filesystem::current_path(std::filesystem::u8path(argv[1]), error);
        if (error) {
            std::fprintf(stderr, "Data directory: %s\n", error.message().c_str());
            return 1;
        }
    }
    return run();
}
