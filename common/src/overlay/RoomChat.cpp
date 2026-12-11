#include <eagler/overlay/RoomChat.hpp>
#include <eagler/overlay/RoomChatTransport.hpp>
#include "NativeQuickChat.hpp"
#include <eagler/overlay/SdlImGuiOverlay.hpp>
#include <SDL3/SDL.h>
#include <algorithm>
#include <array>
#include <optional>
#include <utility>

namespace eagler::overlay {
namespace {
SdlImGuiOverlay overlay;
ChatHud chat;
RoomChatTransport transport;
RoomChatView view;
std::optional<MatchStats> matchStats;
SDL_Window* window = nullptr;
std::optional<SDL_FingerID> finger;
std::string font;
std::array<char, 513> draft{};
HudRect canvas;
ChatHudHitboxes hits;
float inset = 0, scale = 1;
bool attempted = false, chatAvailable = false, expanded = false, editing = false, returnRequested = false;

void Send(RoomChatAction action, std::string_view value) {
    if (view.round && transport.send) transport.send(view.round,action,value);
}

void Picker(float width, float density) {
    static constexpr std::array<std::string_view, 6> presets{
        "wait", "follow-me", "spread-out", "stop-fire", "nice", "last-game"
    };
    for (std::size_t i = 0; i < presets.size(); ++i) {
        if (i % 3) ImGui::SameLine();
        const auto it = std::find_if(quickPhrases.begin(),quickPhrases.end(),
            [i](const auto& phrase) {return phrase.id == presets[i];});
        if (it != quickPhrases.end() && ImGui::Button(it->text.data(),{width / 3 - 6 * density,23 * density}))
            Send(RoomChatAction::Quick,it->id);
    }
    editing = false;
    if (view.canSendFreeChat) {
        ImGui::SetNextItemWidth(width - 52 * density);
        const bool submitted = ImGui::InputTextWithHint("##room-message","输入消息",
            draft.data(),draft.size(),ImGuiInputTextFlags_EnterReturnsTrue);
        editing = ImGui::IsItemActive();
        ImGui::SameLine();
        if ((ImGui::SmallButton("发送") || submitted) && draft[0]) {
            Send(RoomChatAction::Free,draft.data());
            draft.fill(0);
        }
    }
    if (ImGui::SmallButton("回房")) returnRequested = true;
}

void Draw() {
    if (matchStats) {
        auto& draw = *ImGui::GetBackgroundDrawList();
        draw.PushClipRect(canvas.min,canvas.max,true);
        DrawMatchStats(draw,{canvas.min.x + 10 * scale,canvas.min.y + scale},
            scale,*matchStats,overlay.BoldFont());
        draw.PopClipRect();
    }
    if (!chatAvailable) return;
    hits = chat.Draw(canvas,canvas.max.x - 10 * scale,canvas.max.y - inset * scale,
        scale,view.messages,overlay.BoldFont(),expanded,Picker);
    if (hits.togglePressed) {
        expanded = !expanded;
        if (!expanded) { editing = false; chat.ResetScroll(); }
    }
}

}

void AttachRoomChat(RoomChatTransport source, std::string path, float insetPixels) {
    transport = std::move(source);
    font = std::move(path);
    inset = insetPixels;
}

void SetRoomMatchStats(std::optional<MatchStats> stats) {
    matchStats = stats;
}

void DetachRoomChat() {
    transport = {};
    window = nullptr;
    overlay.Close();
    finger.reset();
    hits = {};
    draft.fill(0);
    view = {};
    matchStats.reset();
    attempted = chatAvailable = expanded = editing = returnRequested = false;
    chat.ResetScroll();
}

void DrawRoomHud(SDL_Window* owner, int x, int y, int width, int height) {
    const bool available = transport.poll && transport.poll(view);
    if (chatAvailable && !available) {
        expanded = editing = false;
        hits = {};
        finger.reset();
        overlay.SuspendInput();
    }
    chatAvailable = available;
    if (!chatAvailable && !matchStats) return;
    if (!window) {
        if (attempted) return;
        attempted = true;
        std::string glyphs = "观战回房输入消息发送";
        for (const auto& phrase : quickPhrases) glyphs += phrase.text;
        if (!overlay.Open(owner,font,glyphs,true)) return;
        window = owner;
    }
    int logicalW = 0, logicalH = 0, pixelW = 0, pixelH = 0;
    if (!SDL_GetWindowSize(owner,&logicalW,&logicalH) ||
        !SDL_GetWindowSizeInPixels(owner,&pixelW,&pixelH) || pixelW<=0 || pixelH<=0) return;
    const float sx = float(logicalW)/pixelW, sy = float(logicalH)/pixelH;
    canvas = {{x*sx,y*sy},{(x+width)*sx,(y+height)*sy}};
    scale = std::clamp(std::min(width*sx/640,height*sy/480),.65f,2.f);
    overlay.Draw(Draw);
}

bool HandleRoomChatEvent(const SDL_Event& event) {
    if (!window || !chatAvailable) return false;
    if (event.type == SDL_EVENT_KEY_UP && event.key.scancode == SDL_SCANCODE_LALT) {
        expanded = !expanded;
        if (!expanded) editing = false;
        return true;
    }
    if (event.type == SDL_EVENT_FINGER_DOWN || event.type == SDL_EVENT_FINGER_UP ||
        event.type == SDL_EVENT_FINGER_MOTION || event.type == SDL_EVENT_FINGER_CANCELED) {
        int width = 0, height = 0;
        if (!SDL_GetWindowSize(window,&width,&height)) return false;
        const float x = event.tfinger.x * width, y = event.tfinger.y * height;
        if (event.type == SDL_EVENT_FINGER_DOWN && !finger &&
            (hits.toggle.Contains(x,y) || hits.history.Contains(x,y) || hits.picker.Contains(x,y)))
            finger = event.tfinger.fingerID;
        if (finger != event.tfinger.fingerID) return false;
        SDL_Event pointer{};
        const auto id = SDL_GetWindowID(window);
        if (event.type == SDL_EVENT_FINGER_MOTION) {
            pointer.type = SDL_EVENT_MOUSE_MOTION;
            pointer.motion.windowID = id;
            pointer.motion.x = x;
            pointer.motion.y = y;
        } else {
            pointer.type = event.type == SDL_EVENT_FINGER_DOWN ? SDL_EVENT_MOUSE_BUTTON_DOWN : SDL_EVENT_MOUSE_BUTTON_UP;
            pointer.button.windowID = id;
            pointer.button.button = SDL_BUTTON_LEFT;
            pointer.button.x = x;
            pointer.button.y = y;
            if (pointer.type == SDL_EVENT_MOUSE_BUTTON_UP) finger.reset();
        }
        return overlay.HandleEvent(pointer);
    }
    if (event.type == SDL_EVENT_MOUSE_MOTION || event.type == SDL_EVENT_MOUSE_BUTTON_DOWN ||
        event.type == SDL_EVENT_MOUSE_BUTTON_UP || event.type == SDL_EVENT_MOUSE_WHEEL) {
        overlay.HandleEvent(event);
        float x = 0, y = 0;
        SDL_GetMouseState(&x, &y);
        return hits.toggle.Contains(x,y) || hits.history.Contains(x,y) || hits.picker.Contains(x,y);
    }
    return editing && overlay.HandleEvent(event);
}

bool RoomChatCapturesKeyboard() { return editing; }
bool TakeRoomReturnRequest() { return std::exchange(returnRequested,false); }
}
