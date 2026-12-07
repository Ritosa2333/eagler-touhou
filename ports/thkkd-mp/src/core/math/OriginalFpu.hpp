#pragma once
#include "core/math/BinaryFloat.hpp"
#include <cstddef>
#include <cstdint>

namespace kaikeidou::original_fpu {
namespace detail {
#include "core/math/x87/Software.inc"
}
inline constexpr binary_float::Number pi() { return {0xc90fdaa22168c235ull, 1, false}; }
inline detail::softfloat_status_t status() {
    detail::softfloat_status_t result{};
    result.softfloat_exceptionMasks = 0x3f;
    result.extF80_roundingPrecision = 80;
    return result;
}
inline detail::extFloat80_t encode(binary_float::Number value) {
    return detail::packToExtF80(value.negative, value.mantissa ? static_cast<std::uint16_t>(value.exponent + 16383) : 0, value.mantissa);
}
inline binary_float::Number decode(detail::extFloat80_t value) {
    return {value.signif, value.signif ? static_cast<int>(value.signExp & 0x7fff) - 16383 : 0, (value.signExp >> 15) != 0};
}
inline binary_float::Number atan2(binary_float::Number y, binary_float::Number x) {
    auto mode = status();
    return decode(detail::fpatan(encode(x), encode(y), mode));
}
inline binary_float::Number trigonometric(std::uint64_t argument, bool cosine) {
    auto mode = status();
    auto value = encode(binary_float::binary64(argument));
    if ((value.signExp & 0x7fff) >= 0x403e) {
        const auto divisor = detail::packToExtF80(false, 0x403e, 0xc90fdaa22168c235ull);
        detail::extFloat80_t reduced;
        std::uint64_t quotient;
        while (detail::floatx80_ieee754_remainder(value, divisor, reduced, quotient, &mode)) value = reduced;
        value = reduced;
    }
    if (cosine) detail::fcos(value, mode);
    else detail::fsin(value, mode);
    return decode(value);
}
}
