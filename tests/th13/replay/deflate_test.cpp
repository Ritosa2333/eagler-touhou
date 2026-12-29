#include "harness/test_framework.hpp"

#include "deflate_golden.hpp"
#include "game/ReplayFile.hpp"
#include "samples.hpp"

#include <cstdio>
#include <vector>

namespace {
using th13::u32;
using th13::u8;

using th13test::pattern_bytes;

TEST(deflate_matches_original_on_unicorn_golden_vectors) {
    for (std::size_t i = 0; i < deflate_golden::kCaseCount; ++i) {
        const auto& item = deflate_golden::kCases[i];
        const std::vector<u8> packed = th13::ReplayFile::deflate(item.plain, item.plain_size);
        CHECK_EQ(packed.size(), item.packed_size);
        bool equal = packed.size() == item.packed_size;
        for (std::size_t b = 0; equal && b < item.packed_size; ++b) {
            if (packed[b] != item.packed[b]) equal = false;
        }
        if (!equal && item.packed_size > 0) {
            std::printf(
                "# first divergence in %s at byte %zu: got 0x%02X want 0x%02X\n", item.name,
                [&] {
                    for (std::size_t b = 0; b < item.packed_size; ++b) {
                        if (b >= packed.size() || packed[b] != item.packed[b]) return b;
                    }
                    return item.packed_size;
                }(),
                packed.size() > 0 ? packed[0] : 0, item.packed[0]);
        }
        CHECK(equal);
    }
}

TEST(deflate_empty_input_is_single_zero_byte) {
    const std::vector<u8> packed = th13::ReplayFile::deflate(nullptr, 0);
    CHECK_EQ(packed.size(), size_t(1));
    CHECK_EQ(packed[0], u8(0x00));
}

TEST(deflate_is_self_resetting_across_calls) {
    const std::vector<u8> data = pattern_bytes(3000, 42);
    const std::vector<u8> first = th13::ReplayFile::deflate(data.data(), data.size());
    for (int round = 0; round < 3; ++round) {
        th13::ReplayFile::deflate(nullptr, 0);
        const std::vector<u8> again = th13::ReplayFile::deflate(data.data(), data.size());
        CHECK(again == first);
    }
}

TEST(deflate_inflate_roundtrip_synthetic) {
    const std::vector<u8> data = pattern_bytes(70000, 7);
    const std::vector<u8> packed = th13::ReplayFile::deflate(data.data(), data.size());
    std::vector<u8> out;
    CHECK(th13::ReplayFile::inflate(packed.data(), packed.size(), out, data.size()));
    CHECK(out == data);
}

bool decode_sample(const char* path, th13::ReplayFile& replay, std::vector<u8>& packed) {
    std::vector<u8> bytes;
    if (!th13test::read_replay(path, bytes)) return false;
    if (!replay.decode(bytes.data(), bytes.size())) return false;
    if (bytes.size() < size_t(replay.comp_size) + 0x24) return false;
    packed.assign(bytes.begin() + ptrdiff_t(0x24), bytes.begin() + ptrdiff_t(0x24 + replay.comp_size));
    th13::ReplayFile::xor_decrypt(packed.data(), packed.size(), 0x5C, 0xE1, 0x400);
    th13::ReplayFile::xor_decrypt(packed.data(), packed.size(), 0x7D, 0x3A, 0x100);
    return true;
}

std::vector<u8> rebuild_plain(const th13::ReplayFile& replay) {
    std::vector<u8> plain = replay.top_header;
    for (const th13::ReplayStage& stage : replay.stages) {
        plain.insert(plain.end(), stage.header.begin(), stage.header.end());
        plain.insert(plain.end(), stage.input.begin(), stage.input.end());
        plain.insert(plain.end(), stage.events.begin(), stage.events.end());
    }
    return plain;
}

TEST(deflate_reproduces_real_replay_packed_stream) {
    for (const char* path : th13test::replay_samples) {
        th13::ReplayFile replay;
        std::vector<u8> packed;
        if (!decode_sample(path, replay, packed)) {
            std::printf("# missing or undecodable sample: %s\n", path);
            CHECK(false);
            continue;
        }
        std::vector<u8> plain = rebuild_plain(replay);
        CHECK_EQ(plain.size(), size_t(replay.uncomp_size));
        const std::vector<u8> compressed = th13::ReplayFile::deflate(plain.data(), plain.size());
        bool equal = compressed.size() == packed.size();
        size_t diverge = packed.size();
        for (size_t b = 0; b < compressed.size() && b < packed.size(); ++b) {
            if (compressed[b] != packed[b]) {
                diverge = b;
                equal = false;
                break;
            }
        }
        if (!equal) {
            std::printf("# %s: packed %zu bytes, deflate %zu bytes, first divergence %zu\n", path, packed.size(),
                        compressed.size(), diverge);
        }
        CHECK(equal);
        std::vector<u8> restored;
        CHECK(th13::ReplayFile::inflate(compressed.data(), compressed.size(), restored, plain.size()));
        CHECK(restored == plain);
    }
}

}

int main() { return th13test::run_all("ReplayFile::deflate 0x458c30"); }
