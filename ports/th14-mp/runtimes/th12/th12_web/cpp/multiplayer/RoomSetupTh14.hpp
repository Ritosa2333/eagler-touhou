#pragma once
#include "../game/CoopTh14.hpp"
#include <eagler/netplay/InputReplay.hpp>

namespace th11 {
struct RoomSetupTh14 {
    u64 id=0;
    bool challenge=false,keep_bullets_on_miss=false,bounded_beams=true;
    static constexpr u32 max_prediction=12;
    u32 difficulty=0,seed=0,seats=0,local=0,delay=0,prediction=0;
    std::array<Th14CoopLoadout,3> loadouts{};
    std::array<u32,4> build{};
    bool valid()const;
    u32 abi()const;
    std::vector<u8> describe()const;
    bool read(const Netplay::InputReplayInfo&,const std::array<u32,4>&);
};
}
