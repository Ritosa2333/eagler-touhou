#include <eagler/overlay/RoomChat.hpp>
#include <eagler/overlay/RoomChatTransport.hpp>
#include "NativeQuickChat.hpp"
#include "SdlWindowContext.hpp"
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
MatchStatsBuffer matchStats;
struct PeerLink {
    PeerHudStatus status;
    std::optional<unsigned> lossPermille;
};
std::array<std::optional<PeerLink>, std::tuple_size_v<decltype(view.playerNames)>> peers;
detail::SdlWindowContext host;
std::optional<std::pair<SDL_TouchID, SDL_FingerID>> finger;
std::optional<SDL_MouseID> mouse;
std::string font;
ChatComposer composer;
HudRect canvas;
ChatHudHitboxes hits;
RoomChatLayout layout{};
float scale = 1;
bool ready = false, chatAvailable = false, expanded = false, returnRequested = false;

bool HitsChat(float x, float y) {
    return hits.toggle.Contains(x,y) || hits.history.Contains(x,y) || hits.picker.Contains(x,y);
}

void CancelInput() {
    finger.reset();
    mouse.reset();
    composer.editing = false;
    overlay.SuspendInput();
}

void Send(RoomChatAction action, std::string_view value) {
    if (view.round && transport.send) transport.send(view.round,action,value);
}

const auto& CurrentPhrase(unsigned slot) {
    const auto index = composer.Index(slot);
    if (!composer.page && slot < view.favorites.size() && !view.favorites[slot].empty()) {
        const auto it = std::find_if(quickPhrases.begin(),quickPhrases.end(),
            [slot](const auto& phrase) {return phrase.id == view.favorites[slot];});
        if (it != quickPhrases.end()) return *it;
    }
    return quickPhrases[index];
}

void ChoosePhrase(unsigned slot) {
    if (composer.Index(slot) < quickPhrases.size()) Send(RoomChatAction::Quick,CurrentPhrase(slot).id);
}

void Picker(float width, float density) {
    const auto action = composer.Draw(width,density,view.canSendFreeChat,quickPhrases.size(),
        [](unsigned index){ return composer.page ? quickPhrases[index].text : CurrentPhrase(index).text; });
    if (action.returnToRoom) returnRequested = true;
    if (action.slot >= 0) ChoosePhrase(static_cast<unsigned>(action.slot));
    if (!action.text.empty()) Send(RoomChatAction::Free,action.text);
}

void Draw() {
    if (auto stats = matchStats.Take()) {
        auto& draw = *ImGui::GetBackgroundDrawList();
        draw.PushClipRect(canvas.min,canvas.max,true);
        const float left = canvas.min.x + 10 * scale;
        float x = left;
        unsigned links = 0;
        for (unsigned seat = 0; seat < peers.size(); ++seat) {
            const auto& peer = peers[seat];
            if (!peer) continue;
            const auto& name = view.playerNames[seat];
            x = DrawPeerStatus(draw,{x,canvas.max.y - 12 * scale},scale,
                name.empty() ? "P" + std::to_string(seat + 1) : name,
                {},peer->status,overlay.BoldFont()) + 16 * scale;
            // One loss figure only describes a single remote link.
            stats->lossPermille = links++ == 0 ? peer->lossPermille : std::nullopt;
        }
        DrawMatchStats(draw,{left,canvas.min.y + scale},scale,*stats,overlay.BoldFont());
        draw.PopClipRect();
    }
    if (!chatAvailable) return;
    const bool versus = layout == RoomChatLayout::Versus;
    const float right = canvas.max.x - (versus ? 0 : ChatHud::coopRight * scale);
    const float bottom = canvas.max.y - (versus ? 0 : ChatHud::coopBottom * scale);
    hits = chat.Draw(canvas,right,bottom,
        scale,view.messages,overlay.BoldFont(),expanded,Picker);
    if (hits.togglePressed) {
        expanded = !expanded;
        if (!expanded) { composer.editing = false; chat.ResetScroll(); }
    }
}

}

