// th16 原生音频设备用例：真实资源下的离线混音对照与设备回调供数。
//
// 职责与生命周期：进程即用例——
//   1) 离线参考：混音器不开设备，按固定脚本（乐曲播放 / 定位 / 暂停 / 淡出 / 换循环曲目、音效重播）逐块取 PCM，
//      与迁到设备回调之前（主线程补队列、thbgm.dat 惰性读取）记录的逐块摘要对照，OGG 退路单独一份；
//   2) 设备循环：打开真实 SDL 音频流，由设备回调供数——游戏线程休眠期间供数继续、挂起即停、恢复续供，
//      并在回调运行中并发重播音效、定位与换曲；thbgm.dat 与 OGG 两种数据源各跑一轮。
// 原版函数锚点：0x470bb0 开曲 / 0x4718a0 定位 / 0x4711f0 音量曲线 / 0x471b00 换循环曲目 / 0x45e8d0 音效重播。
// 与相邻用例的关系：资源目录来自 TH16_TEST_CONTENT（th16.dat、thbgm.dat、music/），与 Web 构建共用
// web/cpp/sdl/AudioDevice 的同一份混音器；参考摘要由本文件的 TH16_AUDIO_REFERENCE_CAPTURE 模式在旧实现上导出。
#include "Test.hpp"

#include "sdl/AudioDevice.hpp"

#include "game/Archive.hpp"
#include "game/Music.hpp"
#include "game/Sound.hpp"

#include <SDL3/SDL.h>
#define SDL_MAIN_HANDLED
#include <SDL3/SDL_main.h>

#include <cstdio>
#include <cstring>
#include <fstream>
#include <string>
#include <vector>

using namespace th16;
using namespace th16test;
using th16::sdl::AudioDevice;

namespace {

constexpr u32 kBlockFrames = 1024;
constexpr int kReferenceBlocks = 120;
constexpr int kFirstTrack = 0, kLoopTrack = 1;

#ifndef TH16_AUDIO_REFERENCE_CAPTURE
// 迁到设备回调之前的逐块摘要（FNV-1a，输入为每块 1024 帧立体声 float 的位模式）
#include "AudioPcmReference.inc"
#endif

u32 block_hash(const float* pcm, size_t count) {
    u32 hash = 2166136261u;
    for (size_t n = 0; n < count; ++n) {
        u32 bits;
        std::memcpy(&bits, pcm + n, 4);
        for (int shift = 0; shift < 32; shift += 8) {
            hash ^= (bits >> shift) & 255;
            hash *= 16777619u;
        }
    }
    return hash;
}

struct Assets {
    std::vector<u8> bytes;
    Archive archive;
    MusicManager music;

