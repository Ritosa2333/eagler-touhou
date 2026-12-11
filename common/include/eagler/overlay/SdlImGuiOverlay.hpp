#pragma once

#include <SDL3/SDL_events.h>
#include <SDL3/SDL_video.h>
#include <memory>
#include <string>
#include <string_view>

struct ImFont;

namespace eagler::overlay {

// SDL/GLES integration for hosts that do not already own an ImGui renderer.
class SdlImGuiOverlay {
public:
    SdlImGuiOverlay();
    ~SdlImGuiOverlay();
    bool Open(SDL_Window* window, const std::string& fontPath, std::string_view extraGlyphs = {}, bool boldFont = false);
    ImFont* BoldFont() const;
    void Close();
    void SuspendInput();
    bool HandleEvent(const SDL_Event& event);
    void Draw(void (*contents)());

private:
    struct State;
    std::unique_ptr<State> state;
};

}
