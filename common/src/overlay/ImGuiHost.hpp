#pragma once

#include "SdlWindowContext.hpp"
#include <imgui.h>
#include <imgui_impl_opengl3.h>

namespace eagler::overlay::detail {

// All operations run on the window thread. A host may be nested inside
// another context (for example the game's practice UI).
struct ContextScope {
    ImGuiContext* previous = ImGui::GetCurrentContext();
    ContextScope() = default;
    explicit ContextScope(ImGuiContext* context) { ImGui::SetCurrentContext(context); }
    ContextScope(const ContextScope&) = delete;
    ContextScope& operator=(const ContextScope&) = delete;
    ~ContextScope() { ImGui::SetCurrentContext(previous); }
};

class WindowBinding : public SdlWindowContext {
    static constexpr const char* textOwner = "eagler.imgui.text-owner";

public:
    bool OwnsText() const {
        auto* window = Window();
        return window && SDL_TextInputActive(window) &&
               SDL_GetPointerProperty(SDL_GetWindowProperties(window), textOwner, nullptr) == this;
    }

    void TextInput(bool wantsText) {
        auto* window = Window();
        if (!window) return;
        const auto props = SDL_GetWindowProperties(window);
        auto* owner = SDL_GetPointerProperty(props, textOwner, nullptr);
        if (wantsText) {
            // Do not take an unrelated application's text session. Among
            // overlays the last focused editor takes ownership without an IME restart.
            const bool active = SDL_TextInputActive(window);
            if (active && (!owner || owner == this)) return;
            if (!active && !SDL_StartTextInput(window)) return;
            if (!SDL_SetPointerProperty(props, textOwner, this) && !active)
                SDL_StopTextInput(window);
        } else if (owner == this) {
            SDL_ClearProperty(props, textOwner);
            SDL_StopTextInput(window);
        }
    }

    void Destroy(ImGuiContext*& context) {
        if (!context) return;
        TextInput(false);
        ContextScope scope(context);
        if (scope.previous == context) scope.previous = nullptr;
        if (ImGui::GetIO().BackendRendererUserData) {
            if (Current()) ImGui_ImplOpenGL3_Shutdown();
            else ImGui_ImplOpenGL3_AbandonContext();
        }
        ImGui::DestroyContext(context);
        context = nullptr;
        *this = {};
    }
};
}
