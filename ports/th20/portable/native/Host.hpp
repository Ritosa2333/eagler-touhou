#pragma once

#include "core.h"
#include <SDL3/SDL.h>
#include <eagler/io/SdlCallbackLaunch.hpp>
#include <eagler/presentation/LauncherPresentation.hpp>
#include <algorithm>
#include <array>
#include <cstring>
#include <deque>
#include <map>
#include <memory>
#include <optional>
#include <stdexcept>
#include <string>
#include <vector>

// One instance per invocation. Offsets are stable across memory growth, host
// pointers are not. Obtain a fresh span after every call back into the core.
struct w2c_wasi__snapshot__preview1 {
    w2c_env* host;
};

struct w2c_env {
    w2c_th20 game{};
    w2c_wasi__snapshot__preview1 wasi{this};
    eagler::io::SdlCallbackLaunch launch;
    // The receipt must outlive a trap in the wasm callback.
    std::optional<eagler::presentation::LauncherPresentation> presentation;
    SDL_Window* window = nullptr;
    SDL_GLContext context = nullptr;
    SDL_AudioStream* audio = nullptr;
    std::map<u32, SDL_Gamepad*> pads;
    std::deque<SDL_GamepadDeviceEvent> padEvents;
    struct File {
        SDL_IOStream* stream;
        u32 music;
    };
    std::map<u32, File> files;
    u32 nextFile = 0;
    std::vector<std::string> directory;
    u32 keyboard = 0, error = 0;
    static constexpr u32 errorSize = 1024;
    std::string swapError;
    bool quitting = false;
    bool clearingForFocusLoss = false;
    unsigned swaps = 0;

    template<class T = u8>
    T* at(u32 offset, u64 count = 1) {
        const auto* memory = w2c_th20_memory(&game);
        if (!offset || offset > memory->size || count > (memory->size - offset) / sizeof(T) ||
            offset % alignof(T))
            throw std::runtime_error("Invalid TH20 core buffer");
        return reinterpret_cast<T*>(memory->data + offset);
    }
    const char* text(u32 offset) {
        const auto* data = at<const char>(offset);
        if (!std::memchr(data, 0, w2c_th20_memory(&game)->size - offset))
            throw std::runtime_error("Unterminated TH20 string");
        return data;
    }
    u32 allocate(u32 length) {
        const u32 result = w2c_th20_malloc(&game, length);
        if (!result) throw std::bad_alloc();
        return result;
    }
    std::string path(std::string_view name, bool writing = false) const;
    void closeFiles();
    void devicesOff();
};
