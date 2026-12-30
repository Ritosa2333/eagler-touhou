#pragma once
#include <array>
#include <cstdint>

namespace eagler::input {

// A physical DOWN that was never sampled can still produce one short
// action. Start the grace interval at UP, not at the beginning of a hold.
// Inspecting a pending action must not consume it: a room may pump the
// network several times before it actually accepts a new input frame.
class BrowserKeyTaps {
    struct Press {
        std::uint32_t buttons = 0;
        double released = -1;
    };
    std::array<Press,256> keys_{};
    bool released_ = false;
public:
    // Keep normal holds intact, including virtual keys. Translate just the
    // accepted physical edge with the title's own canonical keyboard map.
    template<class Map, class Translate>
    void Set(Map& map, unsigned scan, bool down, bool eligible, double nowMs,
             Translate translate, std::uint32_t actionMask) {
        for (auto& key : map) {
            if (key.scan != scan || key.hosted == down) continue;
            key.hosted = down;
            if (scan >= keys_.size()) continue;
            auto& press = keys_[scan];
            if (!eligible) {
                press = {};
            } else if (down) {
                bool keys[256]{};
                if (key.vk < 256) keys[key.vk] = true;
                if (key.vk == 160 || key.vk == 161) keys[16] = true;
                press = {translate(keys) & actionMask, -1};
            } else if (press.buttons && press.released < 0) {
                press.released = nowMs;
                released_ = true;
            }
        }
    }

    void Clear() {
        keys_ = {};
        released_ = false;
    }

    std::uint32_t Pending(double nowMs) const {
        if (!released_) return 0;
        std::uint32_t buttons = 0;
        for (const auto& key : keys_) {
            const double age = nowMs - key.released;
            if (key.released >= 0 && age >= 0 && age <= 150) buttons |= key.buttons;
        }
        return buttons;
    }
};

} // namespace eagler::input
