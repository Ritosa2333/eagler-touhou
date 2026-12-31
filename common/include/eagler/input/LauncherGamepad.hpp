#pragma once

#include <SDL3/SDL.h>
#ifndef __EMSCRIPTEN__
#include <eagler/input/SdlWindowInput.hpp>
#include <algorithm>
#include <array>
#include <cstdlib>
#include <sstream>
#include <string>
#include <vector>
#ifdef EAGLER_NATIVE_TOUCH
#include <eagler/input/NativeTouch.hpp>
#endif
#endif

namespace eagler::input {
#ifndef __EMSCRIPTEN__
// Keep a stable ordinal for identical devices across hotplug. An unplugged
// seat stays neutral until its own controller returns and all buttons are up.
class LauncherGamepads {
    struct Control {
        int action, index, direction;
        bool Active(SDL_Gamepad* device, int threshold) const {
            constexpr SDL_GamepadButton buttons[]{
                SDL_GAMEPAD_BUTTON_SOUTH, SDL_GAMEPAD_BUTTON_EAST,
                SDL_GAMEPAD_BUTTON_WEST, SDL_GAMEPAD_BUTTON_NORTH,
                SDL_GAMEPAD_BUTTON_LEFT_SHOULDER, SDL_GAMEPAD_BUTTON_RIGHT_SHOULDER,
                SDL_GAMEPAD_BUTTON_INVALID, SDL_GAMEPAD_BUTTON_INVALID,
                SDL_GAMEPAD_BUTTON_BACK, SDL_GAMEPAD_BUTTON_START,
                SDL_GAMEPAD_BUTTON_LEFT_STICK, SDL_GAMEPAD_BUTTON_RIGHT_STICK,
                SDL_GAMEPAD_BUTTON_DPAD_UP, SDL_GAMEPAD_BUTTON_DPAD_DOWN,
                SDL_GAMEPAD_BUTTON_DPAD_LEFT, SDL_GAMEPAD_BUTTON_DPAD_RIGHT,
            };
            constexpr SDL_GamepadAxis axes[]{SDL_GAMEPAD_AXIS_LEFTX, SDL_GAMEPAD_AXIS_LEFTY,
                SDL_GAMEPAD_AXIS_RIGHTX, SDL_GAMEPAD_AXIS_RIGHTY};
            if (direction) return direction * SDL_GetGamepadAxis(device,axes[index]) >= threshold;
            if (index == 6 || index == 7)
                return SDL_GetGamepadAxis(device,index == 6 ? SDL_GAMEPAD_AXIS_LEFT_TRIGGER :
                    SDL_GAMEPAD_AXIS_RIGHT_TRIGGER) >= threshold;
            return SDL_GetGamepadButton(device,buttons[index]);
        }
    };

    struct Seat {
        unsigned vendor = 0, product = 0, ordinal = 0;
        int threshold = 0;
        std::string name;
        std::vector<Control> controls;
        std::vector<SDL_JoystickID> matches;
        SDL_Gamepad* device = nullptr;
        SDL_JoystickID joystick = 0;
        bool blocked = true;
#ifdef EAGLER_NATIVE_TOUCH
        std::uint64_t lastPanel = 0;
#endif

        bool Accept(bool active, bool allowed) {
#ifdef EAGLER_NATIVE_TOUCH
            if (touch::PanelOpenedSince(lastPanel)) blocked = true;
            allowed = allowed && !touch::CapturesInput();
#endif
            if (!allowed || !GameWindowCanSampleInput()) blocked = true;
            else if (!active) blocked = false;
            return !blocked;
        }

        void Read(const char* config) {
            if (!config || !*config) return;
            std::istringstream in(config);
            unsigned count;
            if (!(in >> vendor >> product >> ordinal >> threshold >> count) ||
                count > 48 || threshold < 1 || threshold > 32767) return;
            for (unsigned i = 0; i < count; ++i) {
                Control c{};
                if (!(in >> c.action >> c.index >> c.direction) ||
                    unsigned(c.action) >= 12 || c.direction < -1 || c.direction > 1 ||
                    unsigned(c.index) >= (c.direction ? 4u : 16u)) return;
                controls.push_back(c);
            }
            std::getline(in >> std::ws,name);
        }

        void Add(SDL_JoystickID id, SDL_JoystickID occupied) {
            if (name.empty() || !SDL_IsGamepad(id)) return;
            if (vendor && product) {
                if (vendor != SDL_GetGamepadVendorForID(id) || product != SDL_GetGamepadProductForID(id)) return;
            } else {
                const auto* gamepad = SDL_GetGamepadNameForID(id);
                const auto* joystick = SDL_GetJoystickNameForID(id);
                if ((!gamepad || name != gamepad) && (!joystick || name != joystick)) return;
            }
            if (std::find(matches.begin(),matches.end(),id) != matches.end()) return;
            auto slot = std::find(matches.begin(),matches.end(),0);
            const auto index = static_cast<unsigned>(slot - matches.begin());
            if (slot == matches.end()) matches.push_back(id);
            else *slot = id;
            if (index == ordinal && id != occupied) device = SDL_OpenGamepad(id);
        }

