#pragma once

#include <SDL3/SDL_events.h>
#include <SDL3/SDL_video.h>
#include <memory>
#include <string>
#include <string_view>

struct ImFont;
struct ImFontAtlas;

namespace eagler::overlay {

// SDL/GLES integration for hosts that do not already own an ImGui renderer.
class SdlImGuiOverlay {
public:
    SdlImGuiOverlay();
    ~SdlImGuiOverlay();
    // A composed layer can add its fonts before the renderer creates this
    // context's atlas. Font handles expire when the owner closes.
    using PrepareAtlas = bool (*)(ImFontAtlas&);
    bool Open(SDL_Window* window, const std::string& fontPath, std::string_view extraGlyphs = {},
              bool boldFont = false, PrepareAtlas prepare = nullptr);
    ImFont* BoldFont() const;
    void Close();
    void SuspendInput();
    bool HandleEvent(const SDL_Event& event);
    // A modal layer can claim input before ImGui samples this frame.
    void Draw(void (*contents)(), void (*prepareInput)() = nullptr);

private:
    struct State;
    std::unique_ptr<State> state;
};

}
