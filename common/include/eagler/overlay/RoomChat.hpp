#pragma once

#include <SDL3/SDL_events.h>
#include <SDL3/SDL_video.h>
#include <eagler/overlay/ConnectionStatus.hpp>
#include <string>

namespace Netplay { class NativeRoomTransport; }
namespace eagler::netplay { class RoomHost; }
namespace eagler::overlay {

enum class RoomChatLayout { Cooperative, Versus };
void AttachNativeRoomChat(netplay::RoomHost& host, std::string font, RoomChatLayout layout,
                          Netplay::NativeRoomTransport* routes = nullptr);
void SetRoomMatchStats(std::optional<MatchStats> stats);
void ClearRoomPeerLinks();
void SetRoomPeerLink(unsigned remoteSeat, PeerHudStatus status, std::optional<unsigned> lossPermille);
void DetachRoomChat();
void DrawRoomHud(SDL_Window* window, int x, int y, int width, int height);
bool HandleRoomChatEvent(const SDL_Event& event);
#ifdef EAGLER_WEB_ROOM_HUD
bool RoomChatExpanded();
bool HandleBrowserRoomTouch(unsigned type, int id, float x, float y);
void CancelBrowserRoomTouch();
#endif
bool RoomChatCapturesKeyboard();
bool TakeRoomReturnRequest();
}
