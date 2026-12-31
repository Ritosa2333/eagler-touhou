#pragma once

#include <cstdint>
#include <optional>
#include <string>
#include <nlohmann/json.hpp>

namespace eagler::netplay {

// One outstanding decision on the game's lobby socket. A reconnect can
// change the socket, but never the room, run, player or request identity.
class RoomAbandon {
    using Json = nlohmann::json;
public:
    void Disconnect() { supported_ = false; }
    bool Pending() const { return !id_.empty(); }
    bool CanAbandon(const std::string& instance, unsigned serial) const {
        return supported_ && seated_ && !Pending() && !delivered_ && !consumed_ &&
               instance == instance_ && serial == serial_;
    }

    void Observe(const Json& frame, const std::string& instance, const std::string& client, unsigned serial) {
        if (instance.empty() || client.empty() || !serial || !frame.contains("type")) return;
        if (frame["type"]=="run-abandon-result") {
            if (supported_ && seated_ && !id_.empty() && serial==serial_ && instance==instance_ &&
                frame.contains("roomInstance") && frame["roomInstance"]==instance_ &&
                frame.contains("serial") && frame["serial"].is_number_unsigned() && frame["serial"]==serial_ &&
                frame.contains("id") && frame["id"]==id_ && frame.contains("ok") && frame["ok"]==true &&
                frame.contains("seat") && frame["seat"].is_number_unsigned() && frame["seat"]<players_)
                delivered_=true;
            return;
        }
        if ((frame["type"]!="state" && frame["type"]!="start") || !frame.contains("room")) return;
        const auto& room=frame["room"];
        if (!room.contains("roomInstance") || room["roomInstance"]!=instance ||
            !room.contains("startSerial") || room["startSerial"]!=serial) return;
        if (frame.contains("roomDirectory")) {
            const auto& directory=frame["roomDirectory"];
            supported_=directory.contains("runAbandon") && directory["runAbandon"]==true;
        }
        if (serial!=serial_) {
            serial_=serial;
            instance_=instance;
            id_.clear();
            delivered_=consumed_=false;
        }
        seated_=false;
        if (instance_!=instance || !room.contains("playerCount") || !room["playerCount"].is_number_unsigned() ||
            room["playerCount"]<2u || room["playerCount"]>4u ||
            !room.contains("seats") || !room["seats"].is_array()) return;
        const unsigned count=room["playerCount"];
        if (room["seats"].size()<count) return;
        for (unsigned i=0; i<count; ++i) {
            const auto& seat=room["seats"][i];
            if (!seat.contains("clientId") || seat["clientId"]!=client) continue;
            if (!id_.empty() && (seat_!=i || players_!=count)) return;
            seat_=i;
            players_=count;
            seated_=true;
            // The active requester must receive the matching reply. Other
            // players can also learn the outcome on a restored lobby socket.
            if (supported_ && room.contains("abandonedBy")) {
                const auto& first=room["abandonedBy"];
                if (first.is_number_unsigned() && first<count && first!=seat_) delivered_=true;
            }
            return;
        }
    }

    template<class Send>
    std::optional<bool> Poll(bool requested, unsigned serial, bool connected, std::uint64_t now, Send send) {
        if (serial!=serial_ || consumed_) return false;
        if (delivered_) {
            consumed_=true;
            id_.clear();
            return true;
        }
        if (id_.empty()) {
            if (!requested || !seated_) return false;
            id_=std::to_string(serial)+"-"+std::to_string(++sequence_);
            first_=next_=now;
        }
        // A missing receipt is inconclusive. Let the user retry, never
        // return to the lobby or invent a successful local departure.
        if (now-first_>=10000 || (connected && (!supported_ || !seated_))) {
            id_.clear();
            return false;
        }
        if (connected && now>=next_) {
            next_=now+1000;
            send({{"type","run-abandon"},{"roomInstance",instance_},{"serial",serial},{"id",id_}});
        }
        return std::nullopt;
    }

private:
    std::string instance_, id_;
    unsigned serial_=0, seat_=0, players_=0, sequence_=0;
    std::uint64_t first_=0, next_=0;
    bool supported_=false, seated_=false, delivered_=false, consumed_=false;
};

}
