// th16 原生参考用例：回放快进判定、FPS 取样与回放文件编解码。
//
// 职责与生命周期：进程即用例——先对 tests/th16/golden/replay-ff.json 核 0x448e40 的 Restart / Continue，
// 再用合成回放走一遍 0x448400 编码 → 0x448c10 解码 → 0x448130 逐帧读取，全部在内存里完成后退出。
// 原版函数锚点：0x448e40 快进 / 0x4482f0 回放 FPS 文字 / 0x4263e0 全局 FPS 文字 /
//               0x448400 写档 / 0x448c10 读档 / 0x448130 回放帧读取。
// 与相邻用例的关系：快进与颜色黄金和 tests/th16/harness/replay-ff.test.mjs 同一份（Unicorn 直跑原版得到）；
// 编解码往返不依赖真实回放文件，原生 x64 / arm64 与 Web / WASI 读写同一份定宽格式。
#include "Test.hpp"

#include "game/Replay.hpp"
#include "game/ReplayFile.hpp"

#include <algorithm>
#include <cstring>

using namespace th16;
using namespace th16test;

namespace {

// 合成回放：三段，第三段只有终止帧；第二段带一条触控记录
ReplayFile synthetic_replay() {
    ReplayFile file;
    std::memcpy(file.name, "TEST    ", 8);
    file.stage_count = 3;
    file.user.assign(ReplayFile::kUserSize, 0);
    std::memcpy(file.user.data(), file.name, 8);
    std::memcpy(file.user.data() + 0x80, &file.stage_count, 4);
    file.user[0x14] = 0x5a;
    const i16 stages[3] = {1, 2, 3};
    const u16 seeds[3] = {0x1234, 55089, 7};
    const i32 frames[3] = {61, 90, 1};
    for (int i = 0; i < 3; ++i) {
        ReplayStageSegment& segment = file.stages.emplace_back();
        segment.stage = stages[i];
        segment.rng_seed = seeds[i];
        segment.frames = frames[i];
        segment.header.assign(ReplayFile::kStageHeaderSize, u8(0x10 + i));
        segment.inputs.resize(size_t(segment.frames) * 6);
        for (std::size_t n = 0; n < segment.inputs.size(); ++n) segment.inputs[n] = u8(i * 7 + 1 + n % 5);
        for (i32 frame = 0; frame < segment.frames; frame += 30) segment.fps.push_back(u8(60 - i));
    }
    // 0xffff × 3：回放读到即视为终止帧（0x448130 → 0x43f240 回标题）
    std::fill(file.stages[2].inputs.begin(), file.stages[2].inputs.end(), 0xff);
    file.stages[1].touches.push_back({17, {PlayerTouch::Limited, 0x2000, 0x4000}});
    file.stages[1].touches.push_back({40, {PlayerTouch::Unlimited, -0x1000, 0x8000}});
    return file;
}

void check_segment(Report& report, const ReplayStageSegment& actual, const ReplayStageSegment& expected, int index) {
    const std::string what = "segment " + std::to_string(index);
    report.check(actual.stage == expected.stage && actual.rng_seed == expected.rng_seed && actual.frames == expected.frames,
                 what + " header");
    report.check(actual.inputs == expected.inputs, what + " inputs");
    report.check(actual.fps == expected.fps, what + " fps");
    // 段头 0x294：前 12 字节由编码器按段字段重写（关卡 / 种子 / 帧数 / 附加数据长），其余原样保留
    const bool tail = std::equal(actual.header.begin() + 12, actual.header.end(), expected.header.begin() + 12, expected.header.end());
    const u8* h = actual.header.data();
    const auto read16 = [h](int at) { return u16(h[at] | (u16(h[at + 1]) << 8)); };
    const auto read32 = [h](int at) { return i32(u32(h[at]) | (u32(h[at + 1]) << 8) | (u32(h[at + 2]) << 16) | (u32(h[at + 3]) << 24)); };
    report.check(actual.header.size() == ReplayFile::kStageHeaderSize && tail && read16(0) == u16(expected.stage) &&
                     read16(2) == expected.rng_seed && read32(4) == expected.frames &&
                     read32(8) == i32(expected.inputs.size() + expected.fps.size()),
                 what + " 0x294 header bytes");
    report.check(actual.touches.size() == expected.touches.size(), what + " touch count");
    for (std::size_t n = 0; n < expected.touches.size() && n < actual.touches.size(); ++n) {
        // TMOT records mode and coordinates, omitting alignment padding in PlayerTouch.
        const auto& got = actual.touches[n];
        const auto& want = expected.touches[n];
        report.check(got.frame == want.frame && got.target.mode == want.target.mode &&
                         got.target.x == want.target.x && got.target.y == want.target.y,
                     what + " touch " + std::to_string(n));
    }
}

// 0x448130：合成段的逐帧读取——输入字节、终止帧、段尾与每 30 帧的 FPS 取样点
void check_playback(Report& report) {
    ReplayFile replay;
    ReplayStageSegment& segment = replay.stages.emplace_back();
    segment.frames = 5;
    segment.inputs.resize(30);
    const u8 frame_inputs[5][6] = {{1, 0, 2, 0, 3, 0}, {0x10, 0, 0, 0, 0, 0}, {0xff, 0xff, 0xff, 0xff, 0xff, 0xff},
                                   {9, 0, 9, 0, 9, 0}, {8, 0, 8, 0, 8, 0}};
    for (int frame = 0; frame < 5; ++frame) std::memcpy(segment.inputs.data() + frame * 6, frame_inputs[frame], 6);
    segment.fps = {60};
    ReplayPlaybackCursor cursor;
    u32 held = 0, aux0 = 0, aux1 = 0;
    u8 fps = 0;
    report.check(replay_playback_step(replay, cursor, held, aux0, aux1, fps) && held == 1 && aux0 == 2 && aux1 == 3 && fps == 60 &&
                     cursor.frame_index == 1,
                 "playback frame 0 input");
    report.check(replay_playback_step(replay, cursor, held, aux0, aux1, fps) && held == 0x10 && fps == 60 && cursor.frame_index == 2,
                 "playback frame 1 input");
    // 终止帧：输入清零、帧计数不推进、此后不再读段
    report.check(!replay_playback_step(replay, cursor, held, aux0, aux1, fps) && held == 0 && aux0 == 0 && aux1 == 0 &&
                     cursor.terminated && cursor.ended && cursor.frame_index == 2,
                 "playback terminator");
    cursor.terminated = false;
    report.check(!replay_playback_step(replay, cursor, held, aux0, aux1, fps) && cursor.ended && !cursor.terminated &&
                     cursor.frame_index == 2,
                 "playback stays ended after terminator");

    segment = ReplayStageSegment{};
    segment.frames = 62;
    segment.inputs.resize(62 * 6);
    segment.fps = {60, 59, 58};
    cursor = ReplayPlaybackCursor{};
    bool timing = true;
    for (i32 frame = 0; frame < segment.frames; ++frame) {
        // 帧率字节在第 0、30、60 帧先读后推进：第 0 帧取 60，第 1..30 帧取 59，第 31..61 帧取 58
        replay_playback_step(replay, cursor, held, aux0, aux1, fps);
        timing = timing && fps == (frame == 0 ? 60 : frame <= 30 ? 59 : 58);
    }
    report.check(timing && cursor.frame_index == 62, "playback fps sample before advancing at frames 0, 30, 60");
    report.check(!replay_playback_step(replay, cursor, held, aux0, aux1, fps) && cursor.ended && fps == 58,
                 "playback segment end keeps the last fps byte");
}
}

