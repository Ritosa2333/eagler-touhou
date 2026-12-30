#include "Host.hpp"
#include <eagler/input/LauncherGamepad.hpp>
#include <eagler/input/LauncherKeyboard.hpp>
#include <eagler/input/SdlScancode.hpp>
#include <eagler/input/NativeTouch.hpp>
#include <eagler/presentation/SdlGameViewport.hpp>
#include <eagler/presentation/SdlSwapInterval.hpp>

// This port has one window, GL context and stereo output. The core only
// retains a non-zero token while the corresponding device is open.
u32 w2c_env_SDL_Init(w2c_env*, u32 flags) { return SDL_Init(flags); }
u32 w2c_env_SDL_InitSubSystem(w2c_env*, u32 flags) { return SDL_InitSubSystem(flags); }
void w2c_env_SDL_QuitSubSystem(w2c_env*, u32 flags) { SDL_QuitSubSystem(flags); }
void w2c_env_SDL_Quit(w2c_env* h) {
    // Renderer destruction precedes the game's audio and controller teardown.
    // The outer session calls SDL_Quit after all three are closed.
    h->quitting = true;
}
u32 w2c_env_SDL_GetError(w2c_env* h) {
    SDL_strlcpy(h->at<char>(h->error, h->errorSize), SDL_GetError(), h->errorSize);
    return h->error;
}
u32 w2c_env_SDL_SetError(w2c_env* h, u32 fmt, u32 arguments) {
    // OpenStereoPlayback restores SDL's error through SDL_SetError("%s", message).
    if (std::string_view(h->text(fmt)) != "%s") return SDL_SetError("Invalid TH20 error format");
    return SDL_SetError("%s", h->text(*h->at<u32>(arguments)));
}
u32 w2c_env_SDL_SetHint(w2c_env* h, u32 key, u32 value) {
    return SDL_SetHint(h->text(key), h->text(value));
}
u32 w2c_env_SDL_GetVersion(w2c_env*) { return SDL_GetVersion(); }
u64 w2c_env_SDL_GetTicks(w2c_env*) { return SDL_GetTicks(); }
u64 w2c_env_SDL_GetTicksNS(w2c_env*) { return SDL_GetTicksNS(); }

u32 w2c_env_SDL_GL_SetAttribute(w2c_env*, u32 name, u32 value) {
    return SDL_GL_SetAttribute(SDL_GLAttr(name), value);
}
u32 w2c_env_SDL_CreateWindow(w2c_env* h, u32 title, u32 width, u32 height, u64 flags) {
    if (h->window) return SDL_SetError("TH20 window is already open");
    h->window = SDL_CreateWindow(h->text(title), width, height,
                                 flags | eagler::presentation::SdlGameWindowFlags);
    return h->window != nullptr;
}
u32 w2c_env_SDL_SetWindowSize(w2c_env* h, u32 window, u32 width, u32 height) {
    return window && h->window && SDL_SetWindowSize(h->window, width, height);
}
u32 w2c_env_SDL_GetWindowSizeInPixels(w2c_env* h, u32 window, u32 width, u32 height) {
    return window && h->window && SDL_GetWindowSizeInPixels(h->window, h->at<int>(width), h->at<int>(height));
}
u32 w2c_env_SDL_GL_CreateContext(w2c_env* h, u32 window) {
    if (!window || !h->window || h->context) return 0;
    h->context = SDL_GL_CreateContext(h->window);
    return h->context != nullptr;
}
u32 w2c_env_SDL_GL_SetSwapInterval(w2c_env* h, u32 interval) {
    return eagler::presentation::ConfigureSwapSynchronization(h->launch.noVsync || !interval);
}
u32 w2c_env_SDL_GL_SwapWindow(w2c_env* h, u32 window) {
    if (!window || !h->window || !h->context) return 0;
    eagler::touch::Render(h->window);
    if (!SDL_GL_SwapWindow(h->window)) {
        // Saving and closing the core can clear SDL's thread-local error.
        if (h->swapError.empty()) {
            const char* reason = SDL_GetError();
            h->swapError = *reason ? reason : "SDL_GL_SwapWindow failed";
        }
        return false;
    }
    ++h->swaps;
    return true;
}
u32 w2c_env_SDL_GL_DestroyContext(w2c_env* h, u32 context) {
    if (!context || !h->context) return false;
    eagler::touch::Shutdown();
    const bool done = SDL_GL_DestroyContext(h->context);
    h->context = nullptr;
    return done;
}
void w2c_env_SDL_DestroyWindow(w2c_env* h, u32 window) {
    if (window && h->window) SDL_DestroyWindow(h->window);
    h->window = nullptr;
}

