#pragma once
#include <cstdint>
#include <cstdlib>
#if defined(_MSC_VER) && !defined(__clang__)
#include <intrin.h>
#endif

namespace eagler::compiler {
[[noreturn]] inline void Trap() noexcept {
#if defined(__clang__) || defined(__GNUC__)
    __builtin_trap();
#else
    std::abort();
#endif
}

[[noreturn]] inline void Unreachable() noexcept {
#if defined(__clang__) || defined(__GNUC__)
    __builtin_unreachable();
#elif defined(_MSC_VER)
    __assume(0);
#else
    std::abort();
#endif
}

// The caller must provide a nonzero value, as with __builtin_ctz.
inline unsigned TrailingZeros32(std::uint32_t value) noexcept {
#if defined(__clang__) || defined(__GNUC__)
    return __builtin_ctz(value);
#elif defined(_MSC_VER)
    unsigned long index;
    _BitScanForward(&index, static_cast<unsigned long>(value));
    return static_cast<unsigned>(index);
#else
    unsigned count = 0;
    while ((value & 1u) == 0) { value >>= 1; ++count; }
    return count;
#endif
}

// The integer-to-extended conversion checks zero before calling this.
inline unsigned LeadingZeros64(std::uint64_t value) noexcept {
#if defined(__clang__) || defined(__GNUC__)
    return __builtin_clzll(value);
#elif defined(_MSC_VER) && (defined(_M_X64) || defined(_M_ARM64))
    unsigned long index;
    _BitScanReverse64(&index, value);
    return 63u - static_cast<unsigned>(index);
#else
    unsigned count = 0;
    while ((value & (std::uint64_t(1) << 63)) == 0) { value <<= 1; ++count; }
    return count;
#endif
}
}
