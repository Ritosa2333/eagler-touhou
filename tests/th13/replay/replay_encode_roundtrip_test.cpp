#include "harness/test_framework.hpp"

#include "recording.hpp"
#include "samples.hpp"

#include <cstdio>
#include <vector>

namespace {
using namespace th13;

struct RebuildResult {
    bool decoded = false;
    bool fed = false;
    bool encoded = false;
    bool equal = false;
    size_t file_size = 0;
    size_t out_size = 0;
    size_t divergence = 0;
};

RebuildResult rebuild_and_encode(const char* path) {
    RebuildResult result;
    std::vector<u8> bytes;
    if (!th13test::read_replay(path, bytes)) return result;
    result.file_size = bytes.size();
    ReplayFile file;
    if (!file.decode(bytes.data(), bytes.size())) return result;
    result.decoded = true;

    ReplayRecorder recorder;
    ReplaySaveMeta meta;
    if (!th13test::prepare_recording(file, recorder, meta)) return result;
    result.fed = true;
    std::vector<u8> out;
    if (!recorder.encode(out, file.player_name, file.score, meta)) return result;
    result.encoded = true;
    result.out_size = out.size();
    const size_t common = out.size() < bytes.size() ? out.size() : bytes.size();
    result.divergence = common;
    for (size_t b = 0; b < common; ++b) {
        if (out[b] != bytes[b]) {
            result.divergence = b;
            break;
        }
    }
    result.equal = out.size() == bytes.size() && result.divergence == out.size();
    if (!result.equal) {
        const size_t at = result.divergence;
        std::printf("#   bytes at %zu: got", at);
        for (size_t b = at; b < out.size() && b < at + 24; ++b)
            std::printf(" %02X", out[b]);
        std::printf("\n#               want");
        for (size_t b = at; b < bytes.size() && b < at + 24; ++b)
            std::printf(" %02X", bytes[b]);
        std::printf("\n");
    }
    return result;
}

TEST(encoded_replay_is_byte_identical_to_original_file) {
    for (const char* path : th13test::replay_samples) {
        const RebuildResult r = rebuild_and_encode(path);
        std::printf("# %-38s decoded=%d fed=%d encoded=%d size=%zu vs %zu first_diff=%zu\n", path,
                    int(r.decoded), int(r.fed), int(r.encoded), r.out_size, r.file_size, r.divergence);
        CHECK(r.decoded);
        CHECK(r.fed);
        CHECK(r.encoded);
        CHECK(r.equal);
    }
}

TEST(append_eof_roundtrips_through_decode) {
    SessionState source;
    source.stage = 1;
    HudPlayerState player;
    HudScoreState score;
    ReplayRecorder recorder;
    CHECK(recorder.start(ReplayRecorder::top_snapshot(source)));
    CHECK(recorder.begin_stage(ReplayRecorder::stage_snapshot(source, player, score, 42, 0, 51200, false)));
    for (u32 i = 0; i < 30; ++i) {
        GameInput input;
        input.held = u32(i % 7);
        CHECK(recorder.record(input, u8(60)));
    }
    ReplaySaveMeta meta;
    meta.append_eof = true;
    std::vector<u8> bytes;
    CHECK(recorder.encode(bytes, "EOFTEST", 100, meta));
    ReplayFile file;
    CHECK(file.decode(bytes.data(), bytes.size()));
    CHECK_EQ(file.stages[0].frame_count, 31u);
    CHECK_EQ(u32(file.stages[0].input.size()), 31u * 6);
    CHECK_EQ(file.stages[0].events.size(), size_t(1));
    const ReplayFrame last = file.stages[0].frame(30);
    CHECK(last.eof());
    CHECK_EQ(file.stages[0].slow_rate(30), u8(0));
    ReplayRecorder plain_recorder;
    CHECK(plain_recorder.start(ReplayRecorder::top_snapshot(source)));
    CHECK(plain_recorder.begin_stage(ReplayRecorder::stage_snapshot(source, player, score, 42, 0, 51200, false)));
    for (u32 i = 0; i < 30; ++i) {
        GameInput input;
        input.held = u32(i % 7);
        CHECK(plain_recorder.record(input, u8(60)));
    }
    std::vector<u8> plain_bytes;
    CHECK(plain_recorder.encode(plain_bytes, "NOEOF30", 100));
    ReplayFile plain_file;
    CHECK(plain_file.decode(plain_bytes.data(), plain_bytes.size()));
    CHECK_EQ(plain_file.stages[0].frame_count, 30u);
    CHECK_EQ(plain_file.stages[0].events.size(), size_t(1));
    CHECK(!plain_file.stages[0].frame(29).eof());
}

}

int main() { return th13test::run_all("encode 0x4484d0 全文件复刻"); }
