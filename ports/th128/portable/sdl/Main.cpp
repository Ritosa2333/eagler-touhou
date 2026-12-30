#include "TitleSession.hpp"
#include <SDL3/SDL_main.h>
#include <SDL3/SDL.h>
#include <eagler/input/LauncherGamepad.hpp>
#include <eagler/input/LauncherKeyboard.hpp>
#include <eagler/input/NativeTouch.hpp>
#include <eagler/input/SdlWindowInput.hpp>
#include <eagler/input/TouchController.hpp>
#include <eagler/presentation/FrameDeadline.hpp>
#include <eagler/presentation/LauncherPresentation.hpp>
#include <eagler/presentation/SdlAndroidLifecycle.hpp>
#include <eagler/presentation/SdlFullscreen.hpp>
#include <stdexcept>
#include <string_view>

namespace th128::sdl {
namespace {
touhou::input::TouchController gestures;
void pointer(int type, int id, float x, float y) {
    gestures.pointer(type, id, x, y, SDL_GetTicks(), {}, false);
}

Options parse(int argc, char **argv) {
    Options options;
    for (int i = 1; i < argc; ++i) {
        const std::string_view key = argv[i];
        if (key == "--no-vsync")
            options.noVsync = true;
        else if (key == "--no-music")
            continue;
        else if (i + 1 >= argc || !*argv[i + 1])
            throw std::runtime_error("Missing TH128 argument");
        else if (key == "--content")
            options.content = argv[++i];
        else if (key == "--archive")
            options.archive = argv[++i];
        else if (key == "--save")
            options.save = argv[++i];
        else if (key == "--touch-config")
            options.touch = argv[++i];
        else
            throw std::runtime_error("Unsupported TH128 launch option " + std::string(key));
    }
    if (options.archive.empty())
        options.archive = options.content + "/th128.dat";
    return options;
}

struct Pad {
    SDL_Joystick *joystick = nullptr;
    ~Pad() {
        if (joystick)
            SDL_CloseJoystick(joystick);
    }
    void handle(const SDL_Event &event) {
        eagler::input::Gamepads().Handle(event);
        if (!joystick && event.type == SDL_EVENT_JOYSTICK_ADDED)
            joystick = SDL_OpenJoystick(event.jdevice.which);
        if (joystick && event.type == SDL_EVENT_JOYSTICK_REMOVED &&
            SDL_GetJoystickID(joystick) == event.jdevice.which) {
            SDL_CloseJoystick(joystick);
            joystick = nullptr;
        }
    }
};
unsigned input(Pad &pad, const TitleSession &title, unsigned &buttons) {
    eagler::touch::SyncControls(gestures);
    if (eagler::touch::CapturesInput())
        return 0;
    const auto touch = gestures.sample({}, SDL_GetTicks(), false, false);
    const auto *keys = eagler::input::GameplayKeys(false);
    const auto down = [&](int code, SDL_Scancode scan) {
        return keys[scan] || touch.keys[code] || eagler::touch::KeyDown(code);
    };
    unsigned held = title.samplePad(pad.joystick, eagler::input::GameplayPad(-1), buttons);
    if (down(90, SDL_SCANCODE_Z))
        held |= 1;
    if (down(88, SDL_SCANCODE_X))
        held |= 2;
    if (down(38, SDL_SCANCODE_UP))
        held |= 16;
    if (down(40, SDL_SCANCODE_DOWN))
        held |= 32;
    if (down(37, SDL_SCANCODE_LEFT))
        held |= 64;
    if (down(39, SDL_SCANCODE_RIGHT))
        held |= 128;
    if (down(16, SDL_SCANCODE_LSHIFT) || keys[SDL_SCANCODE_RSHIFT])
        held |= 8;
    if (down(27, SDL_SCANCODE_ESCAPE))
        held |= 256;
    if (down(13, SDL_SCANCODE_RETURN) || down(67, SDL_SCANCODE_C) || down(17, SDL_SCANCODE_LCTRL))
        held |= 512;
    return held;
}
} // namespace
int run(int argc, char **argv) {
    const auto options = parse(argc, argv);
    TitleSession title(options);
    Pad pad;
    auto *window = SDL_GL_GetCurrentWindow();
    eagler::presentation::SdlFullscreen fullscreen;
    fullscreen.Remember(window);
    eagler::presentation::FixedFrameDeadline deadline;
    bool background = false, unfocused = false;
    unsigned previous = 0;
    auto &keyboard = eagler::input::Keyboard();
    const auto reset = [&] {
        keyboard.Clear();
        gestures.reset();
        eagler::touch::Cancel();
        previous = 0;
        deadline = {};
    };
#ifdef __ANDROID__
    eagler::presentation::SdlAndroidLifecycle lifecycle;
    if (!lifecycle.Start())
        throw std::runtime_error(SDL_GetError());
#endif
    eagler::presentation::LauncherPresentation launch;
    if (!launch.Ok()) return 1;
    for (;;) {
#ifdef __ANDROID__
        if (!lifecycle.Pump([&](bool paused) {
                background = paused;
                reset();
            }))
            return 1;
#endif
        if (background || unfocused)
            SDL_Delay(16);
        else if (const auto delay = deadline.Delay(SDL_GetTicksNS()))
            SDL_DelayPrecise(delay);
        SDL_Event event;
        while (SDL_PollEvent(&event)) {
            if (!eagler::input::IsGameWindowEvent(event))
                continue;
            if (event.type == SDL_EVENT_QUIT || event.type == SDL_EVENT_WINDOW_CLOSE_REQUESTED)
                return 0;
            if (event.type == SDL_EVENT_RENDER_DEVICE_RESET)
                return 1;
            if (event.type == SDL_EVENT_WINDOW_FOCUS_LOST || event.type == SDL_EVENT_WINDOW_FOCUS_GAINED)
                unfocused = event.type == SDL_EVENT_WINDOW_FOCUS_LOST;
            if (eagler::input::CancelsPointerInput(event))
                reset();
            pad.handle(event);
            if (background || unfocused)
                continue;
            if (keyboard.FullscreenShortcut(event)) {
                if (event.type == SDL_EVENT_KEY_DOWN && !event.key.repeat)
                    fullscreen.Toggle(window);
            } else if (!eagler::touch::ProcessEvent(event, pointer))
                keyboard.Handle(event);
        }
        if (background || unfocused)
            continue;
        unsigned buttons = 0;
        const auto held = input(pad, title, buttons);
        const auto action = title.tick(held, held & ~previous, buttons);
        // A failed swap throws from tick(). Empty draw lists can still clear the window.
        if (title.drawCount() > 0) launch.Presented();
        if (!launch.Ok()) return 1;
        previous = held;
        if (!eagler::touch::Healthy())
            return 1;
        if (action == TitleSession::Action::Quit)
            return 0;
        if (action == TitleSession::Action::Play) {
            try {
                title.startStage();
            } catch (const std::exception &error) {
                SDL_LogError(SDL_LOG_CATEGORY_APPLICATION, "%s", error.what());
                SDL_ShowSimpleMessageBox(SDL_MESSAGEBOX_ERROR, "TH128", error.what(), window);
                reset();
            }
        }
    }
}
} // namespace th128::sdl
int main(int argc, char **argv) try {
    return th128::sdl::run(argc, argv);
} catch (const std::exception &error) {
    SDL_LogError(SDL_LOG_CATEGORY_APPLICATION, "%s", error.what());
    return 1;
}
