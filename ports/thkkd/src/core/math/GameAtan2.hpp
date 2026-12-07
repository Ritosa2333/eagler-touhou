#pragma once
#include "core/math/OriginalFpu.hpp"

namespace kaikeidou::game_atan {
using binary_float::Number;
inline constexpr Number pi() { return original_fpu::pi(); }
inline Number first_quadrant(Number y, Number x) { return original_fpu::atan2(y, x); }
inline Number finite_atan2(std::uint64_t y_bits, std::uint64_t x_bits) {
    auto y = binary_float::binary64(y_bits), x = binary_float::binary64(x_bits);
    const bool negative_y = y.negative, negative_x = x.negative;
    y.negative = x.negative = false;
    Number result;
    if (!y.mantissa) result = negative_x ? pi() : Number{};
    else if (!x.mantissa) result = {pi().mantissa, 0, false};
    else {
        result = first_quadrant(y, x);
        if (negative_x) { result.negative = true; result = binary_float::add(pi(), result, 64); }
    }
    result.negative = negative_y;
    return result;
}
}
