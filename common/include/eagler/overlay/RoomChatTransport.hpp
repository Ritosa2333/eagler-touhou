#pragma once

#include <eagler/overlay/ChatHud.hpp>
#include <functional>
#include <optional>
#include <eagler/overlay/RoomChat.hpp>

namespace eagler::overlay {

enum class RoomChatAction { Quick, Free };

struct RoomChatView {
    unsigned round = 0;
    bool canSendFreeChat = false;
    std::vector<ChatHudMessage> messages;
    std::array<std::string,ChatComposer::slots> favorites{};
    std::array<std::string,3> playerNames{};
};

struct PeerRoutes {
    std::vector<std::int64_t> ids;
    std::vector<std::string> labels;
    int current = -1;
    bool busy = false;
};

struct RoomChatTransport {
    // Return whether chat is available. Update the view when the room changes.
    std::function<bool(RoomChatView&)> poll;
    std::function<void(unsigned round, RoomChatAction, std::string_view)> send;
    // Empty when this pair cannot renegotiate independently.
    std::function<bool(unsigned, PeerRoutes&, bool refresh)> routes{};
    std::function<bool(unsigned, std::int64_t)> select{};
    // True on a fresh request only. Poll for a reply or another seat's
    // decision. No result keeps the game attached, failure allows a retry.
    std::function<std::optional<bool>(bool requested)> abandon{};
};

void AttachRoomChat(RoomChatTransport transport, std::string font, RoomChatLayout layout);
}
