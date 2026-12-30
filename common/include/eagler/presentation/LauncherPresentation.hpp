#pragma once

#include <cstdio>
#include <cstdlib>
#include <string>
#include <string_view>

namespace eagler::presentation {

// Only an interactive desktop launch requests a receipt. Opening the game
// does not imply a frame was presented, nor does a successful process exit.
class LauncherPresentation {
    std::string run_;

    void Publish(const char* phase) const {
        std::fprintf(stdout, "EAGLER_PRESENT %s %s\n", run_.c_str(), phase);
        std::fflush(stdout);
    }

public:
    LauncherPresentation() {
        const char* raw = std::getenv("EAGLER_PRESENT_RUN");
        if (!raw) return;
        const std::string_view run(raw);
        if (run.size() != 36 || run.find_first_not_of("0123456789abcdef-") != run.npos) return;
        run_ = run;
        Publish("open");
    }

    // Call only after the display backend has accepted the swap.
    void Presented() {
        if (run_.empty()) return;
        Publish("first");
        run_.clear();
    }
};

} // namespace eagler::presentation
