#pragma once

#include <array>
#include <cstdint>

namespace th03::runtime_font {
// Render just the requested character from the host's current font. The two
// 8-pixel halves of a full-width cell are consecutive 16-byte columns.
using Cell = std::array<std::uint8_t, 32>;
using Render = void (*)(unsigned code, bool unicode, std::uint8_t* cell);
struct Entry {
    unsigned code = 0;
    Cell cell{};
};
inline Render render = nullptr;
inline std::array<Entry, 256> cache{};

inline void Install(Render callback) {
    render = callback;
    cache = {};
}

inline const Cell& Glyph(unsigned code, bool unicode = false) {
    const auto key = unicode ? code + 0x110000 : code;
    auto& item = cache[key % cache.size()];
    if (item.code != key) {
        item = {key, {}};
        render(code, unicode, item.cell.data());
    }
    return item.cell;
}

inline unsigned ShiftJis(unsigned jis) {
    const auto row = jis >> 8, col = jis & 255;
    const auto lead = (row - 0x21) / 2 + (row < 0x5f ? 0x81 : 0xc1);
    const auto trail = col + (row % 2 ? (col < 0x60 ? 0x1f : 0x20) : 0x7e);
    return (lead << 8) | trail;
}
}
