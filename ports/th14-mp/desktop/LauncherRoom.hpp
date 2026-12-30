#pragma once

#include "multiplayer/RoomSetupTh14.hpp"
#include <eagler/netplay/CooperativeRoomLaunch.hpp>

namespace th11::desktop {

struct LauncherRoom {
    eagler::netplay::CooperativeRoomLaunch room;
    std::array<unsigned, 20> words{};

    LauncherRoom(const nlohmann::json& source, const eagler::io::NativeRuntime& runtime)
        : room(source, "th14mp") {
        if (room.generation != runtime.runtimeGeneration)
            throw std::runtime_error("th14 room requires the prepared Runtime generation");
        const auto& settings = source.at("room");
        if (room.mode > 1 || settings.value("inputDelayAuto", false) ||
            (!room.challenge && settings.value("challengeKeepBullets", false)))
            throw std::runtime_error("Invalid th14 room settings");

        // Both timing modes allow a manual delay. Match the existing Web th14_room_open layout.
        const auto delay = settings.contains("inputDelay")
            ? room.Number(settings.at("inputDelay"), room.mode ? 9 : 8) : 0;
        words = {2, room.count, room.seat, room.difficulty, room.seed, room.session[0], room.session[1], delay};
        for (unsigned i = 0; i < room.count; ++i) {
            if (room.loadouts[i] >= 6) throw std::runtime_error("Invalid th14 loadout");
            words[8 + 2 * i] = room.loadouts[i] / 2;
            words[9 + 2 * i] = room.loadouts[i] % 2;
        }
        for (unsigned i = 0; i < runtime.build.size(); ++i) words[14 + i] = runtime.build[i];
        words[18] = room.mode ? 0 : RoomSetupTh14::max_prediction;
        words[19] = unsigned(room.challenge) | (unsigned(room.keepBullets) << 1);
    }

    const char* viewer() const { return room.spectator ? room.client.c_str() : ""; }
};

}  // namespace th11::desktop
