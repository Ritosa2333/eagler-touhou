#pragma once
#include <nlohmann/json.hpp>
#include <algorithm>
#include <limits>
#include <string>
#include <string_view>
#include <utility>
#include <vector>

namespace eagler::netplay {
// For hosts that retain the lobby socket across a unanimous restart. Each
// update must be a snapshot from the adopted lobby, never a peer packet.
class RoomRestart {
    std::string code_,generation_,client_;
    unsigned serial_,players_,seat_;
    bool spectator_;
    std::vector<std::string> roster_;
    std::string vote_;
    bool countdown_=false;
public:
    RoomRestart(std::string code,std::string generation,std::string client,unsigned serial,
                unsigned players,unsigned seat,bool spectator)
        : code_(std::move(code)),generation_(std::move(generation)),client_(std::move(client)),
          serial_(serial),players_(players),seat_(seat),spectator_(spectator) {}

    bool ForClient(std::string_view client) const { return client==client_; }
    unsigned Serial() const { return serial_; }
    const std::string& Vote() const { return vote_; }
    bool Countdown() const { return countdown_; }

    bool Observe(const nlohmann::json& snapshot) {
        if (code_.empty() || generation_.empty() || client_.empty() || !serial_) return false;
        if (!snapshot.is_object() || !snapshot.contains("room") || !snapshot.contains("code") || snapshot.at("code")!=code_) return false;
        const auto& room=snapshot.at("room");
        if (!room.is_object() || !room.contains("runtimeGeneration") ||
            room.at("runtimeGeneration")!=generation_ || !room.contains("playerCount") ||
            !room.at("playerCount").is_number_unsigned() || room.at("playerCount")!=players_ || !room.contains("phase") ||
            (room.at("phase")!="starting" && room.at("phase")!="running") ||
            !room.contains("startSerial") || !room.at("startSerial").is_number_unsigned() ||
            !room.contains("seats") || !room.at("seats").is_array() ||
            room.at("seats").size()<players_ || players_<2 || players_>4) return false;
        std::vector<std::string> players;
        for (unsigned i=0;i<players_;++i) {
            const auto& seat=room.at("seats")[i];
            if (!seat.is_object() || !seat.contains("clientId") || !seat.at("clientId").is_string()) return false;
            const auto& id=seat.at("clientId").get_ref<const std::string&>();
            if (id.empty() || std::find(players.begin(),players.end(),id)!=players.end()) return false;
            players.push_back(id);
        }
        if (spectator_) {
            if (std::find(players.begin(),players.end(),client_)!=players.end()) return false;
            if (!room.contains("spectators") || !room.at("spectators").is_array()) return false;
            bool found=false;
            for (const auto& user:room.at("spectators"))
                if (user.is_object() && user.contains("clientId") && user.at("clientId")==client_) found=true;
            if (!found) return false;
        } else if (seat_>=players_ || players[seat_]!=client_) return false;
        if (!roster_.empty() && players!=roster_) return false;
        if (room.at("startSerial")==serial_) {
            if (roster_.empty()) roster_=std::move(players);
            vote_.clear();
            countdown_=false;
            if (room.contains("restartVote")) {
                const auto& vote=room.at("restartVote");
                if (vote.is_object() && vote.contains("status")) {
                    countdown_=vote.at("status")=="countdown";
                    if (!spectator_ && vote.at("status")=="voting" && vote.contains("id") && vote.at("id").is_string())
                        vote_=vote.at("id").get<std::string>();
                }
            }
            return false;
        }
        if (roster_.empty() || serial_==std::numeric_limits<unsigned>::max() ||
            !room.contains("restartFrom") || !room.at("restartFrom").is_number_unsigned() || room.at("restartFrom")!=serial_ ||
            room.at("startSerial")!=serial_+1 || !snapshot.contains("start") ||
            !snapshot.at("start").is_object() || !snapshot.at("start").contains("serial") ||
            !snapshot.at("start").at("serial").is_number_unsigned() || snapshot.at("start").at("serial")!=serial_+1) return false;
        ++serial_;
        vote_.clear();
        countdown_=false;
        return true;
    }
};
}
