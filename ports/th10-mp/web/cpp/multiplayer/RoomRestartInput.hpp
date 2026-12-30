#pragma once
#include "InputLanes.hpp"

namespace th10::multiplayer {
// Local host intent, never part of the game snapshot. Replay of a predicted
// menu choice may cancel it or attribute it to a different player.
struct RoomRestartInput {
    bool managed=false;
    u32 pending=Netplay::INVALID_FRAME;
    u32 published=Netplay::INVALID_FRAME;

    void Record(u32 frame,const InputLanes::State& lanes,u32 local,u16 mask) {
        if (pending!=Netplay::INVALID_FRAME || frame==Netplay::INVALID_FRAME ||
            (published!=Netplay::INVALID_FRAME && frame<=published)) return;
        // All seats see the same merged button edge. Only the originating
        // seat requests a vote, with the first seat breaking a same-tick tie.
        for (u32 i=0;i<InputLanes::kSeatCount;++i) {
            if (!(lanes.seats[i].raw_pressed&mask)) continue;
            if (local==i) pending=frame;
            break;
        }
    }
    void Rewind(u32 first) {
        if (pending>=first) pending=Netplay::INVALID_FRAME;
    }
    bool Take(u32 confirmed) {
        if (pending==Netplay::INVALID_FRAME || confirmed==Netplay::INVALID_FRAME || pending>confirmed) return false;
        published=pending;
        pending=Netplay::INVALID_FRAME;
        return true;
    }
};
}
