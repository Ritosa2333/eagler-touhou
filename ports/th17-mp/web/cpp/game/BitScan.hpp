#pragma once
#include "Types.hpp"
#ifdef _MSC_VER
#include <intrin.h>
#endif

namespace th17 {
// The pool scanners skip empty words before calling this function.
inline u32 trailing_zero_bits(u32 bits) noexcept {
#ifdef _MSC_VER
    unsigned long index;
    _BitScanForward(&index, bits);
    return static_cast<u32>(index);
#else
    return static_cast<u32>(__builtin_ctz(bits));
#endif
}
}
