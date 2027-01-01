#pragma once
#include <nlohmann/json.hpp>
#include <algorithm>
#include <cstdint>
#include <limits>
#include <string>
#include <string_view>
#include <utility>
#include <vector>

namespace eagler::netplay {
// For hosts that retain the lobby socket across a unanimous restart. Each
// update must be a snapshot from the adopted lobby, never a peer packet.
class RoomRestart {
public:
    struct Ballot {
        std::string id,status;
        unsigned accepted=0;
        std::uint64_t deadline=0;
        bool canVote=false;
    };

private:
    std::string code_,generation_,client_;
    unsigned serial_,players_,seat_;
    bool spectator_;
    std::vector<std::string> roster_;
    std::uint64_t settingsVersion_=0; // Legacy lobbies omit the revision.
    std::string vote_;
    bool countdown_=false;
    Ballot ballot_;
    bool available_=false;

    // A serial may have several proposals. Relay ids are opaque and an
    // intermediate result can be coalesced, so only reject known old ids
    // or a backwards step within the latest one. Keep the history bounded
    // to one RoomHost inbox worth of distinct proposals.
    std::vector<std::string> proposals_;
    std::string latestStatus_;
    bool Superseded(const nlohmann::json& vote) const {
        if (proposals_.empty() || !vote.contains("id") || !vote["id"].is_string()) return false;
        const auto& id=vote["id"].get_ref<const std::string&>();
        if (id!=proposals_.back())
            return std::find(proposals_.begin(),proposals_.end(),id)!=proposals_.end();
        if (!vote.contains("status")) return false;
        if (latestStatus_=="countdown") return vote["status"]=="voting";
        return (latestStatus_=="expired" || latestStatus_=="cancelled" || latestStatus_=="rejected") &&
            vote["status"]!=latestStatus_;
    }
public:
    RoomRestart(std::string code,std::string generation,std::string client,unsigned serial,
                unsigned players,unsigned seat,bool spectator)
        : code_(std::move(code)),generation_(std::move(generation)),client_(std::move(client)),
          serial_(serial),players_(players),seat_(seat),spectator_(spectator) {}

    bool ForClient(std::string_view client) const { return client==client_; }
    unsigned Serial() const { return serial_; }
    const std::string& Vote() const { return vote_; }
    bool Countdown() const { return countdown_; }
    unsigned Players() const { return players_; }
    const std::string& Code() const { return code_; }
    bool Loaded(std::string_view generation) const { return generation==generation_; }
    const Ballot& Prompt() const { return ballot_; }
    bool CanRequest() const { return available_ && !spectator_ && !countdown_ && vote_.empty(); }
    bool MayVote(std::string_view id,std::uint64_t now) const {
        return available_ && ballot_.canVote && id==vote_ && now<ballot_.deadline;
    }
    void Disconnect() {
        available_=false;
        ballot_={};
    }

    // The adopting socket owns the room code. Only a matching instance from
    // that socket may confirm a vote or replace the serial held by the game.
    bool ObserveLobby(const nlohmann::json& frame,const std::string& instance,std::uint64_t now) {
        if (!frame.contains("type") || (frame["type"]!="state" && frame["type"]!="start")) return false;
        if (!frame.contains("room") || instance.empty()) return false;
        const auto& room=frame["room"];
        if (!room.contains("roomInstance") || room["roomInstance"]!=instance ||
            !room.contains("startSerial") || !room["startSerial"].is_number_unsigned() ||
            room["startSerial"]<serial_) return false;
        if (frame["type"]=="start" && (!frame.contains("serial") ||
                !frame["serial"].is_number_unsigned() || frame["serial"]!=room["startSerial"])) return false;
        if (room["startSerial"]!=serial_ && (!room.contains("phase") || room["phase"]!="starting")) return false;
        if (room["startSerial"]==serial_ && room.contains("restartVote") &&
            Superseded(room["restartVote"])) return false;
        Disconnect();
        bool current=false;
        if (Observe({{"code",code_},{"room",room},{"start",{{"serial",room["startSerial"]}}}},&current)) return true;
        if (!current || room["phase"]!="running") return false;
        available_=room.contains("restartAvailable") && room["restartAvailable"]==true;
        if (!room.contains("restartVote")) return false;
        const auto& raw=room["restartVote"];
        if (!raw.contains("id") || !raw["id"].is_string() || raw["id"]=="" ||
            !raw.contains("status") || !raw["status"].is_string() ||
            !raw.contains("remainingMs") || !raw["remainingMs"].is_number_unsigned() ||
            !raw.contains("accepted") || !raw["accepted"].is_array()) return false;
        unsigned mask=0;
        for (const auto& index:raw["accepted"]) {
            if (!index.is_number_unsigned() || index>=players_ || (mask&(1u<<index.get<unsigned>()))) return false;
            mask|=1u<<index.get<unsigned>();
        }
        ballot_={raw["id"].get<std::string>(),raw["status"].get<std::string>(),
                 static_cast<unsigned>(raw["accepted"].size()),
                 now+std::min<std::uint64_t>(20'000,raw["remainingMs"].get<std::uint64_t>()),
                 available_ && !vote_.empty() && !(mask&(1u<<seat_))};
        if (proposals_.empty() || proposals_.back()!=ballot_.id) {
            if (proposals_.size()==64) proposals_.erase(proposals_.begin());
            proposals_.push_back(ballot_.id);
        }
        latestStatus_=ballot_.status;
        return false;
    }

    bool Observe(const nlohmann::json& snapshot, bool* current=nullptr) {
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
        const auto revision=room.find("settingsVersion");
        if (revision!=room.end() && (!revision->is_number_unsigned() || *revision==0)) return false;
        const auto settings=revision==room.end()?0:revision->get<std::uint64_t>();
        if (!roster_.empty() && (players!=roster_ || settings!=settingsVersion_)) return false;
        if (room.at("startSerial")==serial_) {
            if (current) *current=true;
            if (roster_.empty()) {
                roster_=std::move(players);
                settingsVersion_=settings;
            }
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
        proposals_.clear();
        latestStatus_.clear();
        vote_.clear();
        countdown_=false;
        return true;
    }
};
}
