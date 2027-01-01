#pragma once

#include "LauncherPresentation.hpp"
#include <eagler/input/SdlWindowInput.hpp>
#include <optional>

namespace eagler::presentation {

// The callback games swap a logo or a cleared buffer during AppInit.
// Their void SwapBuffers path must also carry a failed swap back to SDL.
class SdlCallbackPresentation {
    std::optional<LauncherPresentation> launch_;
    bool submitted_ = false;
    bool closing_ = false;
    bool ok_ = true;

public:
    bool Open() {
        closing_ = false;
        submitted_ = false;
        ok_ = launch_.emplace().Ok();
        return ok_;
    }

    // The logo loop consumes SDL events before the first app callback.
    // Preserve a close here so no game frame is presented on the way out.
    bool CloseRequested(const SDL_Event& event) {
        if (event.type == SDL_EVENT_QUIT ||
            (event.type == SDL_EVENT_WINDOW_CLOSE_REQUESTED && input::IsGameWindowEvent(event)))
            closing_ = true;
        return closing_;
    }

    SDL_AppResult StartGame() {
        submitted_ = false;
        if (!ok_) return SDL_APP_FAILURE;
        return closing_ ? SDL_APP_SUCCESS : SDL_APP_CONTINUE;
    }

    void Submitted(bool accepted) {
        submitted_ = accepted;
        if (!accepted) ok_ = false;
    }

    bool EndFrame() {
        if (ok_ && submitted_ && launch_) {
            launch_->Presented();
            ok_ = launch_->Ok();
            launch_.reset();
        }
        return ok_;
    }
};

inline SdlCallbackPresentation callbackPresentation;

} // namespace eagler::presentation