int main() {
    Report report;
    Json root;
    std::string error;
    if (!golden("replay-ff", root, error)) {
        std::fprintf(stderr, "%s\n", error.c_str());
        return 1;
    }
    for (const Json& row : root.at("fast_forward").array) {
        const ChainResult result = replay_fast_forward_result(row.at("gm").integer != 0, row.at("loading").integer != 0,
                                                              i32(row.at("mode").integer), u32(row.at("held").integer),
                                                              i32(row.at("counter").integer));
        report.check(i32(result) == i32(row.at("eax").integer),
                     "0x448e40 mode " + std::to_string(row.at("mode").integer) + " counter " +
                         std::to_string(row.at("counter").integer) + " held " + std::to_string(row.at("held").integer));
    }
    for (const auto& [byte, color] : root.at("fps_colors").object)
        report.check(replay_fps_color(u8(std::atoi(byte.c_str()))) == u32(color.integer), "0x4482f0 fps " + byte);
    report.check(global_fps_color(29.0f) == 0xff5050ffu && global_fps_color(30.0f) == 0xffa0a0ffu &&
                     global_fps_color(39.9f) == 0xffa0a0ffu && global_fps_color(40.0f) == 0xffffffffu,
                 "0x4263e0 fps thresholds 30/40");

    check_playback(report);

    ReplayFile original = synthetic_replay();
    std::vector<u8> encoded;
    if (!original.encode(encoded)) {
        std::fprintf(stderr, "encode: %s\n", original.error.c_str());
        return 1;
    }
    ReplayFile decoded;
    if (!decoded.open(encoded.data(), u32(encoded.size()))) {
        std::fprintf(stderr, "decode: %s\n", decoded.error.c_str());
        return 1;
    }
    // 定宽头：magic / 版本 / 载荷长 / 展开长
    report.check(encoded.size() > ReplayFile::kHeaderSize && std::memcmp(encoded.data(), "t16r", 4) == 0 &&
                     decoded.stage_count == original.stage_count && decoded.stages.size() == original.stages.size(),
                 "replay header and stage count");
    report.check(std::memcmp(decoded.name, original.name, 8) == 0 && decoded.user == original.user, "replay user block");
    for (std::size_t i = 0; i < original.stages.size(); ++i) check_segment(report, decoded.stages[i], original.stages[i], int(i));
    std::vector<u8> again;
    ReplayFile roundtrip;
    report.check(decoded.encode(again) && again == encoded, "replay encode is stable after a decode");
    report.check(!roundtrip.open(encoded.data(), u32(encoded.size() / 2)), "truncated replay is rejected");
    return report.exit("th16-replay");
}
