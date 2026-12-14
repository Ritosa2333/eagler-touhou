#include "Host.hpp"

#include <eagler/overlay/ChatHud.hpp>
#include <eagler/overlay/SdlImGuiOverlay.hpp>

#include <SDL3/SDL.h>
#include <GLES3/gl3.h>
#include <algorithm>

namespace th10::desktop {
namespace {
using namespace eagler::overlay;
SdlImGuiOverlay overlay;
ChatHud chat;
ChatHudHitboxes hit;
SDL_Window* owner = nullptr;
bool expanded = false;
Uint64 openedAt = 0;

const std::vector<ChatHudMessage> samples{
    {"P2","等一下"}, {"P1","跟着我"}, {"P2","我开 Bomb"}, {"P1","继续吧"},
    {"P2","分开走"}, {"P1","测试聊天"}, {"P2","最后一局吧"},
};

void toggle() {
    expanded = !expanded;
    if (!expanded) chat.ResetScroll();
}

void draw_sample() {
    int width = 0, height = 0, pixelWidth = 0, pixelHeight = 0;
    if (!SDL_GetWindowSize(owner,&width,&height) || !SDL_GetWindowSizeInPixels(owner,&pixelWidth,&pixelHeight) ||
        pixelWidth <= 0 || pixelHeight <= 0) return;
    const float sx = float(width) / pixelWidth, sy = float(height) / pixelHeight;
    const HudRect canvas{{0,height - std::min(480,pixelHeight) * sy},
        {std::min(640,pixelWidth) * sx,float(height)}};
    const float scale = std::min(sx,sy);
    // The gameplay HUD draws the gauge around y=460 on the 640×480 canvas.
    hit = chat.Draw(canvas,canvas.max.x - ChatHud::coopRight * scale,canvas.max.y - ChatHud::coopBottom * scale,
        scale,samples,overlay.BoldFont(),expanded);
    if (hit.togglePressed) toggle();
}
}

void open_chat_preview(SDL_Window* window) {
    const auto* font = SDL_getenv("EAGLER_TH10_CHAT_PREVIEW_FONT");
    if (!font || !*font) return;
    if (overlay.Open(window,font,"",true)) {
        owner = window;
        openedAt = SDL_GetTicks();
    }
    else SDL_Log("th10mp chat preview could not load its font");
}

void close_chat_preview() {
    if (!owner) return;
    overlay.Close();
    owner = nullptr;
    expanded = false;
    hit = {};
    chat.ResetScroll();
}

void draw_chat_preview() {
    if (!owner) return;
    overlay.Draw(draw_sample);
    static bool captured = false;
    const auto* path = SDL_getenv("EAGLER_TH10_CHAT_PREVIEW_CAPTURE");
    if (captured || !path || !*path || SDL_GetTicks() - openedAt < 7000) return;
    captured = true;
    int width = 0, height = 0;
    if (!SDL_GetWindowSizeInPixels(owner,&width,&height) || width <= 0 || height <= 0) return;
    auto* surface = SDL_CreateSurface(width,height,SDL_PIXELFORMAT_RGBA32);
    if (!surface) return;
    GLint readFramebuffer = 0;
    glGetIntegerv(GL_READ_FRAMEBUFFER_BINDING,&readFramebuffer);
    glBindFramebuffer(GL_READ_FRAMEBUFFER,0);
    glReadPixels(0,0,width,height,GL_RGBA,GL_UNSIGNED_BYTE,surface->pixels);
    glBindFramebuffer(GL_READ_FRAMEBUFFER,static_cast<GLuint>(readFramebuffer));
    SDL_FlipSurface(surface,SDL_FLIP_VERTICAL);
    if (!SDL_SaveBMP(surface,path)) SDL_Log("Could not save th10mp chat preview: %s",SDL_GetError());
    SDL_DestroySurface(surface);
}

bool chat_preview_event(const SDL_Event& event) {
    if (!owner) return false;
    if (event.type == SDL_EVENT_KEY_UP && event.key.scancode == SDL_SCANCODE_LALT &&
        !(event.key.mod & (SDL_KMOD_CTRL | SDL_KMOD_SHIFT | SDL_KMOD_GUI))) {
        toggle();
        return true;
    }
    if (event.type == SDL_EVENT_KEY_DOWN && event.key.scancode == SDL_SCANCODE_ESCAPE && expanded) {
        toggle();
        return true;
    }
    if (event.type == SDL_EVENT_MOUSE_WHEEL && !hit.history.Contains(event.wheel.mouse_x,event.wheel.mouse_y))
        return false;
    if (event.type == SDL_EVENT_MOUSE_MOTION || event.type == SDL_EVENT_MOUSE_BUTTON_DOWN ||
        event.type == SDL_EVENT_MOUSE_BUTTON_UP || event.type == SDL_EVENT_MOUSE_WHEEL ||
        event.type == SDL_EVENT_WINDOW_FOCUS_LOST) overlay.HandleEvent(event);
    return false;
}
}
