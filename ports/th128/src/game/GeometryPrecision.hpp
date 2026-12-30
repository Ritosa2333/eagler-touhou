#pragma once

#include <algorithm>
#include <bit>
#include <cstdint>
#include <limits>

namespace th128::geometry {

// These two geometry helpers round each x87 operation to 64 significant bits
// before storing a binary32 result. Inputs are finite and bounded by the game.
// Windows long double has 53 bits, and the Web and ARM ABIs can have 113.
class Extended {
    using Word = std::uint64_t;
    static constexpr Word top = Word{1} << 63;

    // Magnitude = significand * 2^exponent. The top bit is set except at zero.
    Word significand;
    int exponent;
    bool negative;

    Extended(Word bits, int power, bool sign) noexcept
        : significand(bits), exponent(power), negative(sign) {}

    static bool roundUp(Word kept, Word discarded) noexcept {
        return discarded > top || (discarded == top && (kept & 1));
    }

    static Extended rounded(Word high, Word low, int power, bool sign) noexcept {
        if (!high) {
            if (!low) return {0, 0, false};
            high = low;
            low = 0;
            power -= 64;
        }
        if (const int shift = std::countl_zero(high)) {
            high = (high << shift) | (low >> (64 - shift));
            low <<= shift;
            power -= shift;
        }
        if (roundUp(high, low) && ++high == 0) {
            high = top;
            ++power;
        }
        return {high, power, sign};
    }

public:
    explicit Extended(float value) noexcept {
        static_assert(std::numeric_limits<float>::is_iec559 && std::numeric_limits<float>::digits == 24);
        const auto bits = std::bit_cast<std::uint32_t>(value);
        const int field = (bits >> 23) & 255;
        significand = (bits & 0x7fffff) | (field ? 0x800000 : 0);
        negative = (bits >> 31) != 0;
        const int shift = significand ? std::countl_zero(significand) : 0;
        significand <<= shift;
        exponent = std::max(1, field) - 150 - shift;
    }

    bool smallerMagnitude(Extended other) const noexcept {
        if (!significand || !other.significand) return significand < other.significand;
        return exponent == other.exponent ? significand < other.significand : exponent < other.exponent;
    }

    friend Extended operator+(Extended a, Extended b) noexcept {
        if (a.smallerMagnitude(b)) std::swap(a, b);
        if (!b.significand) {
            if (!a.significand) a.negative = a.negative && b.negative;
            return a;
        }
        const int gap = a.exponent - b.exponent;
        // Subtracting just over half a unit below a power of two can change
        // its last bit even at a gap of 65. Farther terms cannot affect it.
        if (gap > 65) return a;
        const Word high = gap < 64 ? b.significand >> gap : 0;
        const Word low = gap == 65 ? (b.significand >> 1) | (b.significand & 1)
                                  : gap ? b.significand << (64 - gap) : 0;
        if (a.negative != b.negative) {
            return rounded(a.significand - high - (low != 0), Word{0} - low, a.exponent, a.negative);
        }
        const Word sum = a.significand + high;
        if (sum < a.significand) {
            return rounded(top | (sum >> 1), (sum << 63) | (low >> 1), a.exponent + 1, a.negative);
        }
        return rounded(sum, low, a.exponent, a.negative);
    }

    friend Extended operator-(Extended a, Extended b) noexcept {
        b.negative = !b.negative;
        return a + b;
    }

    friend Extended operator*(Extended a, Extended b) noexcept {
        const bool sign = a.negative != b.negative;
        if (!a.significand || !b.significand) return {0, 0, sign};
        // Four 32-bit products preserve the low word on toolchains without a
        // native 128-bit integer.
        constexpr Word mask = 0xffffffff;
        const Word ah = a.significand >> 32, al = a.significand & mask;
        const Word bh = b.significand >> 32, bl = b.significand & mask;
        const Word ll = al * bl, hl = ah * bl, lh = al * bh;
        const Word mid = (ll >> 32) + (hl & mask) + (lh & mask);
        const Word high = ah * bh + (hl >> 32) + (lh >> 32) + (mid >> 32);
        return rounded(high, (mid << 32) | (ll & mask), a.exponent + b.exponent + 64, sign);
    }

    float stored() const noexcept {
        const std::uint32_t sign = negative ? 0x80000000u : 0;
        // Subnormals use a fixed step of 2^-149. Round once, including ties
        // at zero and carries into the next exponent.
        const int shift = std::max(40, -149 - exponent);
        if (!significand || shift > 64) return std::bit_cast<float>(sign);
        auto kept = shift == 64 ? 0u : static_cast<std::uint32_t>(significand >> shift);
        if (roundUp(kept, significand << (64 - shift))) ++kept;
        const auto scale = static_cast<std::uint32_t>(exponent + shift + 149);
        return std::bit_cast<float>(sign | ((scale << 23) + kept));
    }
};

} // namespace th128::geometry
