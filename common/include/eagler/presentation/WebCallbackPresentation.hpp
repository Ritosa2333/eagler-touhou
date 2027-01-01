#pragma once
#ifdef __EMSCRIPTEN__
#include <algorithm>
#include <emscripten.h>

namespace eagler::presentation {

// A preloaded SDL window serves several room launches. Only a successful
// swap in the current launch may fulfil its pending first-frame request.
class WebCallbackPresentation {
    bool submitted_ = false;
    enum class FirstFrame { Startup, Launch, Reported };
    FirstFrame first_ = FirstFrame::Startup;
    double start_ = 0;
    double last_ = 0;
    double maxGap_ = 0;
    unsigned frames_ = 0;

    void NotifyFirst() {
        if (first_ == FirstFrame::Reported) return;
        first_ = FirstFrame::Reported;
        EM_ASM({ globalThis.EaglerTouhouFirstFrame?.(); });
    }

public:
    void Submitted(bool accepted) { submitted_ = accepted; }
    bool HasFrame() const { return submitted_; }
    void RequestLaunchFrame() {
        submitted_ = false;
        first_ = FirstFrame::Launch;
    }
    void ReturnToRoom() {
        submitted_ = false;
        first_ = FirstFrame::Reported;
    }

    void EndLogo() {
        if (submitted_ && first_ == FirstFrame::Startup) NotifyFirst();
        // The startup image cannot confirm a subsequently loaded room title.
        submitted_ = false;
    }

    void EndFrame() {
        if (!submitted_) return;
        NotifyFirst();

        const double now = emscripten_get_now();
        if (start_ == 0) start_ = now;
        if (last_ > 0) maxGap_ = std::max(maxGap_, now - last_);
        last_ = now;
        ++frames_;
        const double elapsed = now - start_;
        if (elapsed >= 500) {
            EM_ASM({ globalThis.EaglerTouhouFrameHealth?.($0, $1); }, frames_ * 1000.0 / elapsed, maxGap_);
            start_ = now;
            maxGap_ = 0;
            frames_ = 0;
        }
    }
};
} // namespace eagler::presentation
#endif
