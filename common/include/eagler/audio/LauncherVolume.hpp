#pragma once

#include <charconv>
#include <cstdlib>
#include <string_view>

namespace eagler::audio {

// Host gains multiply the title's own mixer settings. Android receives them
// from the Activity, and standalone desktop launches default to unity.
struct LauncherVolume {
    float music = 1.f;
    float effects = 1.f;

    static LauncherVolume Read() {
#if defined(_WIN32) || (defined(__linux__) && !defined(__ANDROID__))
        auto gain = [](const char* key) {
            const char* raw = std::getenv(key);
            if (!raw) return 1.f;
            const std::string_view text(raw);
            unsigned percent = 0;
            const auto end = text.data() + text.size();
            const auto result = std::from_chars(text.data(), end, percent);
            if (result.ec != std::errc{} || result.ptr != end || percent > 100) return 1.f;
            return percent / 100.f;
        };
        return {gain("EAGLER_BGM_VOLUME"), gain("EAGLER_SFX_VOLUME")};
#else
        return {};
#endif
    }
};
}
