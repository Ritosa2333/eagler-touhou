#include <eagler/overlay/RoomChat.hpp>
#include <eagler/netplay/RoomHost.hpp>
#include "NativeQuickChat.hpp"
#include <eagler/overlay/ChatHud.hpp>
#include <eagler/overlay/SdlImGuiOverlay.hpp>
#include <SDL3/SDL.h>
#include <algorithm>
#include <array>
#include <optional>
#include <utility>

namespace eagler::overlay {
namespace {
using Json = nlohmann::json;

SdlImGuiOverlay overlay;
ChatHud chat;
netplay::RoomHost* room = nullptr;
SDL_Window* window = nullptr;
std::optional<SDL_FingerID> finger;
std::string font;
std::array<char, 513> draft{};
std::vector<ChatHudMessage> messages;
HudRect canvas;
ChatHudHitboxes hits;
float inset = 0, scale = 1;
unsigned serial = 0;
bool attempted = false, expanded = false, editing = false, registered = false, returnRequested = false;

void Send(Json frame) {
    if (auto* connection = room->Connection(); connection && serial) {
        frame["serial"] = serial;
        connection->Send(std::move(frame));
    }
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
            Send({{"type","quick-chat"},{"phrase",it->id}});
    }
    editing = false;
    if (registered) {
        ImGui::SetNextItemWidth(width - 52 * density);
        const bool submitted = ImGui::InputTextWithHint("##room-message","输入消息",
            draft.data(),draft.size(),ImGuiInputTextFlags_EnterReturnsTrue);
        editing = ImGui::IsItemActive();
        ImGui::SameLine();
        if ((ImGui::SmallButton("发送") || submitted) && draft[0]) {
            Send({{"type","free-chat"},{"text",draft.data()}});
            draft.fill(0);
        }
    }
    if (ImGui::SmallButton("回房")) returnRequested = true;
}

void Draw() {
    hits = chat.Draw(canvas,canvas.max.x - 10 * scale,canvas.max.y - inset * scale,
        scale,messages,overlay.BoldFont(),expanded,Picker);
    if (hits.togglePressed) {
        expanded = !expanded;
        if (!expanded) { editing = false; chat.ResetScroll(); }
    }
}

void Refresh(Netplay::NativeLobby& connection) {
    const auto fresh = connection.TakeSnapshot();
    if (!fresh.is_object()) return;
    const auto state = fresh.value("room",Json{});
    if (!state.is_object()) return;
    serial = state.value("startSerial",0u);
    registered = fresh.value("registered",false);
    messages.clear();
    for (const auto& event : fresh.value("chat",Json::array())) {
        const auto type = event.value("type",std::string{});
        const auto seat = event.value("seat",-1);
        auto sender = event.value("name", std::string{});
        const auto seats = state.value("seats",Json::array());
        if (sender.empty() && seat >= 0 && std::size_t(seat) < seats.size() && seats[seat].is_object())
            sender = seats[seat].value("name",std::string{});
        if (sender.empty()) sender = seat < 0 ? "观战" : "P" + std::to_string(seat + 1);
        if (type == "free-chat") messages.push_back({std::move(sender),event.value("text",std::string{})});
        if (type == "quick-chat") {
            const auto id = event.value("phrase",std::string{});
            const auto it = std::find_if(quickPhrases.begin(),quickPhrases.end(),
                [&id](const auto& phrase) {return phrase.id == id;});
            if (it != quickPhrases.end()) messages.push_back({std::move(sender),std::string(it->text)});
        }
    }
}
}

void AttachRoomChat(netplay::RoomHost& host, std::string path, float insetPixels) {
    room = &host;
    font = std::move(path);
    inset = insetPixels;
}

void DetachRoomChat() {
    room = nullptr;
    window = nullptr;
    overlay.Close();
    finger.reset();
    hits = {};
    draft.fill(0);
    messages.clear();
    serial = 0;
    attempted = expanded = editing = registered = returnRequested = false;
    chat.ResetScroll();
}

void DrawRoomChat(SDL_Window* owner, int x, int y, int width, int height) {
    if (!room || !room->Connection()) return;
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
    Refresh(*room->Connection());
    overlay.Draw(Draw);
}

bool HandleRoomChatEvent(const SDL_Event& event) {
    if (!window) return false;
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
