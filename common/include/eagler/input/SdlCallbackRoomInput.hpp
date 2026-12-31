#pragma once

#include <eagler/input/LauncherKeyboard.hpp>
#include <eagler/input/NativeTouch.hpp>
#include <eagler/overlay/RoomChat.hpp>
#include <cstdint>
#include <utility>

namespace eagler::input {

// A callback tick can sample ahead without advancing, or retry an old
// capture without reading any controls. Only the latter needs a menu poll.
class SdlCallbackRoomInput {
    overlay::RoomMenuBindings keys_;
    bool sampled_ = false;

    std::uint16_t Filter(std::uint16_t held) const {
        return overlay::FilterRoomMenuInput(overlay::RoomChatCapturesKeyboard() ? 0 : held, keys_);
    }

public:
    explicit constexpr SdlCallbackRoomInput(overlay::RoomMenuBindings keys) : keys_(keys) {}

    std::uint16_t Capture(std::uint16_t held) {
        sampled_ = true;
        return Filter(held);
    }

    void FinishTick(bool advanced, std::uint16_t (*preview)(const bool*)) {
        if (std::exchange(sampled_, false) || advanced || !overlay::RoomMenuOpen()) return;
        // Leave latched taps and touch pulses for the next gameplay capture.
        const bool* physical = touch::CapturesInput() ? nullptr : SDL_GetKeyboardState(nullptr);
        Filter(preview(Keyboard().Sample(physical, true)));
    }
};

}
