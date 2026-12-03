#pragma once
#include <cstdint>

namespace th128::record {
inline constexpr unsigned kSpellTimeOffset = 0x30;
inline constexpr unsigned kSpellTimeEntries = 20;
inline constexpr unsigned kMissingSpellTime = 99999;

// Original stage header words store obfuscated seconds, hundredths and their sum.
inline constexpr unsigned decodeSpellTime(std::int32_t word) {
    if (word < 0) return kMissingSpellTime;
    const unsigned seconds = (word / 100 % 1000 + 934) % 1000;
    const unsigned hundredths = (word % 100 + 67) % 100;
    if (unsigned(word / 100000) != seconds + hundredths + 22) return kMissingSpellTime;
    return seconds * 100 + hundredths;
}

inline constexpr std::uint32_t encodeSpellTime(unsigned centiseconds) {
    const auto seconds = centiseconds / 100;
    const auto hundredths = centiseconds % 100;
    return (seconds + hundredths + 22) * 100000
        + (seconds + 66) % 1000 * 100 + (hundredths + 33) % 100;
}
}
