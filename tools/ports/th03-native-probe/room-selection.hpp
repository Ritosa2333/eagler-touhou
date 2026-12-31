#pragma once
#include <cstdint>

namespace th03::room_selection {
struct Seat {
    std::uint8_t character;
    bool locked, alternate, hide_portrait;
    int x, y;
};
inline Seat seats[2];
inline bool active = false, ready = false;
}
