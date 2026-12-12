#include <eagler/overlay/RoomChat.hpp>
#include <eagler/overlay/RoomChatTransport.hpp>
#include <eagler/wasm/Export.hpp>
#include <SDL3/SDL_timer.h>
#include <emscripten.h>
#include <chrono>
#include <utility>

namespace {
eagler::overlay::RoomChatView pending;
bool updated = false;

EM_JS(int, room_probe_loss_permille, (), {
    const room = globalThis.__eaglerPeerTransport;
    if (room?.route !== 'rtc' || room.playerCount !== 2) return -1;
    return room.peers.get(1 - room.localPlayer)?.adaptive?.activeProbeLossPermille?.() ?? -1;
});

EM_JS(void, send_room_chat, (unsigned round, unsigned action, const char* text, unsigned length), {
    const bytes = HEAPU8.subarray(text, text + length);
    Module['sendRoomHudChat']?.(round, action, new TextDecoder().decode(bytes));
});
}

extern "C" {

// One shared transfer per message. The receiver copies it before returning.
EAGLER_WASM_EXPORT("eagler_room_hud_buffer") char* eagler_room_hud_buffer() {
    static char buffer[512 + 2048 + 1];
    return buffer;
}

EAGLER_WASM_EXPORT("eagler_room_hud_open") void eagler_room_hud_open(float bottomInset) {
    using namespace eagler::overlay;
    AttachRoomChat({
        [next = Uint64{}, loss = std::optional<unsigned>{}](RoomChatView& view) mutable {
            if (std::exchange(updated,false)) view = std::move(pending);
            const auto now = SDL_GetTicks();
            if (now >= next) {
                const int sample = room_probe_loss_permille();
                loss = sample < 0 ? std::nullopt : std::optional<unsigned>(sample);
                next = now + 500;
            }
            view.probeLossPermille = loss;
            return view.round != 0;
        },
        [](unsigned round, RoomChatAction action, std::string_view text) {
            send_room_chat(round,static_cast<unsigned>(action),text.data(),text.size());
        },
    },"/unifont.otf",bottomInset);
}

EAGLER_WASM_EXPORT("eagler_room_hud_begin") void eagler_room_hud_begin(unsigned round, int canSend) {
    pending = {round,canSend != 0,{}};
    updated = false;
}

EAGLER_WASM_EXPORT("eagler_room_hud_favorite")
void eagler_room_hud_favorite(unsigned slot, const char* id, unsigned length) {
    if (id && length <= 64 && slot < pending.favorites.size())
        pending.favorites[slot].assign(id, length);
}

EAGLER_WASM_EXPORT("eagler_room_hud_message")
void eagler_room_hud_message(const char* sender, unsigned senderBytes, const char* text,
                            unsigned textBytes, int remainingMs) {
    if (!sender || senderBytes > 512 || !text || textBytes > 2048 || pending.messages.size() >= 50) return;
    const auto now = std::chrono::duration_cast<std::chrono::milliseconds>(
        std::chrono::steady_clock::now().time_since_epoch()).count();
    const auto expires = remainingMs < 0 ? 0 : now + remainingMs;
    pending.messages.push_back({std::string(sender,senderBytes),std::string(text,textBytes),expires});
}

EAGLER_WASM_EXPORT("eagler_room_hud_commit") void eagler_room_hud_commit() {
    updated = true;
}

EAGLER_WASM_EXPORT("eagler_room_hud_return_requested") int eagler_room_hud_return_requested() {
    return eagler::overlay::TakeRoomReturnRequest();
}

EAGLER_WASM_EXPORT("eagler_room_hud_input") int eagler_room_hud_input() {
    return eagler::overlay::RoomChatCapturesKeyboard() ? 2 : eagler::overlay::RoomChatExpanded() ? 1 : 0;
}

EAGLER_WASM_EXPORT("eagler_room_hud_text") void eagler_room_hud_text(const char* text) {
    auto* window = SDL_GL_GetCurrentWindow();
    if (!window || !text || !*text || !eagler::overlay::RoomChatCapturesKeyboard()) return;
    SDL_Event event{};
    event.type = SDL_EVENT_TEXT_INPUT;
    event.text.windowID = SDL_GetWindowID(window);
    event.text.text = text;
    eagler::overlay::HandleRoomChatEvent(event);
}

EAGLER_WASM_EXPORT("eagler_room_hud_close") void eagler_room_hud_close() {
    eagler::overlay::DetachRoomChat();
    pending = {};
    updated = false;
}
}
