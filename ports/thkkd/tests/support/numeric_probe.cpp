#include "core/math/GameMath.hpp"
#include "core/math/BinaryFloat32.hpp"
#include "core/math/FiniteDivide.hpp"
#include "core/math/FiniteSqrt.hpp"
#include "core/stages/OmniverseAcos.hpp"
#include <cstddef>
#include <cstdint>

namespace {
std::uint32_t read32(const unsigned char* p) {
    return std::uint32_t(p[0]) | (std::uint32_t(p[1]) << 8) | (std::uint32_t(p[2]) << 16) | (std::uint32_t(p[3]) << 24);
}
std::uint64_t read64(const unsigned char* p) { return read32(p) | (std::uint64_t(read32(p + 4)) << 32); }
void write64(unsigned char* p, std::uint64_t value) {
    for (unsigned i = 0; i < 8; ++i) p[i] = static_cast<unsigned char>(value >> (i * 8));
}
}

extern "C" void thkkd_numeric_evaluate(const unsigned char* input, unsigned char* output, std::size_t count) {
    using namespace kaikeidou;
    RecoveredGameMath math;
    for (std::size_t i = 0; i < count; ++i) {
        const auto* record = input + i * 32;
        const auto operation = read32(record), precision = read32(record + 4);
        const auto a = read64(record + 8), b = read64(record + 16), offset = read64(record + 24);
        binary_float::Number result;
        std::uint64_t stored = 0;
        switch (operation) {
        case 0: result = math.atan2(a, b); break;
        case 1: result = binary_float::add(binary_float::binary64(a), binary_float::binary64(b), precision); break;
        case 2: {
            auto right = binary_float::binary64(b);
            right.negative = !right.negative;
            result = binary_float::add(binary_float::binary64(a), right, precision);
            break;
        }
        case 3: result = binary_float::multiply(binary_float::binary64(a), binary_float::binary64(b), precision); break;
        case 4: result = binary_float::divide(binary_float::binary64(a), binary_float::binary64(b), precision); break;
        case 5: result = finite_square_root(a, precision); break;
        case 6: result = binary_float::finite_binary32(static_cast<std::uint32_t>(a)); break;
        case 7: result = binary_float::binary64(a); break;
        case 8: result = math.sine(a); break;
        case 9: result = math.cosine(a); break;
        case 10:
            stored = omniverse_acos_bits(a);
            if ((stored & 0x7ff0000000000000ull) != 0x7ff0000000000000ull) result = binary_float::binary64(stored);
            break;
        }
        if (operation == 0) stored = binary_float::to_binary64(binary_float::add(result, binary_float::binary64(offset), precision));
        else if (operation == 7) stored = binary_float::to_binary32(result);
        else if (operation != 10) stored = binary_float::to_binary64(result);
        auto* target = output + i * 24;
        write64(target, stored);
        write64(target + 8, result.mantissa);
        write64(target + 16, std::uint32_t(result.mantissa ? result.exponent : 0) | (std::uint64_t(result.negative) << 32));
    }
}

#ifndef THKKD_NUMERIC_LIBRARY
#include <iostream>
#include <iterator>
#include <vector>
#ifdef _WIN32
#include <fcntl.h>
#include <io.h>
#endif
int main() {
#ifdef _WIN32
    _setmode(_fileno(stdin), _O_BINARY);
    _setmode(_fileno(stdout), _O_BINARY);
#endif
    const std::vector<unsigned char> input{std::istreambuf_iterator<char>(std::cin), std::istreambuf_iterator<char>()};
    if (input.size() % 32) return 2;
    std::vector<unsigned char> output(input.size() / 32 * 24);
    thkkd_numeric_evaluate(input.data(), output.data(), input.size() / 32);
    std::cout.write(reinterpret_cast<const char*>(output.data()), output.size());
}
#endif
