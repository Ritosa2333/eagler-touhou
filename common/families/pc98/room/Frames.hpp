#pragma once
#include <array>
#include <cstdint>

namespace eagler::pc98 {
struct RoomRules {
    unsigned title=0, players=0, seat=0, seed=0, difficulty=0, balls=2;
    std::array<unsigned,3> loadouts{};
    bool spectator=false, focus=true, rapid=true, hitboxes=false;
    bool restrictSpeed=false, challenge=false, keepBullets=false;
    unsigned spares=2,bombs=2;
};

struct RoomFrame {
    unsigned frame=0;
    std::array<std::uint64_t,3> inputs{};
    bool restart=false;
};
}