    bool open(const char* path) {
        FILE* file = std::fopen(path, "rb");
        if (!file) return false;
        std::fseek(file, 0, SEEK_END);
        const long size = std::ftell(file);
        std::fseek(file, 0, SEEK_SET);
        bytes.resize(size_t(size));
        const size_t got = size > 0 ? std::fread(bytes.data(), 1, bytes.size(), file) : 0;
        std::fclose(file);
        if (got != bytes.size() || !archive.open(bytes.data(), u32(bytes.size()))) return false;
        std::vector<u8> table;
        return archive.read("thbgm.fmt", table) && music.load_table(table.data(), table.size()) &&
               music.entries.size() > size_t(kLoopTrack);
    }
};

// 开设备并从首曲播放；失败时返回错误文本
bool start_music(AudioDevice& audio, Assets& assets, bool device, std::string& failure) {
    if (!audio.initialize(assets.archive, device)) { failure = audio.error; return false; }
    MusicOutput& output = audio.music_output();
    output.open(assets.music.entries[size_t(kFirstTrack)]);
    if (!audio.error.empty()) { failure = audio.error; return false; }
    output.play(true, 0);
    output.start();
    return true;
}

// 固定脚本：每一块先推进乐曲与音效状态，再取一块 PCM
bool step_script(AudioDevice& audio, Assets& assets, int block, float* pcm) {
    MusicOutput& bgm = audio.music_output();
    SoundOutput& sfx = audio.sfx_output();
    const MusicManager& music = assets.music;
    const BgmEntry& first = music.entries[size_t(kFirstTrack)];
    if (block == 30) bgm.seek(first, first.sample_rate * 4);
    if (block == 50) bgm.pause();
    if (block == 60) bgm.resume();
    if (block == 80) bgm.set_volume(-2500);
    if (block == 90) bgm.set_volume(-5000);
    if (block == 95) bgm.set_volume(0);
    if (block == 100) bgm.switch_loop(music.entries[size_t(kLoopTrack)]);
    if (block % 7 == 0) {
        const i32 voice = (block * 13) % kSoundVoiceCount;
        if (sfx.available(voice)) {
            sfx.stop(voice);
            sfx.set_volume(voice, -600);
            sfx.set_pan(voice, -800);
            sfx.play(voice, 0);
        }
    }
    if (block % 11 == 0) {
        const i32 voice = (block * 5) % kSoundVoiceCount;
        sfx.playing(voice);
        sfx.set_position(voice, 0);
        if (sfx.available(voice)) sfx.play(voice, 0);
    }
    return audio.mix(pcm, kBlockFrames);
}

// 离线参考：按脚本跑满，返回每块摘要；任一块取不到 PCM 或输出全零时返回空
std::vector<u32> pcm_reference(Assets& assets, const std::string& thbgm, const std::string& music) {
    AudioDevice audio;
    std::string failure;
    audio.music = &assets.music;
    audio.thbgm_path = thbgm;
    audio.music_directory = music;
    if (!start_music(audio, assets, false, failure)) return {};
    std::vector<u32> hashes;
    bool nonzero = false;
    for (int block = 0; block < kReferenceBlocks; ++block) {
        float pcm[kBlockFrames * 2];
        if (!step_script(audio, assets, block, pcm)) return {};
        for (float sample : pcm) nonzero = nonzero || sample != 0.f;
        hashes.push_back(block_hash(pcm, kBlockFrames * 2));
    }
    if (!nonzero || !audio.error.empty()) return {};
    return hashes;
}

#ifndef TH16_AUDIO_REFERENCE_CAPTURE
// 设备回调供数：主线程（游戏线程）休眠时供数继续；挂起即停；恢复续供；回调运行中并发改混音器
void device_cycle(Assets& assets, const std::string& thbgm, const std::string& music, Report& report, const char* what) {
    AudioDevice audio;
    std::string failure;
    audio.music = &assets.music;
    audio.thbgm_path = thbgm;
    audio.music_directory = music;
    if (!start_music(audio, assets, true, failure)) { report.check(false, std::string(what) + " device open: " + failure); return; }
    SoundOutput& sfx = audio.sfx_output();
    MusicOutput& bgm = audio.music_output();
    const MusicManager& table = assets.music;
    const u64 before = audio.device_counters().frames;
    // 250 ms 为 11025 帧；回调只在设备取走数据后补齐，留出调度余量按 200 ms 计
    SDL_Delay(250);
    report.check(audio.device_counters().frames > before + 8820, std::string(what) + " device supplies while the game thread sleeps");

    audio.suspend(true);
    const u64 paused = audio.device_counters().frames;
    SDL_Delay(150);
    report.check(audio.device_counters().frames == paused, std::string(what) + " suspended device stays silent");
    bgm.seek(table.entries[size_t(kFirstTrack)], 44100 * 4);
    audio.suspend(false);
    SDL_Delay(200);
    report.check(audio.device_counters().frames > paused + 5880, std::string(what) + " device resumes");

    for (int step = 0; step < 120; ++step) {
        const i32 voice = (step * 17) % kSoundVoiceCount;
        if (sfx.available(voice)) {
            sfx.stop(voice);
            sfx.play(voice, 0);
            sfx.set_pan(voice, step * 15 - 900);
            sfx.set_volume(voice, -step * 10);
        }
        bgm.seek(table.entries[size_t(step % 2)], u32(step) * 4096u);
        bgm.pause();
        bgm.resume();
        bgm.switch_loop(table.entries[size_t(step % 2)]);
        bgm.restart_at(double(step) * 0.01);
        bgm.position_seconds();
        if (step % 10 == 0) {
            audio.suspend(true);
            audio.suspend(false);
        }
        SDL_Delay(1);
    }
    bgm.play(true, 0);
    const auto counters = audio.device_counters();
    report.check(counters.failures == 0 && audio.error.empty(), std::string(what) + " callback survives concurrent control");
    SDL_Delay(60);
    report.check(audio.device_counters().frames > counters.frames, std::string(what) + " device still supplies after the stress loop");
}

int run(int argc, char** argv) {
    Report report;
    if (argc != 4) {
        std::fputs("Use th16-audio-device-test TH16_DAT CONTENT_DIR PCM_TRACE\n", stderr);
        return 2;
    }
    Assets assets;
    if (!assets.open(argv[1])) {
        std::fputs("Cannot read the retail archive or its music table\n", stderr);
        return 1;
    }
    const std::string content = argv[2];
    const std::string thbgm = content + "/thbgm.dat";
    const std::string music = content + "/music";
    const std::vector<u32> pcm = pcm_reference(assets, thbgm, music);
    const std::vector<u32> ogg = pcm_reference(assets, "", music);
    report.check(pcm.size() == kReferenceBlocks, "thbgm.dat reference script mixes every block");
    report.check(ogg.size() == kReferenceBlocks, "music OGG reference script mixes every block");
    std::ofstream trace(argv[3]);
    trace << "block,thbgm_pcm_hash,ogg_pcm_hash\n";
    for (int block = 0; block < kReferenceBlocks; ++block) {
        if (block < int(pcm.size())) report.check(pcm[size_t(block)] == kThbgmPcmReference[size_t(block)], "thbgm.dat block " + std::to_string(block));
        if (block < int(ogg.size())) report.check(ogg[size_t(block)] == kOggPcmReference[size_t(block)], "music OGG block " + std::to_string(block));
        trace << block << ',' << (block < int(pcm.size()) ? pcm[size_t(block)] : 0) << ','
              << (block < int(ogg.size()) ? ogg[size_t(block)] : 0) << '\n';
    }
    trace.close();
    report.check(bool(trace), "PCM trace written");
    device_cycle(assets, thbgm, music, report, "thbgm.dat");
    device_cycle(assets, "", music, report, "music OGG");
    return report.exit("th16-audio-device");
}
#else
// 导出参考：同一脚本在旧实现上跑一遍，按 AudioPcmReference.inc 的格式打印逐块摘要
int run(int argc, char** argv) {
    if (argc != 4) return 2;
    Assets assets;
    if (!assets.open(argv[1])) return 1;
    const std::string content = argv[2];
    const std::vector<u32> pcm = pcm_reference(assets, content + "/thbgm.dat", content + "/music");
    const std::vector<u32> ogg = pcm_reference(assets, "", content + "/music");
    if (pcm.size() != kReferenceBlocks || ogg.size() != kReferenceBlocks) return 1;
    const auto print = [](const char* name, const std::vector<u32>& hashes) {
        std::printf("constexpr u32 %s[kReferenceBlocks] = {\n    ", name);
        for (size_t block = 0; block < hashes.size(); ++block)
            std::printf("0x%08xu%s", hashes[block], block + 1 == hashes.size() ? "\n" : block % 8 == 7 ? ",\n    " : ", ");
        std::printf("};\n");
    };
    print("kThbgmPcmReference", pcm);
    print("kOggPcmReference", ogg);
    return 0;
}
#endif
}

int main(int argc, char** argv) {
    return SDL_RunApp(argc, argv, run, nullptr);
}
