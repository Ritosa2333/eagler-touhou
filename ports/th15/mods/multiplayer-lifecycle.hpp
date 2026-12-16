#pragma once
#include "PlayerLife.hpp"
#include "hooks.hpp"

namespace th15::multiplayer_hooks {

MODIFY_CONSTANT(PlayerLife::advance_state, age.current < 8)
i32 deathbomb_window(i32 original) {
#if TH15_MULTIPLAYER
    return 16;
#else
    return original;
#endif
}

MODIFY_CONSTANT(PlayerLife::advance_state, session.bombs = 3)
i32 respawn_bombs(const PlayerLife& player, i32) {
    return player.base_bombs;
}

MODIFY_ARG(PlayerLife::advance_state, PlayerLifeServices::bomb_hud, 0)
i32 displayed_bombs(PlayerLife& player, i32) {
    return player.session_state().bombs;
}

WRAP_WITH_CONDITION(PlayerLife::advance_state, BRANCH, age.current < 30,
                    PlayerLifeServices::cancel_lasers_near)
bool clear_on_respawn(PlayerLife& player) {
    return !player.session_state().keep_bullets_on_miss;
}

}
