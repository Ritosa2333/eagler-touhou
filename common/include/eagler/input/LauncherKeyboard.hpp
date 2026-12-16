#pragma once

#include <SDL3/SDL.h>
#ifndef __EMSCRIPTEN__
#include <array>
#include <cstdlib>
#include <sstream>
#ifdef EAGLER_NATIVE_TOUCH
#include <eagler/input/NativeTouch.hpp>
#endif
#endif

namespace eagler::input {

#ifndef __EMSCRIPTEN__
// One immutable launch mapping per game process. Only gameplay is remapped.
// Chat, IME, thprac and the settings panel receive the original SDL events.
class LauncherKeyboard {
    struct Binding {
        int target = 0;
        int seats[2]{};
    };
    std::array<Binding,SDL_SCANCODE_COUNT> bindings_{};
    std::array<bool,SDL_SCANCODE_COUNT> pressed_{}, sampled_{}, consumed_{};
    int seats_[2]{};
    bool local_ = false;

public:
    explicit LauncherKeyboard(const char* config) {
        for (int i = 0; i < SDL_SCANCODE_COUNT; ++i) bindings_[i].target = i;
        if (!config || !*config) return;
        // native_input.dart emits local flag, row count, then USB source,
        // destination, seat 1 and seat 2 action masks for each changed key.
        std::istringstream in(config);
        int local, count;
        if (!(in >> local >> count) || (local != 0 && local != 1) ||
            count < 0 || count >= SDL_SCANCODE_COUNT) return;
        auto next = bindings_;
        for (int i = 0; i < count; ++i) {
            int source;
            Binding key;
            if (!(in >> source >> key.target >> key.seats[0] >> key.seats[1]) ||
                source <= 0 || source >= SDL_SCANCODE_COUNT ||
                key.target < 0 || key.target >= SDL_SCANCODE_COUNT ||
                unsigned(key.seats[0] | key.seats[1]) >= 4096 ||
                (!local && (key.seats[0] || key.seats[1])) ||
                (key.target == 0) != bool(key.seats[0] || key.seats[1])) return;
            next[source] = key;
        }
        bindings_ = next;
        local_ = local != 0;
    }

    bool Remapped(SDL_Scancode key) const {
        return unsigned(key) < bindings_.size() && bindings_[key].target != int(key);
    }

    void Clear() {
        pressed_.fill(false);
        consumed_.fill(false);
        seats_[0] = seats_[1] = 0;
    }

    void Handle(const SDL_Event& event, bool consumed = false) {
        if (event.type == SDL_EVENT_WINDOW_FOCUS_LOST || event.type == SDL_EVENT_WILL_ENTER_BACKGROUND)
            Clear();
        if (event.type != SDL_EVENT_KEY_DOWN && event.type != SDL_EVENT_KEY_UP) return;
        const auto key = unsigned(event.key.scancode);
        if (key >= pressed_.size()) return;
        if (event.type == SDL_EVENT_KEY_UP) consumed_[key] = false;
        else if (!event.key.repeat) {
            // SDL_GetKeyboardState still reports a shortcut consumed by the host.
            consumed_[key] = consumed;
            pressed_[key] = !consumed;
        }
    }

    // A preview must neither consume a tap nor advance the local duel.
    const bool* Sample(const bool* physical, bool preview = false) {
        sampled_.fill(false);
        if (!preview) seats_[0] = seats_[1] = 0;
        if (physical) for (int i = 1; i < SDL_SCANCODE_COUNT; ++i) {
            if (!physical[i] && (preview || !pressed_[i])) continue;
            if (consumed_[i]) continue;
#ifdef EAGLER_NATIVE_TOUCH
            if (!eagler::touch::KeyAllowed(static_cast<SDL_Scancode>(i))) continue;
#endif
            const auto& binding = bindings_[i];
            if (binding.target) sampled_[binding.target] = true;
            else if (!preview) {
                // Web local play latches short direction and shot presses.
                const int mask = physical[i] ? 0xfff : 0xf1;
                for (int seat = 0; seat < 2; ++seat) seats_[seat] |= binding.seats[seat] & mask;
            }
        }
        if (!preview) pressed_.fill(false);
        return sampled_.data();
    }

    int Local(unsigned seat) const { return local_ && seat < 2 ? seats_[seat] : -1; }
};

inline LauncherKeyboard& Keyboard() {
    static LauncherKeyboard keyboard(std::getenv("EAGLER_KEYBOARD"));
    return keyboard;
}
#endif

inline const bool* GameplayKeys(bool captured) {
    const auto* physical = captured ? nullptr : SDL_GetKeyboardState(nullptr);
#ifdef __EMSCRIPTEN__
    return physical;
#else
    return Keyboard().Sample(physical);
#endif
}

} // namespace eagler::input
