// th16 原生参考用例：随机数发生器对原版黄金。
//
// 职责与生命周期：进程即用例——读取 tests/th16/golden/rng.json，逐值比对 Rng 的五种取值序列后退出。
// 原版函数锚点：0x402b70 next16 / 0x402be0 next32 / 0x402c70 unit / 0x402cb0 signed_unit / 0x402cf0 angle。
// 与相邻用例的关系：黄金与 tests/th16/harness/rng.test.mjs 同一份（Unicorn 直跑原版得到），这里证明原生 x64 / arm64
// 与 Web / WASI 位级一致；关卡（Enemy / Bullet / Item）经 AnmManager 取同一发生器。
#include "Test.hpp"

#include "game/Rng.hpp"

#include <cstring>

using namespace th16;
using namespace th16test;

namespace {
u32 bits(float value) {
    u32 out;
    std::memcpy(&out, &value, 4);
    return out;
}
}

int main() {
    Report report;
    Json root;
    std::string error;
    if (!golden("rng", root, error)) {
        std::fprintf(stderr, "%s\n", error.c_str());
        return 1;
    }
    for (const Json& sequence : root.at("sequences").array) {
        const auto seed = u16(sequence.at("seed").integer);
        Rng rng{seed};
        i32 index = 0;
        for (const Json& row : sequence.at("step32").array) {
            const u32 value = rng.next32();
            report.check(value == u32(row[0].integer) && rng.seed == u16(row[1].integer) && rng.calls == u32(row[2].integer),
                         "next32 seed " + std::to_string(seed) + " step " + std::to_string(index));
            ++index;
        }
        rng = Rng{seed};
        index = 0;
        for (const Json& row : sequence.at("step16").array) {
            const u16 value = rng.next16();
            report.check(value == u16(row[0].integer) && rng.seed == u16(row[1].integer) && rng.calls == u32(row[2].integer),
                         "next16 seed " + std::to_string(seed) + " step " + std::to_string(index));
            ++index;
        }
        Rng unit{seed}, signed_unit{seed}, angle{seed};
        const Json& expected_unit = sequence.at("unit");
        const Json& expected_signed = sequence.at("signed_unit");
        const Json& expected_angle = sequence.at("angle");
        report.check(expected_unit.array.size() == expected_signed.array.size() &&
                         expected_signed.array.size() == expected_angle.array.size(),
                     "float golden lengths seed " + std::to_string(seed));
        for (std::size_t i = 0; i < expected_unit.array.size(); ++i) {
            const u32 a = bits(unit.unit()), b = bits(signed_unit.signed_unit()), c = bits(angle.angle());
            report.check(a == u32(expected_unit[i][0].integer), "unit seed " + std::to_string(seed) + " step " + std::to_string(i));
            report.check(b == u32(expected_signed[i][0].integer),
                         "signed_unit seed " + std::to_string(seed) + " step " + std::to_string(i));
            report.check(c == u32(expected_angle[i][0].integer), "angle seed " + std::to_string(seed) + " step " + std::to_string(i));
        }
    }
    return report.exit("th16-rng");
}
