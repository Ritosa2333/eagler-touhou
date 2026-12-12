#pragma once

#include <charconv>
#include <cstdlib>
#include <optional>
#include <string_view>

namespace eagler::audio {

// Hosts with a native music setting consume its percentage directly.
// Other mixers continue to read a linear gain.
struct LauncherVolume {
    float music = 1.f;
    float effects = 1.f;

    static std::optional<int> Percent(const char* key) {
#if defined(_WIN32) || (defined(__linux__) && !defined(__ANDROID__))
        const char* raw = std::getenv(key);
        if (!raw) return {};
        const std::string_view text(raw);
        unsigned percent = 0;
        const auto end = text.data() + text.size();
        const auto result = std::from_chars(text.data(), end, percent);
        if (result.ec != std::errc{} || result.ptr != end || percent > 100) return {};
        return static_cast<int>(percent);
#else
        (void)key;
        return {};
#endif
    }

    static LauncherVolume Read() {
        return {Percent("EAGLER_BGM_VOLUME").value_or(100) / 100.f,
                Percent("EAGLER_SFX_VOLUME").value_or(100) / 100.f};
    }
};
}
