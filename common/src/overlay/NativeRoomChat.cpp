#include <eagler/overlay/RoomChat.hpp>
#include <eagler/overlay/RoomChatTransport.hpp>
#include <eagler/overlay/NativeRoomLink.hpp>
#include <eagler/netplay/RoomHost.hpp>
#include "NativeQuickChat.hpp"
#include <algorithm>
#include <utility>

namespace eagler::overlay {
PeerHudStatus NativeRoomLink::Observe(const Netplay::NativeRoomTransport::Link& link) {
    PeerHudStatus status;
    switch (link.route) {
    case Route::Udp: status.route = "UDP"; break;
    case Route::Direct: status.route = "direct"; break;
    case Route::Nat4: status.route = "nat4"; break;
    case Route::Swarm: status.route = "Swarm"; break;
    case Route::Turn: status.route = "turn"; break;
    case Route::Reconnecting: status.route = "重连中"; break;
    case Route::Connecting: status.route = "连接中"; break;
    }
    if (route_ != link.route || revision_ != link.revision) {
        count_ = slot_ = 0;
        route_ = link.route;
        revision_ = link.revision;
    }
    status.probesUnanswered = link.probesUnanswered;
    if (!link.rttMs) return status;
    status.rtt = static_cast<int>(*link.rttMs);
    rtts_[slot_] = *link.rttMs;
    slot_ = (slot_ + 1) % rtts_.size();
    count_ = std::min(count_ + 1,rtts_.size());
    if (count_ >= 3) {
        auto sorted = rtts_;
        std::sort(sorted.begin(),sorted.begin() + count_);
        status.variation = sorted[(count_ - 1) * 95 / 100] - sorted[(count_ - 1) / 2];
    }
    return status;
}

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
    // The relay reserves a third slot even for a two-player room.
    const auto seatName = [&](std::size_t seat) {
        if (seats == state->end() || !seats->is_array() || seat >= seats->size() ||
            !(*seats)[seat].is_object()) return std::string{};
        return (*seats)[seat].value("name",std::string{});
    };
    for (std::size_t i = 0; i < view.playerNames.size(); ++i) view.playerNames[i] = seatName(i);
    const auto events = fresh.find("chat");
    if (events == fresh.end() || !events->is_array()) return;
    for (const auto& event : *events) {
        if (!event.is_object()) continue;
        const auto type = event.value("type",std::string{});
        const auto seat = event.value("seat",-1);
        auto sender = event.value("name",std::string{});
        if (sender.empty() && seat >= 0) sender = seatName(seat);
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

static std::string RouteName(std::int64_t worker) {
    return worker == Netplay::NativeRoomTransport::Routes::direct ? "直连" : "Swarm #" + std::to_string(worker);
}

void AttachNativeRoomChat(netplay::RoomHost& host, std::string font, RoomChatLayout layout,
                          Netplay::NativeRoomTransport* routes) {
    AttachRoomChat({
        [&host,routes,notice=std::uint64_t{}](RoomChatView& view) mutable {
            auto* connection = host.Connection();
            if (!connection) return false;
            Refresh(view,connection->TakeSnapshot());
            if (!routes) return true;
            for (unsigned i = 0; i < view.playerNames.size(); ++i) {
                const auto* info = routes->ManualRoutes(i);
                if (!info || info->notice == notice) continue;
                notice = info->notice;
                if (!notice) continue;
                using Result = Netplay::NativeRoomTransport::Routes::Result;
                const auto sender = info->initiator;
                std::string text;
                if (info->result == Result::Switched) {
                    const auto name = sender < view.playerNames.size() ? view.playerNames[sender] : "";
                    text = CompactHudText(name,12) + " 已切换至 " + RouteName(info->current);
                    if (info->previousMs && info->nextMs)
                        text += "\n" + std::to_string(*info->previousMs) + "ms → " +
                                std::to_string(*info->nextMs) + "ms";
                } else if (info->result == Result::Busy) text = "请稍后再试";
                else text = "切换失败，继续使用 " + RouteName(info->current);
                if (view.messages.size() >= 24) view.messages.erase(view.messages.begin());
                view.messages.push_back({"系统",std::move(text)});
            }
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
        [routes](unsigned seat, PeerRoutes& out, bool refresh) {
            const auto* info = routes ? routes->ManualRoutes(seat) : nullptr;
            if (!info) return false;
            if (refresh) routes->RefreshRoutes(seat);
            out.busy = info->busy;
            if (out.ids != info->choices) {
                out.ids = info->choices;
                out.labels.clear();
                for (const auto worker : info->choices) out.labels.push_back(RouteName(worker));
            }
            const auto it = std::find(info->choices.begin(),info->choices.end(),info->current);
            out.current = it == info->choices.end() ? -1 : static_cast<int>(it - info->choices.begin());
            return true;
        },
        [routes](unsigned seat, std::int64_t id) {
            return routes && routes->SelectRoute(seat,id);
        },
        [&host](bool requested) { return host.PollAbandon(requested); },
    },std::move(font),layout);
}
}
