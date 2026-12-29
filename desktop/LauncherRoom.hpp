#pragma once

#include "multiplayer/SessionSetup.hpp"
#include <eagler/netplay/CooperativeRoomLaunch.hpp>

namespace th13::multiplayer {

inline nlohmann::json launcher_room(const nlohmann::json& launch, const eagler::io::NativeRuntime& runtime) {
    const eagler::netplay::CooperativeRoomLaunch room(launch, "th13mp");
    if (room.generation != runtime.runtimeGeneration)
        throw std::runtime_error("TH13 room requires the prepared Runtime generation");

    SessionSetup setup;
    setup.version = SessionSetup::Version;
    setup.player_count = room.count;
    setup.local_player = room.seat;
    setup.difficulty = room.difficulty;
    setup.seed = room.seed;
    setup.session_id = room.session[0] | (std::uint64_t(room.session[1]) << 32);
    setup.requested_delay = setup.input_delay = room.delay;
    setup.selections = room.loadouts;
    // The TH13 Web runtime maps all non-delay rooms to wire mode 2.
    setup.mode = room.mode == 1 ? 1 : 2;
    setup.automatic = room.automatic;
    setup.prediction_reserve = room.reserve;
    setup.build = runtime.build;
    setup.challenge = room.challenge;
    setup.keep_bullets_on_miss = room.keepBullets;
    if (!setup.valid()) throw std::runtime_error("Invalid TH13 room options");
    const auto words = EncodeSessionSetup(setup);
    return room.Setup({words.begin(), words.end()});
}

}
