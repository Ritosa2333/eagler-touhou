#pragma once

#include <SDL3/SDL.h>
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

class WindowBinding {
    SDL_WindowID id = 0;
    SDL_GLContext gl = nullptr;
    static constexpr const char* textOwner = "eagler.imgui.text-owner";

public:
    SDL_Window* Window() const { return id ? SDL_GetWindowFromID(id) : nullptr; }

    bool Bind(SDL_Window* window) {
        if (!window || window != SDL_GL_GetCurrentWindow()) return false;
        id = SDL_GetWindowID(window);
        gl = SDL_GL_GetCurrentContext();
        return id && gl;
    }

    bool Current() const {
        auto* window = Window();
        return window && gl && gl == SDL_GL_GetCurrentContext() && window == SDL_GL_GetCurrentWindow();
    }

    bool OwnsText() const {
        auto* window = Window();
        return window && SDL_GetPointerProperty(SDL_GetWindowProperties(window), textOwner, nullptr) == this;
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
        id = 0;
        gl = nullptr;
    }
};
}
