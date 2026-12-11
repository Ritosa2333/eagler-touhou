#pragma once

#include <SDL3/SDL_events.h>
#include <SDL3/SDL_video.h>
#include <string>

namespace eagler::netplay { class RoomHost; }
namespace eagler::overlay {

void AttachNativeRoomChat(netplay::RoomHost& host, std::string font, float bottomInset);
void DetachRoomChat();
void DrawRoomChat(SDL_Window* window, int x, int y, int width, int height);
bool HandleRoomChatEvent(const SDL_Event& event);
bool RoomChatCapturesKeyboard();
bool TakeRoomReturnRequest();
}
