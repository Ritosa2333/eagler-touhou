#include "Host.hpp"
#include <SDL3/SDL.h>
#include <array>
#include <cstdio>
#include <stdexcept>
#include <string_view>

namespace pc98 = eagler::pc98;
namespace {
void Check(bool condition, const char* message) {
    if (!condition) throw std::runtime_error(message);
}

struct DisplayTest : pc98::Game {
    int ticks = 0, draws = 0;
    bool current = false;
    int changes = 0;
    std::array<std::uint32_t, 4> image{};
    void SetVolumes(int, int) override {}
    void Pointer(int, int, float, float) override {}
    void Cancel() override {}
    void Fullscreen(bool enabled) override {
        Check(enabled == (changes == 0), "Wrong F11 transition order");
        ++changes;
    }
    bool Advance(const pc98::Input& input, pc98::Audio&) override {
        ++ticks;
        Check(!input.keys[SDL_SCANCODE_F11], "F11 reached gameplay");
        if (ticks == 2) {
            Check(current, "Missing presentation on surface restore");
            Check(input.keys[SDL_SCANCODE_Z], "Lost a short press");
        }
        if (ticks == 3) {
            Check(changes == 2, "F11 pair did not enter and leave fullscreen");
            Check(!input.keys[SDL_SCANCODE_Z], "Repeated key pulse");
            return false;
        }
        image.fill(ticks);
        return true;
    }
    void Overlay(SDL_Renderer* renderer) override {
        if (draws == 3) Check(SDL_SyncWindow(SDL_GetRenderWindow(renderer)), "F11 did not settle");
    }
    const void* Pixels(bool restore) override {
        if (restore) {
            Check(ticks == 1 && image[0] == 1, "Restoring a surface advanced the game");
            current = true;
        }
        if (++draws == 1) {
            std::puts("drawing");
            SDL_Event event{};
            for (bool down : {true, false}) {
                event.type = down ? SDL_EVENT_KEY_DOWN : SDL_EVENT_KEY_UP;
                event.key.scancode = SDL_SCANCODE_Z;
                event.key.down = down;
                Check(SDL_PushEvent(&event), "Cannot simulate key press");
            }
            event.type = SDL_EVENT_RENDER_DEVICE_RESET;
            Check(SDL_PushEvent(&event), "Cannot simulate device reset");
        }
        // Queue both complete shortcuts after the device restore. A redraw
        // lets us wait for the WM after the pair, never between presses.
        if (draws == 2) {
            SDL_Event event{};
            for (bool down : {true, false, true, false}) {
                event.type = down ? SDL_EVENT_KEY_DOWN : SDL_EVENT_KEY_UP;
                event.key.scancode = SDL_SCANCODE_F11;
                event.key.down = down;
                Check(SDL_PushEvent(&event), "Cannot queue F11");
            }
            event.type = SDL_EVENT_WINDOW_EXPOSED;
            Check(SDL_PushEvent(&event), "Cannot request a redraw");
        }
        return image.data();
    }
};
}

int main(int argc, char** argv) {
    if (!SDL_Init(SDL_INIT_VIDEO | SDL_INIT_AUDIO)) return 1;
    int result = 0;
    try {
        DisplayTest game;
        pc98::Options options;
        options.vsync = false;
        const std::string_view mode = argc > 1 ? argv[1] : "";
        if (mode == "replay") options.replay = "sample";
        if (mode == "cancel") {
            SDL_Event event{};
            event.type = SDL_EVENT_QUIT;
            Check(SDL_PushEvent(&event), "Cannot request an early close");
        }
        pc98::Run(game, options, {"PC-98", .001, {SDL_AUDIO_S32, 2, 48000}, 2, 2});
        if (mode == "cancel")
            Check(game.ticks == 0 && game.draws == 0, "Presented after closing");
        else
            Check(game.ticks == 3 && game.draws >= 3, "Wrong live or restored frame count");
    } catch (const std::exception& error) {
        SDL_Log("%s", error.what());
        result = 1;
    }
    SDL_Quit();
    return result;
}