void AttachRoomChat(RoomChatTransport source, std::string path, RoomChatLayout placement) {
    transport = std::move(source);
    font = std::move(path);
    layout = placement;
}

void SetRoomMatchStats(std::optional<MatchStats> stats) {
    matchStats.Update(stats);
}

void SetRoomPeerLink(unsigned remoteSeat, PeerHudStatus status, std::optional<unsigned> lossPermille) {
    if (remoteSeat < peers.size()) peers[remoteSeat] = PeerLink{std::move(status),lossPermille};
}

void ClearRoomPeerLinks() { peers = {}; }

void DetachRoomChat() {
    transport = {};
    font.clear();
    host = {};
    overlay.Close();
    finger.reset();
    mouse.reset();
    hits = {};
    composer = {};
    view = {};
    matchStats.Update({});
    ClearRoomPeerLinks();
    ready = chatAvailable = expanded = returnRequested = false;
    chat.ResetScroll();
}

void DrawRoomHud(SDL_Window* owner, int x, int y, int width, int height) {
    const bool available = transport.poll && transport.poll(view);
    if (chatAvailable && !available) {
        expanded = false;
        hits = {};
        CancelInput();
    }
    chatAvailable = available;
    // A live match can precede the room handoff. Wait for the font path before
    // binding the window, since a failed atlas is not retried on the same host.
    if (font.empty() || (!chatAvailable && !matchStats)) return;
    // Retry once on each new window or GL context. The room can stay
    // attached across recreation, but its old pointer captures cannot.
    if (host.Window() != owner || !host.Current()) {
        if (!host.Bind(owner)) return;
        CancelInput();
        hits = {};
        std::string glyphs = "观战回房输入消息发送常用全部登录后可自由发言";
        for (const auto& phrase : quickPhrases) glyphs += phrase.text;
        ready = overlay.Open(owner,font,glyphs,true);
    }
    if (!ready) return;
    int logicalW = 0, logicalH = 0, pixelW = 0, pixelH = 0;
    if (!SDL_GetWindowSize(owner,&logicalW,&logicalH) ||
        !SDL_GetWindowSizeInPixels(owner,&pixelW,&pixelH) || pixelW<=0 || pixelH<=0) return;
    const float sx = float(logicalW)/pixelW, sy = float(logicalH)/pixelH;
    canvas = {{x*sx,y*sy},{(x+width)*sx,(y+height)*sy}};
    scale = std::clamp(std::min(width*sx/640,height*sy/480),.65f,2.f);
    overlay.Draw(Draw);
}

