#pragma once
#include "Types.hpp"
#include "hooks.hpp"

namespace th15::mod_fields {

struct PlayerLifeSession {
    ROLLBACK_FIELD u32 challenge_misses = 0;
    ROLLBACK_FIELD bool challenge = false;
    ROLLBACK_FIELD bool keep_bullets_on_miss = false;
};

struct PlayerLife {
    ROLLBACK_FIELD i32 base_bombs = 3;
    PRESENTATION_FIELD u8 presentation_seat = 0;
};

}
