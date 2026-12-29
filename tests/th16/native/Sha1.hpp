// th16 原生参考用例的 SHA-1：成绩文件黄金（tests/th16/golden/score-file.json）以 sha1 登记原版 0x4497e0 / 0x449a00 的写出字节。
//
// 职责与生命周期：纯函数，无状态；只编入 tests/th16/native。
// 与相邻用例的关系：score-reference.cpp 用它把移植版生成的成绩镜像折成与 node 测试（crypto.createHash）相同的摘要。
#pragma once

#include <array>
#include <cstdint>
#include <cstring>
#include <string>
#include <string_view>
#include <vector>

namespace th16test {

inline std::uint32_t rol(std::uint32_t value, unsigned bits) { return (value << bits) | (value >> (32 - bits)); }

// FIPS 180-1 SHA-1；返回 40 位小写十六进制
inline std::string sha1_hex(std::string_view bytes) {
    std::array<std::uint32_t, 5> state{0x67452301u, 0xefcdab89u, 0x98badcfeu, 0x10325476u, 0xc3d2e1f0u};
    std::vector<unsigned char> message(bytes.begin(), bytes.end());
    const std::uint64_t length = std::uint64_t(bytes.size()) * 8;
    message.push_back(0x80);
    while (message.size() % 64 != 56) message.push_back(0);
    for (int shift = 56; shift >= 0; shift -= 8) message.push_back(static_cast<unsigned char>(length >> shift));
    for (std::size_t offset = 0; offset < message.size(); offset += 64) {
        std::array<std::uint32_t, 80> w{};
        for (int i = 0; i < 16; ++i) {
            const unsigned char* p = message.data() + offset + i * 4;
            w[size_t(i)] = std::uint32_t(p[0]) << 24 | std::uint32_t(p[1]) << 16 | std::uint32_t(p[2]) << 8 |
                            std::uint32_t(p[3]);
        }
        for (int i = 16; i < 80; ++i) w[size_t(i)] = rol(w[size_t(i - 3)] ^ w[size_t(i - 8)] ^ w[size_t(i - 14)] ^ w[size_t(i - 16)], 1);
        std::uint32_t a = state[0], b = state[1], c = state[2], d = state[3], e = state[4];
        for (int i = 0; i < 80; ++i) {
            std::uint32_t f = 0, k = 0;
            if (i < 20) { f = (b & c) | (~b & d); k = 0x5a827999u; }
            else if (i < 40) { f = b ^ c ^ d; k = 0x6ed9eba1u; }
            else if (i < 60) { f = (b & c) | (b & d) | (c & d); k = 0x8f1bbcdcu; }
            else { f = b ^ c ^ d; k = 0xca62c1d6u; }
            const std::uint32_t temp = rol(a, 5) + f + e + k + w[size_t(i)];
            e = d;
            d = c;
            c = rol(b, 30);
            b = a;
            a = temp;
        }
        state[0] += a;
        state[1] += b;
        state[2] += c;
        state[3] += d;
        state[4] += e;
    }
    static constexpr char digits[] = "0123456789abcdef";
    std::string hex;
    for (std::uint32_t word : state)
        for (int shift = 28; shift >= 0; shift -= 4) hex.push_back(digits[(word >> shift) & 15]);
    return hex;
}
}
