#pragma once

#ifdef __ANDROID__
#include "AndroidLauncherPresentation.hpp"
#else
#include <cstdio>
#endif
#include <cstdlib>
#include <string>
#include <string_view>

namespace eagler::presentation {

// Only an interactive launch requests a receipt. Opening the game
// does not imply a frame was presented, nor does a successful process exit.
class LauncherPresentation {
    std::string run_;

    bool ok_ = true;

    void Publish(bool first) {
#ifdef __ANDROID__
        ok_ = PublishAndroidPresentation(run_.c_str(), first);
#else
        std::fprintf(stdout, "EAGLER_PRESENT %s %s\n", run_.c_str(), first ? "first" : "open");
        std::fflush(stdout);
#endif
    }

public:
    LauncherPresentation() {
        const char* raw = std::getenv("EAGLER_PRESENT_RUN");
        if (!raw) return;
        const std::string_view run(raw);
        if (run.size() != 36 || run.find_first_not_of("0123456789abcdef-") != run.npos) return;
        run_ = run;
        Publish(false);
    }

    bool Ok() const { return ok_; }

    // Call only after the display backend has accepted the swap.
    void Presented() {
        if (!ok_ || run_.empty()) return;
        Publish(true);
        run_.clear();
    }
};

} // namespace eagler::presentation
