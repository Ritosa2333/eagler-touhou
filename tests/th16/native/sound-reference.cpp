// th16 原生参考用例：音效请求队列对原版逐条调用记录。
//
// 职责与生命周期：进程即用例——按 tests/th16/golden/sound.json 的 15 个脚本驱动 SoundEffects，假缓冲逐条记录
// Stop / SetCurrentPosition / SetPan / SetVolume / Play，与原版记录逐行比对后退出。
// 原版函数锚点：0x45e150 播放 / 0x45e1f0 按位置播放 / 0x45e2a0 停止 / 0x45e330 尾段消费（同声部合并、声像取平均）/
//               0x45e8d0 重播 / 0x42e4d0 暂停 / 0x440bd0 恢复。
// 与相邻用例的关系：黄金与 tests/th16/harness/sound.test.mjs 同一份（tools/oracle/sound-oracle.py 以 Unicorn 直跑原版得到）；
// 宿主 AudioDevice 的音效声部（SoundOutput 实现）承接这里登记的每一次调用。
#include "Test.hpp"

#include "game/Sound.hpp"

#include <algorithm>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>
#include <vector>

using namespace th16;
using namespace th16test;

namespace {

// 假的 IDirectSoundBuffer 族：每次方法调用记一行
struct LogOutput final : SoundOutput {
    std::vector<bool> missing = std::vector<bool>(kSoundVoiceCount, false);
    std::vector<bool> on = std::vector<bool>(kSoundVoiceCount, false);
    std::vector<std::string> lines;

    bool available(i32 voice) const override { return !missing[size_t(voice)]; }
    bool playing(i32 voice) override {
        lines.push_back(std::to_string(voice) + " status");
        return on[size_t(voice)];
    }
    void stop(i32 voice) override {
        on[size_t(voice)] = false;
        lines.push_back(std::to_string(voice) + " stop");
    }
    void set_position(i32 voice, u32 byte) override { lines.push_back(std::to_string(voice) + " position " + std::to_string(byte)); }
    void set_pan(i32 voice, i32 pan) override { lines.push_back(std::to_string(voice) + " pan " + std::to_string(pan)); }
    void set_volume(i32 voice, i32 volume) override { lines.push_back(std::to_string(voice) + " volume " + std::to_string(volume)); }
    void play(i32 voice, u32 flags) override {
        on[size_t(voice)] = true;
        lines.push_back(std::to_string(voice) + " play " + std::to_string(flags));
    }
};

// tools/oracle/sound-oracle.py 同口径：ops 逐条执行，args 设置主音量 / 音效开关 / 缺失的声部缓冲
std::vector<std::string> run_script(const std::string& ops, const Json& args) {
    LogOutput out;
    SoundEffects sound;
    sound.output = &out;
    for (const Json& arg : args.array) {
        const std::string& text = arg.string;
        if (text.compare(0, 7, "master=") == 0) sound.master_volume = std::atoi(text.c_str() + 7);
        else if (text == "disabled") sound.enabled = false;
        else if (text.compare(0, 8, "missing=") == 0) {
            for (const char* p = text.c_str() + 8; *p != '\0';) {
                out.missing[size_t(std::atoi(p))] = true;
                while (*p != '\0' && *p != ',') ++p;
                if (*p == ',') ++p;
            }
        }
    }
    std::size_t at = 0;
    while (at <= ops.size()) {
        const std::size_t end = std::min(ops.find(',', at), ops.size());
        const std::string op = ops.substr(at, end - at);
        at = end + 1;
        if (op.empty()) continue;
        const char kind = op[0];
        const char* rest = op.size() > 2 ? op.c_str() + 2 : "";
        if (kind == 'p') sound.play(std::atoi(rest));
        else if (kind == 'a') {
            const i32 id = std::atoi(rest);
            const char* colon = std::strchr(rest, ':');
            sound.play_at(id, colon != nullptr ? float(std::atof(colon + 1)) : 0.0f);
        } else if (kind == 's') sound.stop(std::atoi(rest));
        else if (kind == 'P') sound.process();
        else if (kind == 'S') sound.suspend();
        else if (kind == 'R') sound.resume();
        out.lines.push_back("-- " + op);
    }
    return out.lines;
}
}

int main() {
    Report report;
    Json root;
    std::string error;
    if (!golden("sound", root, error)) {
        std::fprintf(stderr, "%s\n", error.c_str());
        return 1;
    }
    for (const Json& row : root.at("cases").array) {
        const std::string name = row.at("name").string;
        const std::vector<std::string> actual = run_script(row.at("ops").string, row.at("args"));
        const Json& expected = row.at("lines");
        report.check(actual.size() == expected.array.size(), "sound " + name + " line count");
        for (std::size_t i = 0; i < expected.array.size() && i < actual.size(); ++i)
            report.check(actual[i] == expected[i].string, "sound " + name + " line " + std::to_string(i));
    }
    return report.exit("th16-sound");
}
