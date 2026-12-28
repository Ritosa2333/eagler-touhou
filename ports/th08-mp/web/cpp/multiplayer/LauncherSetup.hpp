#pragma once
#include <eagler/netplay/CooperativeRoomLaunch.hpp>

namespace th08::multiplayer {

// Same ordering and effective delay policy as multiplayer-host.mjs.
inline nlohmann::json launcher_setup(const nlohmann::json& launch, const eagler::io::NativeRuntime& installed) {
    const eagler::netplay::CooperativeRoomLaunch room(launch,"th08mp");
    const auto mode = room.mode == 1 ? 1u : 0u;
    std::vector<std::uint32_t> words{room.challenge ? 7u : mode ? 6u : 4u,
        room.count,room.seat,room.difficulty,room.seed,room.session[0],room.session[1]};
    words.insert(words.end(),installed.build.begin(),installed.build.end());
    for (auto character : room.loadouts) words.insert(words.end(),{character,0u});
    words.insert(words.end(),{room.delay,8u});
    if (mode || room.challenge) words.insert(words.end(),{mode,std::uint32_t(room.automatic),room.reserve});
    if (room.challenge) words.push_back(room.keepBullets ? 3u : 1u);
    return room.Setup(std::move(words));
}

}
