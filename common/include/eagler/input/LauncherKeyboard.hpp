#pragma once

#include <SDL3/SDL.h>
#ifndef __EMSCRIPTEN__
#include <eagler/input/SdlWindowInput.hpp>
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
    std::array<bool,SDL_SCANCODE_COUNT> pressed_{}, sampled_{};
    std::array<bool,SDL_SCANCODE_COUNT> shortcuts_{}, textKeys_{};
    int seats_[2]{};
    bool local_ = false;
#ifdef EAGLER_NATIVE_TOUCH
    std::uint64_t lastPanel_ = 0;
#endif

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

    // A menu can own the physical key while using its launcher binding.
    // Looking up an action must not consume other pending gameplay taps.
    SDL_Scancode MappedScancode(SDL_Scancode key) const {
        if (unsigned(key) >= bindings_.size() || shortcuts_[key]) return SDL_SCANCODE_UNKNOWN;
        return static_cast<SDL_Scancode>(bindings_[key].target);
    }

    // Desktop ports opt in before forwarding events to the game. A held
    // physical Enter must stay out of remapping even if Alt is released first.
    // Room chat uses Alt release, so keep each half until its own key-up.
    bool FullscreenShortcut(const SDL_Event& event) {
        if (event.type != SDL_EVENT_KEY_DOWN && event.type != SDL_EVENT_KEY_UP) return false;
        const auto key = event.key.scancode;
        const bool alt = key == SDL_SCANCODE_LALT || key == SDL_SCANCODE_RALT;
        if (!alt && key != SDL_SCANCODE_RETURN && key != SDL_SCANCODE_KP_ENTER) return false;
        if (event.type == SDL_EVENT_KEY_UP) {
            const bool consumed = shortcuts_[key];
            shortcuts_[key] = false;
            return consumed;
        }
        if (alt) {
            if (!event.key.repeat) shortcuts_[key] = false;
            return false;
        }
        if (!event.key.repeat && (event.key.mod & SDL_KMOD_ALT) != 0) {
            shortcuts_[key] = true;
            if (event.key.mod & SDL_KMOD_LALT) shortcuts_[SDL_SCANCODE_LALT] = true;
            if (event.key.mod & SDL_KMOD_RALT) shortcuts_[SDL_SCANCODE_RALT] = true;
        }
        return shortcuts_[key];
    }

    // Decide ownership at key-down. An inactive command is a gameplay key
    // even if its command becomes available before the player lets go.
    template<class ReadRoom>
    bool RoomShortcut(const SDL_Event& event, bool managed, ReadRoom readRoom, SDL_Scancode& command) {
        if (event.type != SDL_EVENT_KEY_DOWN && event.type != SDL_EVENT_KEY_UP) return false;
        const auto key = event.key.scancode;
        if (key < SDL_SCANCODE_F7 || key > SDL_SCANCODE_F12) return false;
        if (event.type == SDL_EVENT_KEY_UP) {
            const bool consumed = shortcuts_[key];
            shortcuts_[key] = false;
            return consumed;
        }
        if (event.key.repeat) return shortcuts_[key];

        // Chat may have consumed the previous release.
        shortcuts_[key] = false;
        const auto room = readRoom();
        if (room.exiting && !room.uploading) return false;
        const bool available = room.open
            ? key == SDL_SCANCODE_F9 ||
              (key == SDL_SCANCODE_F7 && room.can_save_replay) ||
              (key >= SDL_SCANCODE_F10 && room.can_control_spectator)
            : key == SDL_SCANCODE_F8 && !managed;
        if (!available) return false;
        pressed_[key] = false;
        shortcuts_[key] = true;
        command = key;
        return true;
    }

    // A text box can take over a key already held, or close in the same
    // event batch as a new press. Block the physical source before remapping.
    void CaptureTextInput(const bool* physical) {
        pressed_.fill(false);
        if (physical) {
            for (int i = 1; i < SDL_SCANCODE_COUNT; ++i) textKeys_[i] = physical[i];
        }
    }

    void CaptureTextKey(SDL_Scancode key) {
        if (unsigned(key) >= textKeys_.size()) return;
        pressed_[key] = false;
        textKeys_[key] = true;
    }

    void Clear() {
        pressed_.fill(false);
        // A room command may itself change scenes and clear game input
        // while the physical function key is still held.
        shortcuts_[SDL_SCANCODE_RETURN] = shortcuts_[SDL_SCANCODE_KP_ENTER] = false;
        shortcuts_[SDL_SCANCODE_LALT] = shortcuts_[SDL_SCANCODE_RALT] = false;
        textKeys_.fill(false);
        seats_[0] = seats_[1] = 0;
    }

    void Handle(const SDL_Event& event) {
        if (event.type == SDL_EVENT_WINDOW_FOCUS_LOST || event.type == SDL_EVENT_WILL_ENTER_BACKGROUND)
            Clear();
        if (event.type != SDL_EVENT_KEY_DOWN || event.key.repeat ||
            unsigned(event.key.scancode) >= pressed_.size()) return;
        // The text box may have consumed the release. A fresh press after
        // closing it must also work before the next gameplay sample.
        textKeys_[event.key.scancode] = false;
#ifdef EAGLER_NATIVE_TOUCH
        // The panel can consume both down and up before the next sample.
        if (touch::CapturesInput() || !touch::KeyAllowed(event.key.scancode)) return;
        if (touch::PanelOpenedSince(lastPanel_)) pressed_.fill(false);
#endif
        pressed_[event.key.scancode] = true;
    }

    // A preview must neither consume a tap nor advance the local duel.
    const bool* Sample(const bool* physical, bool preview = false) {
        sampled_.fill(false);
        if (!preview) {
            seats_[0] = seats_[1] = 0;
#ifdef EAGLER_NATIVE_TOUCH
            if (touch::PanelOpenedSince(lastPanel_)) pressed_.fill(false);
#endif
        }
        if (physical && GameWindowCanSampleInput()) for (int i = 1; i < SDL_SCANCODE_COUNT; ++i) {
            if (shortcuts_[i] || textKeys_[i] || (!physical[i] && (preview || !pressed_[i]))) continue;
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