        void Remove(SDL_JoystickID id) {
            if (device && (!id || (ordinal < matches.size() && matches[ordinal] == id))) {
                SDL_CloseGamepad(device);
                device = nullptr;
                blocked = true;
            }
            if (!id) { matches.clear(); joystick = 0; }
            else std::replace(matches.begin(),matches.end(),id,SDL_JoystickID{});
        }
    };

    std::array<Seat,2> seats_{};
    bool enabled_, menu_ = false;

public:
    LauncherGamepads(const char* first, const char* second)
        : enabled_((first && *first) || (second && *second)) {
        seats_[0].Read(first);
        seats_[1].Read(second);
    }
    LauncherGamepads(const LauncherGamepads&) = delete;
    LauncherGamepads& operator=(const LauncherGamepads&) = delete;

    bool Enabled() const { return enabled_; }

    bool Add(SDL_JoystickID id) {
        if (!enabled_) return false;
        for (int i = 0; i < 2; ++i) {
            const auto other = seats_[1-i].device;
            seats_[i].Add(id,other ? SDL_GetGamepadID(other) : 0);
        }
        return true;
    }

    void Close() {
        menu_ = false;
        for (auto& seat : seats_) seat.Remove(0);
    }

    void Handle(const SDL_Event& event) {
        if (event.type == SDL_EVENT_WINDOW_FOCUS_LOST || event.type == SDL_EVENT_WILL_ENTER_BACKGROUND)
            for (auto& seat : seats_) seat.blocked = true;
        if (!enabled_) return;
        if (event.type == SDL_EVENT_GAMEPAD_ADDED) Add(event.gdevice.which);
        if (event.type == SDL_EVENT_GAMEPAD_REMOVED)
            for (auto& seat : seats_) seat.Remove(event.gdevice.which);
    }

    // Titles with their own bindings supply the active state after applying
    // their dead zones. Each slot must return to neutral independently.
    bool AcceptJoystick(SDL_JoystickID id, bool active, bool allowed, unsigned index = 0) {
        if (menu_ || enabled_ || !id || index >= seats_.size()) return false;
        auto& seat = seats_[index];
        if (seat.joystick != id) {
            seat.joystick = id;
            seat.blocked = true;
        }
        return seat.Accept(active, allowed);
    }

    // Both handoffs require neutral, even if the game skipped all physical
    // samples during a network stall. A menu uses only the mapped first pad.
    void CaptureMenu(bool capture) {
        if (menu_ == capture) return;
        menu_ = capture;
        for (auto& seat : seats_) seat.blocked = true;
    }

    int MenuButtons(bool focused = GameWindowHasFocus()) {
        return menu_ && enabled_ ? ReadButtons(seats_[0],focused) : 0;
    }

    int Sample(unsigned index, bool allowed) {
        if (!enabled_) return -1;
        if (menu_ || index >= seats_.size()) return 0;
        return ReadButtons(seats_[index],allowed);
    }

private:
    static int ReadButtons(Seat& seat, bool allowed) {
        if (!allowed || !seat.device || !SDL_GamepadConnected(seat.device)) {
            seat.blocked = true;
            return 0;
        }
        int bits = 0;
        for (const auto& control : seat.controls)
            if (control.Active(seat.device,seat.threshold)) bits |= 1 << control.action;
        return seat.Accept(bits != 0, allowed) ? bits : 0;
    }
};

inline LauncherGamepads& Gamepads() {
    static LauncherGamepads pads(std::getenv("EAGLER_PAD_0"),std::getenv("EAGLER_PAD_1"));
    return pads;
}

inline bool JoystickAllowed(SDL_Joystick* device, bool active, unsigned index = 0) {
    return Gamepads().AcceptJoystick(SDL_GetJoystickID(device),active,SDL_GetKeyboardFocus() != nullptr,index);
}
#endif

inline bool ClaimGamepad(SDL_JoystickID id) {
#ifdef __EMSCRIPTEN__
    (void)id;
    return false;
#else
    return Gamepads().Add(id);
#endif
}

inline void CloseGamepads() {
#ifndef __EMSCRIPTEN__
    Gamepads().Close();
#endif
}

inline int GameplayPad(int hosted, unsigned seat = 0) {
#ifdef __EMSCRIPTEN__
    (void)seat;
    return hosted;
#else
    (void)hosted;
    return Gamepads().Enabled() ? Gamepads().Sample(seat,SDL_GetKeyboardFocus() != nullptr) : -1;
#endif
}
} // namespace eagler::input
