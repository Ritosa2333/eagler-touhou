#pragma once

#include <eagler/overlay/ChatHud.hpp>
#include <functional>
#include <optional>

namespace eagler::overlay {

enum class RoomChatAction { Quick, Free };

struct RoomChatView {
    unsigned round = 0;
    bool canSendFreeChat = false;
    std::vector<ChatHudMessage> messages;
    std::array<std::string,ChatComposer::slots> favorites{};
    std::array<std::string,2> playerNames{};
    std::optional<unsigned> probeLossPermille;
};

struct RoomChatTransport {
    // Return whether chat is available. Update the view when the room changes.
    std::function<bool(RoomChatView&)> poll;
    std::function<void(unsigned round, RoomChatAction, std::string_view)> send;
};

void AttachRoomChat(RoomChatTransport transport, std::string font, float bottomInset);
}