u32 w2c_env_SDL_GetKeyboardState(w2c_env* h, u32 count) {
    const auto* keys = eagler::input::GameplayKeys(eagler::touch::CapturesInput());
    if (count) *h->at<u32>(count) = SDL_SCANCODE_COUNT;
    auto* out = h->at<u8>(h->keyboard, SDL_SCANCODE_COUNT);
    if (keys) std::copy_n(keys, SDL_SCANCODE_COUNT, out);
    else std::fill_n(out, SDL_SCANCODE_COUNT, 0);
    return h->keyboard;
}
u32 w2c_env_SDL_GetScancodeFromName(w2c_env* h, u32 name) { return eagler::input::SdlScancodeFromName(h->text(name)); }
void w2c_env_SDL_ResetKeyboard(w2c_env* h) {
    eagler::input::Keyboard().Clear();
    if (h->clearingForFocusLoss) eagler::input::ResetGameKeyboardOnFocusLoss();
    else eagler::input::ResetGameKeyboard();
}
u32 w2c_env_th20_launcher_gamepad(w2c_env*) {
    return eagler::touch::CapturesInput() ? 0 : eagler::input::GameplayPad(-1);
}
u32 w2c_env_SDL_PollEvent(w2c_env* h, u32 pointer) {
    // The native window loop consumes all window, keyboard and touch events.
    // Pass only pointer-free hotplug events to the original raw pad owner.
    if (h->padEvents.empty()) return false;
    if (pointer) {
        const auto& event = h->padEvents.front();
        std::memcpy(h->at(pointer, sizeof(event)), &event, sizeof(event));
        h->padEvents.pop_front();
    }
    return true;
}
u32 w2c_env_SDL_GetGamepads(w2c_env* h, u32 count) {
    int n = 0;
    std::unique_ptr<SDL_JoystickID, decltype(&SDL_free)> ids(SDL_GetGamepads(&n), SDL_free);
    std::vector<SDL_JoystickID> unclaimed;
    for (int i = 0; ids && i < n; ++i)
        if (!eagler::input::ClaimGamepad(ids.get()[i])) unclaimed.push_back(ids.get()[i]);
    if (count) *h->at<int>(count) = static_cast<int>(unclaimed.size());
    unclaimed.push_back(0);
    const auto bytes = static_cast<u32>(sizeof(SDL_JoystickID) * unclaimed.size());
    const auto location = h->allocate(bytes);
    std::memcpy(h->at(location, bytes), unclaimed.data(), bytes);
    return location;
}
u32 w2c_env_SDL_OpenGamepad(w2c_env* h, u32 id) {
    if (!h->pads.contains(id)) {
        auto* pad = SDL_OpenGamepad(id);
        if (!pad) return 0;
        h->pads[id] = pad;
    }
    return id;
}
u32 w2c_env_SDL_GetGamepadID(w2c_env* h, u32 id) { return SDL_GetGamepadID(h->pads.at(id)); }
u32 w2c_env_SDL_GamepadConnected(w2c_env* h, u32 id) { return SDL_GamepadConnected(h->pads.at(id)); }
u32 w2c_env_SDL_GetGamepadAxis(w2c_env* h, u32 id, u32 axis) {
    return SDL_GetGamepadAxis(h->pads.at(id), SDL_GamepadAxis(axis));
}
u32 w2c_env_SDL_GetGamepadButton(w2c_env* h, u32 id, u32 button) {
    return SDL_GetGamepadButton(h->pads.at(id), SDL_GamepadButton(button));
}
void w2c_env_SDL_CloseGamepad(w2c_env* h, u32 id) {
    const auto pad = h->pads.extract(id);
    if (!pad.empty()) SDL_CloseGamepad(pad.mapped());
}

u32 w2c_env_SDL_OpenAudioDeviceStream(w2c_env* h, u32 device, u32 spec, u32 callback, u32 data) {
    if (callback || data || h->audio) return SDL_SetError("TH20 needs a single push audio stream");
    const auto* values = h->at<u32>(spec, 3);
    const SDL_AudioSpec requested{SDL_AudioFormat(values[0]), int(values[1]), int(values[2])};
    h->audio = SDL_OpenAudioDeviceStream(device, &requested, nullptr, nullptr);
    return h->audio != nullptr;
}
u32 w2c_env_SDL_ResumeAudioStreamDevice(w2c_env* h, u32 id) {
    return id && h->audio && SDL_ResumeAudioStreamDevice(h->audio);
}
u32 w2c_env_SDL_PauseAudioStreamDevice(w2c_env* h, u32 id) {
    return id && h->audio && SDL_PauseAudioStreamDevice(h->audio);
}
u32 w2c_env_SDL_GetAudioStreamQueued(w2c_env* h, u32 id) {
    return id && h->audio ? SDL_GetAudioStreamQueued(h->audio) : -1;
}
u32 w2c_env_SDL_PutAudioStreamData(w2c_env* h, u32 id, u32 data, u32 size) {
    return id && h->audio && SDL_PutAudioStreamData(h->audio, h->at(data, size), size);
}
void w2c_env_SDL_DestroyAudioStream(w2c_env* h, u32 id) {
    if (id && h->audio) SDL_DestroyAudioStream(h->audio);
    h->audio = nullptr;
}
void w2c_env::devicesOff() {
    eagler::input::CloseGamepads();
    while (!pads.empty()) w2c_env_SDL_CloseGamepad(this, pads.begin()->first);
    w2c_env_SDL_DestroyAudioStream(this, 1);
    if (context) w2c_env_SDL_GL_DestroyContext(this, 1);
    else eagler::touch::Shutdown();
    w2c_env_SDL_DestroyWindow(this, 1);
    SDL_Quit();
}
