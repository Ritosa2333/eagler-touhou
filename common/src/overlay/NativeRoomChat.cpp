#include <eagler/overlay/RoomChat.hpp>
#include <eagler/overlay/RoomChatTransport.hpp>
#include <eagler/netplay/RoomHost.hpp>
#include "NativeQuickChat.hpp"
#include <algorithm>
#include <utility>

namespace eagler::overlay {
namespace {
using Json = nlohmann::json;

void Refresh(RoomChatView& view, const Json& fresh) {
    if (!fresh.is_object()) return;
    const auto state = fresh.find("room");
    if (state == fresh.end() || !state->is_object()) return;
    view.round = state->value("startSerial",0u);
    view.canSendFreeChat = fresh.value("registered",false);
    view.messages.clear();
    const auto seats = state->find("seats");
    const auto events = fresh.find("chat");
    if (events == fresh.end() || !events->is_array()) return;
    for (const auto& event : *events) {
        if (!event.is_object()) continue;
        const auto type = event.value("type",std::string{});
        const auto seat = event.value("seat",-1);
        auto sender = event.value("name",std::string{});
        if (sender.empty() && seat >= 0 && seats != state->end() &&
            seats->is_array() && std::size_t(seat) < seats->size() && (*seats)[seat].is_object())
            sender = (*seats)[seat].value("name",std::string{});
        if (sender.empty()) sender = seat < 0 ? "观战" : "P" + std::to_string(seat + 1);
        if (type == "free-chat") {
            view.messages.push_back({std::move(sender),event.value("text",std::string{})});
        } else if (type == "quick-chat") {
            const auto id = event.value("phrase",std::string{});
            const auto phrase = std::find_if(quickPhrases.begin(),quickPhrases.end(),
                [&id](const auto& entry) { return entry.id == id; });
            if (phrase != quickPhrases.end())
                view.messages.push_back({std::move(sender),std::string(phrase->text)});
        }
    }
}
}

void AttachNativeRoomChat(netplay::RoomHost& host, std::string font, float bottomInset) {
    AttachRoomChat({
        [&host](RoomChatView& view) {
            auto* connection = host.Connection();
            if (!connection) return false;
            Refresh(view,connection->TakeSnapshot());
            return true;
        },
        [&host](unsigned round, RoomChatAction action, std::string_view value) {
            auto* connection = host.Connection();
            if (!connection) return;
            if (action == RoomChatAction::Quick)
                connection->Send({{"type","quick-chat"},{"serial",round},{"phrase",value}});
            else
                connection->Send({{"type","free-chat"},{"serial",round},{"text",value}});
        },
    },std::move(font),bottomInset);
}
}
