#pragma once

#include <SDL3/SDL_events.h>
#include <SDL3/SDL_video.h>
#include <eagler/overlay/ConnectionStatus.hpp>
#include <cstdint>
#include <optional>
#include <string>

namespace Netplay { class NativeRoomTransport; }
namespace eagler::netplay { class RoomHost; }
namespace eagler::overlay {

enum class RoomChatLayout { Cooperative, Versus };
void AttachNativeRoomChat(netplay::RoomHost& host, std::string font, RoomChatLayout layout,
                          Netplay::NativeRoomTransport* routes = nullptr);
// Updated from the active player session, independent of lobby availability.
void SetWaitingForPeer(bool waiting);
// The host may offer a way out of a stalled match before the shared
// waiting banner appears. Both signals must clear to dismiss the prompt.
void SetWaitingForPeer(bool waiting, bool exitShortcut);
// A local recording warning is independent of chat and is never broadcast.
void PreviewFullReplaySlots(const std::string& fallbackFont);
void SetRoomReplaySlotsFull(bool full, const std::string& fallbackFont = {}, bool results = false);
// The Android HUD is linked independently of the game's touch configuration.
void PreviewFullReplaySlots(const std::string& fallbackFont, int locale);
void SetRoomReplaySlotsFull(bool full, const std::string& fallbackFont, bool results, int locale);
// A temporary reservation does not mean there are 99 recordings to delete.
void SetRoomReplaySlotsBusy(const std::string& fallbackFont, bool results, int locale = -1);
// Local, display only. Manual slots are zero based (0..24). Pass -1 to
// dismiss either notice. Errors replace the question and expire on their own.
void SetReplayOverwrite(int slot, const std::string& fallbackFont = {}, int locale = -1);
void ShowReplaySaveError(int slot, bool changed, const std::string& fallbackFont = {}, int locale = -1);
void SetRoomMatchStats(std::optional<MatchStats> stats);
void ClearRoomPeerLinks();
void SetRoomPeerLink(unsigned remoteSeat, PeerHudStatus status, std::optional<unsigned> lossPermille);
void DetachRoomChat();
void DrawRoomHud(SDL_Window* window, int x, int y, int width, int height);
// Touch settings can cover the warning. Continue drawing the rest of the HUD.
void DrawRoomHud(SDL_Window* window, int x, int y, int width, int height, bool showReplayWarning);
// No result until the first visible draw on the current window and GL context.
// A failed initialization cannot offer an interactive wait on that context.
std::optional<bool> RoomHudReady();
bool HandleRoomChatEvent(const SDL_Event& event);
bool RoomAbandonPromptOpen();
#ifdef EAGLER_WEB_ROOM_HUD
bool RoomChatExpanded();
bool TakeRoomAbandonRequest();
void RoomAbandonFailed();
bool HandleBrowserRoomTouch(unsigned type, int id, float x, float y);
void CancelBrowserRoomTouch();
#endif
// Use the title's logical menu actions after keyboard and pad mapping, before netplay capture.
struct RoomMenuBindings {
    std::uint16_t up, down, left, right, confirm, cancel;
};
std::uint16_t FilterRoomMenuInput(std::uint16_t held, RoomMenuBindings bindings);
bool RoomMenuOpen();
bool RoomChatCapturesKeyboard();
// Return shortcuts call this on press. True means the wait UI owns the
// request, including repeats while the player or the room is answering.
// Only TakeRoomReturnRequest() can then authorize leaving the game.
bool RequestRoomReturnIfWaiting();
// Active hosts poll every frame. Leaving a stalled game additionally needs
// an explicit choice and confirmation from the room.
bool TakeRoomReturnRequest();
}
