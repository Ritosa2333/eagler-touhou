#include "Host.hpp"
#include "../../web/cpp/platform/Fonts.hpp"
#include <SDL3/SDL_main.h>
#include <eagler/input/LauncherGamepad.hpp>
#include <eagler/input/LauncherKeyboard.hpp>
#include <eagler/input/LauncherTouch.hpp>
#include <eagler/input/SdlWindowInput.hpp>
#include <eagler/presentation/FrameDeadline.hpp>
#include <eagler/presentation/LauncherPresentation.hpp>
#include <eagler/presentation/SdlAndroidLifecycle.hpp>
#include <eagler/presentation/SdlFullscreen.hpp>
#include <atomic>

extern "C" int th20_run_guarded(w2c_env* host, int (*run)(w2c_env*));

namespace {
using namespace eagler;
w2c_env* current;
std::atomic<unsigned> requestedVolume{UINT32_MAX};

void changeVolume(int music, int effects, bool) {
    requestedVolume.store(unsigned(music) | (unsigned(effects) << 8));
}
void cancel(w2c_env& host, bool focusLoss = false) {
    touch::Cancel();
    // The core synchronously calls back into SDL_ResetKeyboard. Keep the
    // reason local to this call so explicit and panel resets still work.
    host.clearingForFocusLoss = focusLoss;
    w2c_th20_sdl_keys_clear(&host.game);
    host.clearingForFocusLoss = false;
    w2c_th20_sdl_touch_cancel(&host.game);
}
void sample(w2c_th20* game) {
    if (!touch::Configured()) return;
    const auto c = touch::Sample();
    w2c_th20_sdl_touch_options(game, c.enabled, c.mode == 1, c.sensitivity);
    w2c_th20_sdl_touch_mode(game, c.mode);
    w2c_th20_sdl_touch_gestures(game, c.twoFinger, c.doubleTap);
    w2c_th20_sdl_touch_controls(game, c.fire, c.focus, c.bomb, c.escape, c.joystickX, c.joystickY);
}
void pointer(int type, int id, float x, float y) {
    // The panel can close and a new finger land in one SDL poll.
    // Re-enable gestures before dispatching that first contact.
    if (type == 0) sample(&current->game);
    w2c_th20_sdl_touch(&current->game, type, id, x, y);
}

bool prepare(w2c_env& host, int argc, char** argv) {
    auto& launch = host.launch;
    if (argc == 1) {
        const char* base = SDL_GetBasePath();
        if (!base || !presentation::SelectLinkedGlesDriver()) return false;
        launch.content = base;
        launch.archive = launch.content + "th20.dat";
        if (!SDL_GetPathInfo(launch.archive.c_str(), nullptr)) launch.archive = launch.content + "th20.data";
        std::unique_ptr<char, decltype(&SDL_free)> save(SDL_GetPrefPath("eagler-touhou", "th20"), SDL_free);
        if (!save) return false;
        launch.save = save.get();
    } else if (!launch.Parse(argc, argv, io::SdlCallbackLaunch::SaveScope::Language) ||
               launch.generation || launch.launcherRoom || launch.roomJson) {
        return SDL_SetError("TH20 expects --archive FILE --content DIR --save DIR [--save-language jp|chs]");
    }
    SDL_PathInfo info{};
    if (!SDL_GetPathInfo(launch.archive.c_str(), &info) || info.type != SDL_PATHTYPE_FILE ||
        info.size < 16 || info.size > 512ull * 1024 * 1024)
        return SDL_SetError("Invalid TH20 archive: %s", launch.archive.c_str());
    if (launch.music.empty()) launch.music = launch.content + "bgm-ogg/";
    return true;
}

int play(w2c_env& h, presentation::LauncherPresentation& launch) {
    if (!launch.Ok()) return 1;
    auto* game = &h.game;
    auto* window = h.window;
    presentation::SdlFullscreen fullscreen;
    fullscreen.Remember(window);
    presentation::FixedFrameDeadline clock;
    bool background = false, unfocused = false;
    const auto pause = [&](bool focusLoss = false) {
        if (background || unfocused) cancel(h, focusLoss && !background);
        w2c_th20_sdl_loop_pause(game, background || unfocused);
        if (background) w2c_th20_application_save(game, 1);
        clock = {};
    };
#ifdef __ANDROID__
    presentation::SdlAndroidLifecycle lifecycle;
    if (!lifecycle.Start()) return 1;
    if (touch::Configured()) SDL_SetHint("EAGLER_ANDROID_CANCEL_POINTER", "1");
#endif
    auto volume = w2c_th20_th20_get_volume(game);
    int music = volume & 255, effects = volume >> 8;
    audio::launcherVolume.Load(music, effects);
    w2c_th20_th20_set_volume(game, music, effects);
    volume = w2c_th20_th20_get_volume(game);
    const bool trace = SDL_GetHintBoolean("EAGLER_TH20_TRACE", false);
    bool waitingForTitle = true;
    w2c_th20_sdl_loop_start(game);
    while (!h.quitting) {
#ifdef __ANDROID__
        if (!lifecycle.Pump([&](bool paused) { background = paused; pause(); })) return 1;
#endif
        if (background || unfocused) SDL_Delay(16);
        else if (const auto delay = clock.Delay(SDL_GetTicksNS())) SDL_DelayPrecise(delay);
        SDL_Event event;
        while (SDL_PollEvent(&event)) {
            if (!input::IsGameWindowEvent(event)) continue;
            if (event.type == SDL_EVENT_QUIT || event.type == SDL_EVENT_WINDOW_CLOSE_REQUESTED) return 0;
            if (event.type == SDL_EVENT_RENDER_DEVICE_RESET) return 1;
            if (event.type == SDL_EVENT_WINDOW_FOCUS_LOST || event.type == SDL_EVENT_WINDOW_FOCUS_GAINED) {
                unfocused = event.type == SDL_EVENT_WINDOW_FOCUS_LOST;
                pause(unfocused);
            } else if (event.type == SDL_EVENT_FINGER_CANCELED) {
                if (const int id = touch::CancelFinger(event.tfinger)) pointer(3, id, 0, 0);
                continue;
            } else if (input::CancelsPointerInput(event)) cancel(h);
            else if (event.type == SDL_EVENT_WINDOW_PIXEL_SIZE_CHANGED) {
                // The overlay drops contacts when its pixel geometry changes.
                // Retire the same drag in the game without releasing keys.
                touch::Cancel();
                w2c_th20_sdl_touch_cancel(game);
            }
            input::Gamepads().Handle(event);
            if ((event.type == SDL_EVENT_GAMEPAD_ADDED || event.type == SDL_EVENT_GAMEPAD_REMOVED) &&
                !input::Gamepads().Enabled()) h.padEvents.push_back(event.gdevice);
            if (background || unfocused) continue;
            auto& keyboard = input::Keyboard();
            if (keyboard.FullscreenShortcut(event)) {
                if (event.type == SDL_EVENT_KEY_DOWN && !event.key.repeat) fullscreen.Toggle(window);
                continue;
            }
            if (touch::ProcessEvent(event, pointer, [game] {
                // The panel may close before the next tick. Arm the core's
                // per-pad neutral checks as soon as it takes ownership.
                w2c_th20_sdl_keys_clear(game);
                w2c_th20_sdl_touch_cancel(game);
            })) continue;
            keyboard.Handle(event);
        }
        if (background || unfocused) continue;
        const unsigned levels = requestedVolume.exchange(UINT32_MAX);
        if (levels != UINT32_MAX) {
            w2c_th20_th20_set_volume(game, levels & 255, levels >> 8);
            volume = levels;
        }
        sample(game);
        const auto presented = h.swaps;
        const int result = static_cast<int>(w2c_th20_th20_display_frame(game, SDL_GetTicksNS() / 1000000.));
        // The startup scene swaps its own loading animation. The title page
        // stays at -1 until the menu controller actually exists.
        if (waitingForTitle && h.swaps != presented && h.at<int>(w2c_th20_sdl_game_status(game), 10)[3] >= 0) {
            waitingForTitle = false;
            launch.Presented();
        }
        if (!launch.Ok() || !h.swapError.empty() || !touch::Healthy() || result < 0) return 1;
        if (result) return 0;
        const auto nextVolume = w2c_th20_th20_get_volume(game);
        if (nextVolume != volume) {
            audio::launcherVolume.Commit(nextVolume & 255, nextVolume >> 8);
            volume = nextVolume;
        }
        if (trace && h.swaps != presented && (h.swaps == 1 || h.swaps % 30 == 0)) {
            const auto* state = h.at<int>(w2c_th20_sdl_game_status(game), 10);
            SDL_Log("TH20 present %u scene %d menu %d cursor %d", h.swaps, state[0], state[3], state[7]);
        }
    }
    return 0;
}

int run(w2c_env* environment) {
    auto& host = *environment;
    auto* game = &host.game;
    wasm2c_th20_instantiate(game, &host, &host.wasi);
    w2c_th20_0x5Finitialize(game);
    host.error = host.allocate(w2c_env::errorSize);
    host.keyboard = host.allocate(SDL_SCANCODE_COUNT);
    if (!w2c_th20_th20_check_archive(game)) {
        SDL_SetError("Invalid TH20 archive: %s", host.launch.archive.c_str());
        return 1;
    }
    if (!SDL_Init(SDL_INIT_VIDEO | SDL_INIT_EVENTS) ||
        !touch::Initialize<changeVolume>(host.launch.touch.c_str())) return 1;
    w2c_th20_sdl_music_enabled(game, !host.launch.noMusic);
    w2c_th20_sdl_always_hitbox(game, host.launch.hitbox);
    const bool chinese = host.launch.language.ends_with("/lang_zh-hans/thcrap/th20/") ||
        (host.launch.language.empty() && host.launch.save.ends_with("/chs/"));
    if (!w2c_th20_sdl_game_open(game, chinese, static_cast<u32>(SDL_GetTicksNS())) || !host.window || !host.context)
        return 1;
    const auto result = play(host, host.presentation.emplace());
#ifdef __ANDROID__
    // The controller and save manager both commit progress during shutdown.
    presentation::NotifyAndroidGameClosing();
#endif
    w2c_th20_sdl_loop_stop(game);
    w2c_th20_application_save(game, 1);
    w2c_th20_sdl_game_close(game);
    host.closeFiles();
    return result;
}
}

int main(int argc, char** argv) {
    w2c_env host;
    if (!prepare(host, argc, argv)) {
        SDL_LogError(SDL_LOG_CATEGORY_APPLICATION, "%s", SDL_GetError());
        return 1;
    }
    current = &host;
    wasm_rt_init();
    int result = 1;
    try {
        result = th20_run_guarded(&host, run);
        if (result) SDL_LogError(SDL_LOG_CATEGORY_APPLICATION, "TH20 stopped: %s",
                                 host.swapError.empty() ? SDL_GetError() : host.swapError.c_str());
    } catch (const std::exception& error) {
        SDL_LogError(SDL_LOG_CATEGORY_APPLICATION, "TH20 host: %s", error.what());
    }
    for (const auto& [id, file] : host.files)
        if (file.stream) SDL_CloseIO(file.stream);
    th20::web::fonts::shutdown_native();
#ifdef __ANDROID__
    SDL_ResetHint("EAGLER_ANDROID_CANCEL_POINTER");
#endif
    host.devicesOff();
    wasm2c_th20_free(&host.game);
    wasm_rt_free();
    current = nullptr;
    return result;
}