bool HandleRoomChatEvent(const SDL_Event& event) {
    auto* window = host.Window();
    if (!ready || !window || !chatAvailable) return false;
    const auto id = SDL_GetWindowID(window);
    if ((event.type == SDL_EVENT_WINDOW_FOCUS_LOST && event.window.windowID == id) ||
        event.type == SDL_EVENT_WILL_ENTER_BACKGROUND) {
        CancelInput();
        return false;
    }
    if ((event.type == SDL_EVENT_KEY_DOWN || event.type == SDL_EVENT_KEY_UP) &&
        event.key.windowID && event.key.windowID != id) return false;
    if (event.type == SDL_EVENT_KEY_UP &&
        (event.key.scancode == SDL_SCANCODE_LALT || event.key.scancode == SDL_SCANCODE_RALT)) {
        expanded = !expanded;
        if (!expanded) CancelInput();
        return true;
    }
    if (expanded && !composer.editing && (event.type == SDL_EVENT_KEY_DOWN || event.type == SDL_EVENT_KEY_UP)) {
        const auto key = event.key.scancode;
        if (key == SDL_SCANCODE_LEFT || key == SDL_SCANCODE_RIGHT) {
            if (event.type == SDL_EVENT_KEY_DOWN && !event.key.repeat) {
                if (key == SDL_SCANCODE_LEFT && composer.page) --composer.page;
                if (key == SDL_SCANCODE_RIGHT && composer.page * ChatComposer::slots < quickPhrases.size())
                    ++composer.page;
            }
            return true;
        }
        if (key >= SDL_SCANCODE_1 && key <= SDL_SCANCODE_9) {
            if (event.type == SDL_EVENT_KEY_DOWN && !event.key.repeat)
                ChoosePhrase(static_cast<unsigned>(key - SDL_SCANCODE_1));
            return true;
        }
        if (key == SDL_SCANCODE_ESCAPE && event.type == SDL_EVENT_KEY_DOWN) {
            expanded = false;
            CancelInput();
            return true;
        }
    }
    if (event.type == SDL_EVENT_FINGER_DOWN || event.type == SDL_EVENT_FINGER_UP ||
        event.type == SDL_EVENT_FINGER_MOTION || event.type == SDL_EVENT_FINGER_CANCELED) {
        if ((event.tfinger.windowID && event.tfinger.windowID != id) || event.tfinger.touchID == SDL_MOUSE_TOUCHID)
            return false;
        int width = 0, height = 0;
        if (!SDL_GetWindowSize(window,&width,&height)) return false;
        const float x = event.tfinger.x * width, y = event.tfinger.y * height;
        const auto contact = std::pair{event.tfinger.touchID,event.tfinger.fingerID};
        if (event.type == SDL_EVENT_FINGER_DOWN && !finger && !mouse && HitsChat(x,y)) finger = contact;
        if (finger != contact) return false;
        SDL_Event pointer{};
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
    if (event.type == SDL_EVENT_MOUSE_MOTION) {
        const auto& move = event.motion;
        if (finger || move.windowID != id || move.which == SDL_TOUCH_MOUSEID ||
            (mouse && mouse != move.which)) return false;
        overlay.HandleEvent(event);
        return mouse.has_value() || HitsChat(move.x,move.y);
    }
    if (event.type == SDL_EVENT_MOUSE_BUTTON_DOWN || event.type == SDL_EVENT_MOUSE_BUTTON_UP) {
        const auto& button = event.button;
        if (finger || button.windowID != id || button.which == SDL_TOUCH_MOUSEID || button.button != SDL_BUTTON_LEFT)
            return false;
        if (mouse && mouse != button.which) return false;
        if (event.type == SDL_EVENT_MOUSE_BUTTON_DOWN && !mouse && HitsChat(button.x,button.y)) mouse = button.which;
        const bool owned = mouse.has_value();
        if (event.type == SDL_EVENT_MOUSE_BUTTON_UP) mouse.reset();
        overlay.HandleEvent(event);
        return owned;
    }
    if (event.type == SDL_EVENT_MOUSE_WHEEL) {
        const auto& wheel = event.wheel;
        return wheel.windowID == id && HitsChat(wheel.mouse_x,wheel.mouse_y) && overlay.HandleEvent(event);
    }
    return composer.editing && overlay.HandleEvent(event);
}

#ifdef EAGLER_WEB_ROOM_HUD
bool RoomChatExpanded() { return expanded; }

// The launcher can own contacts before they reach SDL. Keep its finger IDs
// separate from contacts reported directly by the canvas.
constexpr SDL_TouchID browserForwardedTouch = static_cast<SDL_TouchID>(-3);

bool HandleBrowserRoomTouch(unsigned type, int id, float x, float y) {
    auto* window = host.Window();
    if (!ready || !window || !chatAvailable || type > 2) return false;
    constexpr SDL_EventType events[]{SDL_EVENT_FINGER_DOWN,SDL_EVENT_FINGER_MOTION,SDL_EVENT_FINGER_UP};
    SDL_Event event{};
    event.tfinger.type = events[type];
    event.tfinger.windowID = SDL_GetWindowID(window);
    event.tfinger.touchID = browserForwardedTouch;
    event.tfinger.fingerID = static_cast<SDL_FingerID>(id);
    event.tfinger.x = x;
    event.tfinger.y = y;
    return HandleRoomChatEvent(event);
}

void CancelBrowserRoomTouch() {
    if (finger && finger->first == browserForwardedTouch) CancelInput();
}
#endif

bool RoomChatCapturesKeyboard() { return composer.editing && host.Window(); }
bool TakeRoomReturnRequest() { return std::exchange(returnRequested,false); }
}
