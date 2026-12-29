#pragma once

#include "game/GameInput.hpp"
#include "game/ReplayRecorder.hpp"

#include <cstdio>
#include <cstdlib>
#include <ctime>
#include <string>

namespace th13test {
using namespace th13;

inline u32 replay_u32(const u8* p) { return u32(p[0]) | u32(p[1]) << 8 | u32(p[2]) << 16 | u32(p[3]) << 24; }

inline i32 replay_i32(const u8* p) { return i32(replay_u32(p)); }

inline std::string user_line(const std::string& text, const char* key) {
    const std::string k = std::string(key) + " ";
    size_t at = text.find(k);
    if (at != 0) {
        at = text.find(std::string("\r\n") + k);
        if (at == std::string::npos) return "";
        at += 2;
    }
    size_t end = text.find("\r\n", at + k.size());
    if (end == std::string::npos) end = text.size();
    return text.substr(at + k.size(), end - (at + k.size()));
}

inline bool set_replay_timezone(const std::string& date_line, std::time_t stamp) {
    if (date_line.size() < 14) return false;
    std::tm tm{};
    tm.tm_year = 100 + std::atoi(date_line.substr(0, 2).c_str());
    tm.tm_mon = std::atoi(date_line.substr(3, 2).c_str()) - 1;
    tm.tm_mday = std::atoi(date_line.substr(6, 2).c_str());
    tm.tm_hour = std::atoi(date_line.substr(9, 2).c_str());
    tm.tm_min = std::atoi(date_line.substr(12, 2).c_str());
    tm.tm_isdst = -1;
#ifdef _WIN32
    const std::time_t as_utc = _mkgmtime(&tm);
#else
    const std::time_t as_utc = timegm(&tm);
#endif
    if (as_utc == std::time_t(-1)) return false;
    const long long minute = static_cast<long long>(stamp) - static_cast<long long>(stamp) % 60;
    const long long offset = static_cast<long long>(as_utc) - minute;
    const long long hours = offset / 3600;
    if (offset % 3600 != 0) return false;
    char tz[32];
    const char sign = hours > 0 ? '-' : '+';
    const long long abs_hours = hours < 0 ? -hours : hours;
    std::snprintf(tz, sizeof tz, "UTC%c%lld", sign, abs_hours);
#ifdef _WIN32
    if (_putenv_s("TZ", tz) != 0) return false;
    _tzset();
#else
    if (setenv("TZ", tz, 1) != 0) return false;
    ::tzset();
#endif
    return true;
}

inline bool prepare_recording(const ReplayFile& file, ReplayRecorder& recorder, ReplaySaveMeta& meta) {
    u64 stamp = 0;
    for (int i = 0; i < 8; ++i)
        stamp |= u64(file.top_header[0x0C + i]) << (8 * i);

    const std::string summary = file.user_blocks.empty() ? std::string() : file.user_blocks[0];
    const std::string version = user_line(summary, "Version");
    const std::string date_line = user_line(summary, "Date");
    if (version.empty() || !set_replay_timezone(date_line, std::time_t(stamp))) return false;

    meta.date = std::time_t(stamp);
    meta.stage_field = replay_i32(file.top_header.data() + 0x68);
    meta.version = version == "1.00a" ? "1.00a" : "1.00c";
    const double x = double(file.slow_rate);
    const float r = float((100.0 - x) / 100.0);
    constexpr double kScale = 1099511627776.0;
    meta.slow_numerator = double((long long)(r * kScale + (r >= 0 ? 0.5 : -0.5)));
    meta.slow_denominator = kScale;

    if (!recorder.start(file.top_header)) return false;
    for (const ReplayStage& stage : file.stages) {
        if (!recorder.begin_stage(stage.header)) return false;
        for (u32 f = 0; f < stage.frame_count; ++f) {
            GameInput input;
            const ReplayFrame frame = stage.frame(f);
            input.held = frame.state;
            input.pressed = frame.pressed;
            input.released = frame.released;
            if (!recorder.record(input, stage.slow_rate(f))) return false;
        }
    }
    return true;
}
}
