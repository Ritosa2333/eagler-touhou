#pragma once

#include "Versus.hpp"
#include <eagler/netplay/CooperativeRoomLaunch.hpp>
#include <eagler/netplay/ConfirmedInputWatchdog.hpp>
#include <stdexcept>

namespace th19::native {
// T19N has exactly one opponent. Admission, observers and older relays
// retain the packet deadline. A managed battle times only blocked progress.
struct RoomWait {
    std::uint64_t received = 0;
    bool managed = false;
    Netplay::ConfirmedInputWatchdog blocked;

    bool expired(bool battle, std::uint64_t now) const {
        return !(battle && managed) && now - received > (battle ? 30000u : 180000u);
    }
    bool waiting(Word confirmed, bool advanced, std::uint64_t now) {
        if (!managed || advanced) {
            blocked.Disarm();
            return false;
        }
        return blocked.Observe(confirmed, now);
    }
};

// Validate the launcher request before opening any SDL device or room socket.
struct RoomSetup {
    using Launch = eagler::netplay::CooperativeRoomLaunch;
    Launch launch;
    Match match;
    std::string signal;
    Word sent = 0;
    // Both seats report the same run. The relay settles only matching winners.
    nlohmann::json takeStats(const MatchStats &stats, bool ownsRoom) {
        if (launch.spectator || !ownsRoom || stats.frames <= sent)
            return nullptr;
        nlohmann::json report{
            {"type", "th09-match"}, {"serial", launch.run}, {"start", 0}, {"frames", stats.frames}};
        if (stats.winner >= 0)
            report["winner"] = stats.winner;
        sent = stats.frames;
        return report;
    }
    RoomSetup(const nlohmann::json &request, const std::string &generation) : launch(request, "th19mp") {
        if (launch.generation != generation || launch.count != 2 || launch.difficulty > 3)
            throw std::runtime_error("Invalid TH19 room generation or seat count");
        if (!launch.spectator)
            signal = request.at("signal").get<std::string>();
        const auto &room = request.at("room");
        match.build = generation;
        match.seed = launch.seed ^ (launch.run * 0x9e3779b9u);
        if (!match.seed)
            match.seed = 1;
        match.difficulty = launch.difficulty;
        match.delay = room.contains("inputDelay") ? Launch::Number(room.at("inputDelay"), 8) : 0;
        match.rollback = launch.mode != 1;
        // The title permits mirror matches. Each seat still needs a
        // complete, valid initial selection before in-game character select.
        for (std::size_t i = 0; i < match.characters.size(); ++i)
            match.characters[i] = Launch::Number(room.at("seats").at(i).at("loadout"), 18);
        if (room.contains("th19Rules")) {
            const auto &rules = room.at("th19Rules");
            if (!rules.is_array() || rules.size() != 9)
                throw std::runtime_error("Invalid TH19 rules");
            for (std::size_t i = 0; i < match.rules.size(); ++i)
                match.rules[i] = Launch::Number(rules[i], 38);
        }
        match.validate();
    }
};
} // namespace th19::native
