#pragma once
#include "game/StageBattle.hpp"
#include <cstring>

namespace th13test {

// A single empty shot block provides just the movement speed used by these
// pickup tests. No player's archive is needed.
struct MovementOnly : th13::EclResourceProvider {
    bool read(const std::string& name, std::vector<th13::u8>& bytes) override {
        if (name != "pl00a.sht" && name != "pl01a.sht" && name != "pl02a.sht") return false;
        bytes.assign(0xf5, 0);
        bytes[2] = 1;
        bytes[0x20] = 4;
        bytes[0xf4] = 0xff;
        const float speed = 4.f;
        std::memcpy(bytes.data() + 0x10, &speed, sizeof speed);
        return true;
    }
    bool animation(th13::u32, const std::string&) override { return false; }
};

}
