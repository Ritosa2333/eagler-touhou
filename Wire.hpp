#pragma once
#include "Versus.hpp"

namespace th19::native {
inline void put(Packet &p, unsigned at, Word n, unsigned size = 4) {
    for (unsigned i = 0; i < size; ++i)
        p[at + i] = std::uint8_t(n >> (8 * i));
}
inline Word get(const Packet &p, unsigned at, unsigned size = 4) {
    Word n = 0;
    for (unsigned i = 0; i < size; ++i)
        n |= Word(p[at + i]) << (8 * i);
    return n;
}
} // namespace th19::native
