#pragma once

// Include after WorldExports.cpp in isolated native replay tests.
inline std::array<unsigned, 15> practiceProjection() {
    const auto game = world->gameRandomState();
    return {
        unsigned(world->frame()), game.seed, game.calls, worldDisplayRandom.seed, worldDisplayRandom.calls,
        unsigned(playerRaw.horizontal), unsigned(playerRaw.vertical), unsigned(scoreRaw), unsigned(pointValueRaw),
        unsigned(motivationRaw), unsigned(playerWindowControl.perfectCharge4b4d70),
        std::bit_cast<unsigned>(cumulativeFrozenArea), unsigned(grazeGlobals.powerRaw),
        unsigned(grazeGlobals.grazeCount), playerShotGroups->state().group,
    };
}
