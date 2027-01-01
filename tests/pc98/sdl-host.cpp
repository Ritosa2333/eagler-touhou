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

// Both focus events can arrive before the next game tick. A held control
// must not fire again until that seat is neutral, even while P2 is active.
struct FocusTest : DisplayTest {
    std::array<SDL_Joystick*, 2> pads{};
    const void* Pixels(bool) override { return image.data(); }
    bool Advance(const pc98::Input& input, pc98::Audio&) override {
        auto held = [&](unsigned seat) {
            return input.pads[seat] && SDL_GetGamepadButton(input.pads[seat], SDL_GAMEPAD_BUTTON_SOUTH);
        };
        auto press = [&](unsigned seat, bool down) {
            Check(SDL_SetJoystickVirtualButton(pads[seat], SDL_GAMEPAD_BUTTON_SOUTH, down), "Virtual button");
            SDL_UpdateGamepads();
        };
        switch (++ticks) {
        case 1:
            for (unsigned i = 0; i < pads.size(); ++i)
                Check(input.pads[i] && SDL_GetGamepadID(input.pads[i]) == SDL_GetJoystickID(pads[i]), "Wrong seat");
            press(0, true);
            break;
        case 2: {
            Check(held(0), "Missing initial press");
            SDL_Event event{};
            for (auto type : {SDL_EVENT_WINDOW_FOCUS_LOST, SDL_EVENT_WINDOW_FOCUS_GAINED}) {
                event.type = type;
                Check(SDL_PushEvent(&event), "Cannot queue focus change");
            }
            break;
        }
        case 3:
            Check(SDL_GetJoystickButton(pads[0], SDL_GAMEPAD_BUTTON_SOUTH), "Lost virtual press");
            Check(!held(0), "Held press crossed focus loss");
            press(1, true);
            break;
        case 4:
            Check(!held(0) && held(1), "Held seat blocked P2");
            press(0, false);
            break;
        case 5:
            Check(!held(0) && held(1), "Lost P2 while releasing P1");
            press(0, true);
            break;
        default:
            Check(held(0) && held(1), "Missing fresh press after neutral");
            return false;
        }
        return true;
    }
};

void CheckFocus(const pc98::Options& options) {
    Check(SDL_InitSubSystem(SDL_INIT_GAMEPAD), "Controller subsystem");
    SDL_FlushEvent(SDL_EVENT_GAMEPAD_ADDED);
    SDL_VirtualJoystickDesc desc{};
    SDL_INIT_INTERFACE(&desc);
    desc.type = SDL_JOYSTICK_TYPE_GAMEPAD;
    desc.nbuttons = SDL_GAMEPAD_BUTTON_COUNT;
    desc.naxes = SDL_GAMEPAD_AXIS_COUNT;
    FocusTest game;
    for (auto*& pad : game.pads) {
        const auto id = SDL_AttachVirtualJoystick(&desc);
        pad = SDL_OpenJoystick(id);
        Check(pad != nullptr, "Virtual controller");
        // Some SDL backends announce the same device more than once.
        SDL_Event again{};
        again.type = SDL_EVENT_GAMEPAD_ADDED;
        again.gdevice.which = id;
        Check(SDL_PushEvent(&again), "Repeat device announcement");
    }
    pc98::Run(game, options, {"Focus", .001, {SDL_AUDIO_S32, 2, 48000}, 2, 2});
    Check(game.ticks == 6, "Missing focus test ticks");
    for (auto* pad : game.pads) {
        const auto id = SDL_GetJoystickID(pad);
        SDL_CloseJoystick(pad);
        SDL_DetachVirtualJoystick(id);
    }
    SDL_QuitSubSystem(SDL_INIT_GAMEPAD);
}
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
        if (mode.empty()) CheckFocus(options);
    } catch (const std::exception& error) {
        SDL_Log("%s", error.what());
        result = 1;
    }
    SDL_Quit();
    return result;
}
