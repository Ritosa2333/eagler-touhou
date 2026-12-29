#pragma once

#include <eagler/netplay/CooperativeRoomLaunch.hpp>
#include "multiplayer/SessionSetup.hpp"

namespace th12host {

// The Web host sends the same 22 words via multiplayerSetupWords. Use the
// game's encoder here so the replay and network formats cannot diverge.
inline th12::multiplayer::SessionSetup launcher_setup(
    const eagler::netplay::CooperativeRoomLaunch& room,
    const eagler::io::NativeRuntime& installed) {
    if (room.generation != installed.runtimeGeneration)
        throw std::runtime_error("th12 room requires the prepared Runtime generation");
    th12::multiplayer::SessionSetup setup;
    setup.version = setup.Version;
    setup.mode = room.mode;
    setup.session_id = room.session[0] | (std::uint64_t(room.session[1]) << 32);
    setup.player_count = room.count;
    setup.local_player = room.seat;
    setup.difficulty = room.difficulty;
    setup.seed = room.seed;
    setup.input_delay = setup.requested_delay = room.delay;
    setup.automatic = room.automatic;
    setup.prediction_reserve = room.reserve;
    setup.selections = room.loadouts;
    setup.build = installed.build;
    setup.challenge = room.challenge;
    setup.keep_bullets_on_miss = room.keepBullets;
    if (!setup.valid()) throw std::runtime_error("Invalid th12 room settings");
    return setup;
}

}
