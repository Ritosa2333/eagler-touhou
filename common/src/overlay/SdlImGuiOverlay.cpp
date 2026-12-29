#include "ImGuiHost.hpp"
#include <eagler/overlay/SdlImGuiOverlay.hpp>

#include <SDL3/SDL.h>
#include <imgui.h>
#include <imgui_internal.h>
#include <imgui_freetype.h>
#include <imgui_impl_opengl3.h>
#include <algorithm>
#include <array>
#include <limits>

namespace eagler::overlay {
using detail::ContextScope;

struct SdlImGuiOverlay::State {
    SDL_Window* window = nullptr;
    detail::WindowBinding binding;
    std::unique_ptr<void, decltype(&SDL_free)> font{nullptr, SDL_free};
    std::unique_ptr<char, decltype(&SDL_free)> clipboard{nullptr, SDL_free};
    ImVector<ImWchar> glyphRanges;
    ImGuiContext* context = nullptr;
    ImFont* bold = nullptr;
    bool leftDown = false;
    bool leftPressed = false;
};

SdlImGuiOverlay::SdlImGuiOverlay() = default;
SdlImGuiOverlay::~SdlImGuiOverlay() { Close(); }

bool SdlImGuiOverlay::Open(SDL_Window* window, const std::string& fontPath, std::string_view extraGlyphs, bool boldFont, PrepareAtlas prepare) {
    if (state && state->window == window && state->binding.Current()) return true;
    if (!window || !SDL_GL_GetCurrentContext() || SDL_GL_GetCurrentWindow() != window) return false;
    Close();
    auto panel = std::make_unique<State>();
    if (!panel->binding.Bind(window)) return false;
    panel->window = window;
    ContextScope scope;
    panel->context = ImGui::CreateContext();
    ImGui::SetCurrentContext(panel->context);
    auto& io = ImGui::GetIO();
    io.IniFilename = io.LogFilename = nullptr;
    io.ConfigFlags |= ImGuiConfigFlags_NavEnableKeyboard;
    constexpr SDL_Scancode keys[]{SDL_SCANCODE_TAB, SDL_SCANCODE_LEFT, SDL_SCANCODE_RIGHT, SDL_SCANCODE_UP,
        SDL_SCANCODE_DOWN, SDL_SCANCODE_PAGEUP, SDL_SCANCODE_PAGEDOWN, SDL_SCANCODE_HOME, SDL_SCANCODE_END,
        SDL_SCANCODE_INSERT, SDL_SCANCODE_DELETE, SDL_SCANCODE_BACKSPACE, SDL_SCANCODE_SPACE,
        SDL_SCANCODE_RETURN, SDL_SCANCODE_ESCAPE, SDL_SCANCODE_KP_ENTER, SDL_SCANCODE_A, SDL_SCANCODE_C,
        SDL_SCANCODE_V, SDL_SCANCODE_X, SDL_SCANCODE_Y, SDL_SCANCODE_Z};
    static_assert(std::size(keys) == ImGuiKey_COUNT);
    for (int i = 0; i < ImGuiKey_COUNT; ++i) io.KeyMap[i] = keys[i];
    io.ImeWindowHandle = window;
    io.ImeSetInputScreenPosFn = [](int x, int y) {
        SDL_Rect area{x, y, 1, 20};
        SDL_SetTextInputArea(static_cast<SDL_Window*>(ImGui::GetIO().ImeWindowHandle), &area, 0);
    };
    io.GetClipboardTextFn = [](void* user) -> const char* {
        auto& text = *static_cast<std::unique_ptr<char, decltype(&SDL_free)>*>(user);
        text.reset(SDL_GetClipboardText());
        return text.get();
    };
    io.SetClipboardTextFn = [](void*, const char* value) { SDL_SetClipboardText(value); };
    io.ClipboardUserData = &panel->clipboard;
    size_t fontSize = 0;
    panel->font.reset(SDL_LoadFile(fontPath.c_str(), &fontSize));
    if (panel->font && fontSize && fontSize <= std::numeric_limits<int>::max()) {
        ImFontConfig config;
        config.FontDataOwnedByAtlas = false;
        ImFontGlyphRangesBuilder ranges;
        ranges.AddRanges(io.Fonts->GetGlyphRangesChineseSimplifiedCommon());
        ranges.AddText("账東塚");
        if (!extraGlyphs.empty()) ranges.AddText(extraGlyphs.data(),extraGlyphs.data() + extraGlyphs.size());
        ranges.BuildRanges(&panel->glyphRanges);
        io.FontDefault = io.Fonts->AddFontFromMemoryTTF(panel->font.get(), static_cast<int>(fontSize), 18,
            &config, panel->glyphRanges.Data);
        if (boldFont) {
            config.FontBuilderFlags = ImGuiFreeTypeBuilderFlags_Bold;
            panel->bold = io.Fonts->AddFontFromMemoryTTF(panel->font.get(), static_cast<int>(fontSize), 18,
                &config, panel->glyphRanges.Data);
        }
    }
    const bool ready = io.FontDefault && (!prepare || prepare(*io.Fonts));
    if (!ready || !(prepare ? ImGuiFreeType::BuildFontAtlas(io.Fonts,0) : io.Fonts->Build()) ||
        !ImGui_ImplOpenGL3_Init("#version 300 es")) {
        ImGui::DestroyContext(panel->context);
        return false;
    }
    ImGui::StyleColorsDark();
    ImGui::GetStyle().WindowRounding = 8;
    state = std::move(panel);
    return true;
}

ImFont* SdlImGuiOverlay::BoldFont() const { return state ? state->bold : nullptr; }

void SdlImGuiOverlay::Close() {
    if (!state) return;
    state->binding.Destroy(state->context);
    state.reset();
}

void SdlImGuiOverlay::SuspendInput() {
    if (!state) return;
    ContextScope scope(state->context);
    // A cancelled touch or lost focus is not a button release. ImGui would
    // otherwise activate the pressed item on the next frame.
    ImGui::ClearActiveID();
    auto& io = ImGui::GetIO();
    std::fill(std::begin(io.KeysDown), std::end(io.KeysDown), false);
    std::fill(std::begin(io.MouseDown), std::end(io.MouseDown), false);
    state->leftDown = state->leftPressed = false;
    io.KeyCtrl = io.KeyShift = io.KeyAlt = io.KeySuper = false;
    io.MouseWheel = io.MouseWheelH = 0;
    io.ClearInputCharacters();
    state->binding.TextInput(false);
}

bool SdlImGuiOverlay::HandleEvent(const SDL_Event& event) {
    if (!state || !state->binding.Window()) return false;
    ContextScope scope(state->context);
    auto& io = ImGui::GetIO();
    const auto id = SDL_GetWindowID(state->window);
    switch (event.type) {
    case SDL_EVENT_KEY_DOWN:
    case SDL_EVENT_KEY_UP: {
        if (event.key.windowID && event.key.windowID != id) return false;
        if (static_cast<unsigned>(event.key.scancode) < IM_ARRAYSIZE(io.KeysDown))
            io.KeysDown[event.key.scancode] = event.type == SDL_EVENT_KEY_DOWN;
        io.KeyCtrl = (event.key.mod & SDL_KMOD_CTRL) != 0;
        io.KeyShift = (event.key.mod & SDL_KMOD_SHIFT) != 0;
        io.KeyAlt = (event.key.mod & SDL_KMOD_ALT) != 0;
        io.KeySuper = (event.key.mod & SDL_KMOD_GUI) != 0;
        return true;
    }
    case SDL_EVENT_TEXT_INPUT:
        if (event.text.windowID != id || !state->binding.OwnsText()) return false;
        io.AddInputCharactersUTF8(event.text.text);
        return true;
    case SDL_EVENT_TEXT_EDITING:
        return event.edit.windowID == id && state->binding.OwnsText();
    case SDL_EVENT_MOUSE_MOTION:
        if (event.motion.windowID != id) return false;
        io.MousePos = {event.motion.x, event.motion.y};
        return true;
    case SDL_EVENT_MOUSE_BUTTON_DOWN:
    case SDL_EVENT_MOUSE_BUTTON_UP:
        if (event.button.windowID != id) return false;
        io.MousePos = {event.button.x, event.button.y};
        if (event.button.button == SDL_BUTTON_LEFT) {
            state->leftDown = event.type == SDL_EVENT_MOUSE_BUTTON_DOWN;
            if (state->leftDown) state->leftPressed = true;
        }
        return true;
    case SDL_EVENT_MOUSE_WHEEL:
        if (event.wheel.windowID != id) return false;
        io.MouseWheel += event.wheel.direction == SDL_MOUSEWHEEL_FLIPPED ? -event.wheel.y : event.wheel.y;
        return true;
    case SDL_EVENT_WINDOW_FOCUS_LOST:
        if (event.window.windowID == id) SuspendInput();
        return false;
    default:
        return false;
    }
}

void SdlImGuiOverlay::Draw(void (*contents)(), void (*prepareInput)()) {
    if (!state || !state->binding.Current()) return;
    int width = 0, height = 0, pixelWidth = 0, pixelHeight = 0;
    if (!SDL_GetWindowSize(state->window, &width, &height) || !SDL_GetWindowSizeInPixels(state->window, &pixelWidth, &pixelHeight) ||
        width <= 0 || height <= 0 || pixelWidth <= 0 || pixelHeight <= 0) return;
    ContextScope scope(state->context);
    auto& io = ImGui::GetIO();
    io.DisplaySize = {float(width), float(height)};
    io.DisplayFramebufferScale = {float(pixelWidth) / width, float(pixelHeight) / height};
    // Legacy ImGui samples buttons once per frame. A short tap still needs a down frame.
    io.MouseDown[0] = state->leftDown || state->leftPressed;
    state->leftPressed = false;
    if (prepareInput) prepareInput();
    ImGui_ImplOpenGL3_NewFrame();
    ImGui::NewFrame();
    contents();
    ImGui::Render();
    ImGui_ImplOpenGL3_RenderDrawData(ImGui::GetDrawData());
    const bool wantsText = io.WantTextInput && (SDL_GetWindowFlags(state->window) & SDL_WINDOW_INPUT_FOCUS);
    state->binding.TextInput(wantsText);
}

}
