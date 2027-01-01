#include "NativeHost.hpp"
#include "Renderer.hpp"

#include <eagler/input/LauncherGamepad.hpp>
#include <eagler/input/LauncherKeyboard.hpp>
#include <eagler/input/LauncherTouch.hpp>
#include <eagler/input/SdlWindowInput.hpp>
#include <eagler/presentation/FrameDeadline.hpp>
#include <eagler/presentation/LauncherPresentation.hpp>
#include <eagler/presentation/SdlAndroidLifecycle.hpp>
#include <eagler/presentation/SdlFullscreen.hpp>
#include <eagler/presentation/SdlSwapInterval.hpp>
#include <array>
#include <exception>
#include <optional>
#include <string_view>

namespace th19::native {
namespace {
struct Options {
    std::string content = ".", archive, save = "save", music, touch;
    bool no_music = false, no_vsync = false;
} paths;

const bool *sampled = nullptr;
bool parse(int argc, char **argv) {
    paths = {};
    for (int i = 1; i < argc; ++i) {
        const std::string_view arg = argv[i];
        if (arg == "--no-music")
            paths.no_music = true;
        else if (arg == "--no-vsync")
            paths.no_vsync = true;
        else if (i + 1 >= argc || !*argv[i + 1])
            return SDL_SetError("Missing or unknown TH19 argument: %s", argv[i]);
        else if (arg == "--archive")
            paths.archive = argv[++i];
        else if (arg == "--save")
            paths.save = argv[++i];
        else if (arg == "--content")
            paths.content = argv[++i];
        else if (arg == "--music-dir")
            paths.music = argv[++i];
        else if (arg == "--touch-config")
            paths.touch = argv[++i];
        else
            return SDL_SetError("Unknown TH19 argument: %s", argv[i]);
    }
    if (paths.archive.empty())
        paths.archive = paths.content + "/th19.dat";
    if (paths.music.empty())
        paths.music = paths.content + "/music";
    SDL_PathInfo info{};
    if (!SDL_GetPathInfo(paths.archive.c_str(), &info) || info.type != SDL_PATHTYPE_FILE ||
        info.size < 16 || info.size > 512 * 1024 * 1024)
        return SDL_SetError("Invalid TH19 archive: %s", paths.archive.c_str());
    return SDL_CreateDirectory(paths.save.c_str());
}

void cancel_input() {
    eagler::input::Keyboard().Clear();
    eagler::touch::Cancel();
    th19_keys_clear();
    th19_touch_cancel();
    sampled = nullptr;
}

void sample_input() {
    sampled = eagler::input::GameplayKeys(eagler::touch::CapturesInput());
    if (!eagler::touch::Configured())
        return;
    const auto c = eagler::touch::Sample();
    th19_touch_options(c.enabled, c.mode, c.sensitivity, c.twoFinger, c.doubleTap);
    th19_touch_controls(c.fire, c.focus, c.bomb, c.escape, c.joystickX / 32767.f, c.joystickY / 32767.f);
}

void pointer(int type, int id, float x, float y) { th19_touch(type, id, x, y); }

} // namespace

Session::~Session() {
    eagler::input::CloseGamepads();
    eagler::touch::Shutdown();
    th19_game_close();
    th19_core_shutdown();
    SDL_Quit();
}

const bool *physical_keys() {
    static constexpr std::array<bool, SDL_SCANCODE_COUNT> neutral{};
    return sampled ? sampled : neutral.data();
}

std::string host_path(const char *name) {
    const std::string_view key = name;
    if (key == "/th19.dat")
        return paths.archive;
    if (key == "/unifont.otf")
        return paths.content + "/unifont.otf";
    if (key == "/msgothic.ttc" || key == "/msgothic.ttf") {
        return paths.content + "/fonts" + name;
    }
    if (key.substr(0, 6) != "/save/" && key.substr(0, 7) != "/music/")
        return {};
    // These names come from the game's fixed directory layout. A loose
    // animation from the working directory must not override the selected DAT.
    const auto leaf = key.substr(key.find('/', 1) + 1);
    if (leaf.empty() || leaf == "." || leaf == ".." || leaf.find_first_of("/\\") != std::string_view::npos)
        return {};
    if (key.substr(0, 6) == "/save/")
        return paths.save + "/" + std::string(leaf);
    if (key.substr(0, 7) == "/music/" && !paths.no_music)
        return paths.music + "/" + std::string(leaf);
    return {};
}

bool Session::open(int argc, char **argv, std::uint32_t seed) {
    if (!parse(argc, argv) || !SDL_Init(SDL_INIT_VIDEO | SDL_INIT_EVENTS) ||
        !eagler::touch::Initialize<volumes>(paths.touch.c_str()))
        return false;
    SDL_InitSubSystem(SDL_INIT_GAMEPAD);
    th19_music_enabled(!paths.no_music);
    if (!th19_game_open(seed)) {
        SDL_LogError(SDL_LOG_CATEGORY_APPLICATION, "Cannot open TH19 resources or graphics: %s",
                     th19_error());
        return false;
    }
    load_volumes();
    return SDL_GL_GetCurrentWindow() != nullptr;
}

int run(int argc, char **argv, FrameSource *source) {
    Session session;
    if (!session.open(argc, argv, static_cast<std::uint32_t>(SDL_GetTicksNS()))) {
        SDL_LogError(SDL_LOG_CATEGORY_APPLICATION, "%s", SDL_GetError());
        return 1;
    }
    // A room session must release its checkpoints before the game closes.
    struct Close {
        FrameSource *source;
        ~Close() {
            if (source) {
                try {
                    source->close();
                } catch (const std::exception &error) {
                    SDL_LogError(SDL_LOG_CATEGORY_APPLICATION, "TH19 room shutdown failed: %s", error.what());
                }
            }
        }
    } close{source};
    auto *window = SDL_GL_GetCurrentWindow();
    if (!window)
        return 1;
    eagler::presentation::SdlFullscreen fullscreen;
    fullscreen.Remember(window);
    eagler::presentation::ConfigureSwapSynchronization(paths.no_vsync);
    eagler::presentation::FixedFrameDeadline clock;
    bool background = false, unfocused = false;
    const auto pause = [&] {
        if (background || unfocused)
            cancel_input();
        suspend(background || unfocused);
        clock = {};
    };
#ifdef __ANDROID__
    eagler::presentation::SdlAndroidLifecycle lifecycle;
    if (!lifecycle.Start())
        return 1;
#endif
    std::optional<eagler::presentation::LauncherPresentation> launch;
    if (!source && !launch.emplace().Ok()) return 1;
    while (!th19_exit_requested()) {
#ifdef __ANDROID__
        if (!lifecycle.Pump([&](bool paused) {
                background = paused;
                pause();
            }))
            return 1;
#endif
        if (background || unfocused)
            SDL_Delay(16);
        else if (const auto delay = clock.Delay(SDL_GetTicksNS()))
            SDL_DelayPrecise(delay);
        SDL_Event event;
        while (SDL_PollEvent(&event)) {
            if (!eagler::input::IsGameWindowEvent(event))
                continue;
            if (event.type == SDL_EVENT_QUIT || event.type == SDL_EVENT_WINDOW_CLOSE_REQUESTED)
                return 0;
            if (event.type == SDL_EVENT_RENDER_DEVICE_RESET)
                return 1;
            if (event.type == SDL_EVENT_WINDOW_FOCUS_LOST || event.type == SDL_EVENT_WINDOW_FOCUS_GAINED) {
                unfocused = event.type == SDL_EVENT_WINDOW_FOCUS_LOST;
                pause();
            }
            const bool cancel = eagler::input::CancelsPointerInput(event);
            if (cancel)
                cancel_input();
            eagler::input::Gamepads().Handle(event);
            if (source && (cancel || (!background && !unfocused)) && source->handleEvent(event))
                continue;
            if (background || unfocused)
                continue;
            auto &keyboard = eagler::input::Keyboard();
            if (keyboard.FullscreenShortcut(event)) {
                if (event.type == SDL_EVENT_KEY_DOWN && !event.key.repeat)
                    fullscreen.Toggle(window);
                continue;
            }
            if (eagler::touch::ProcessEvent(event, pointer))
                continue;
            keyboard.Handle(event);
        }
        if (background || (unfocused && !source))
            continue;
        if (!unfocused)
            sample_input();
        if (source) {
            if (!source->advance(!unfocused))
                return 0;
        } else {
            step();
            if (launch && sdl_stats()->presentations) {
                launch->Presented();
                if (!launch->Ok()) return 1;
                launch.reset();
            }
        }
        if (!eagler::touch::Healthy())
            return 1;
    }
    return 0;
}
} // namespace th19::native
