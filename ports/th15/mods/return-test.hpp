#pragma once
#include "PlayerLife.hpp"
#include "hooks.hpp"

// Test projection only. Record the original result and make the caller see its inverse.
namespace th15::test_hooks {

// Suppress cancel_death on a successful bomb, leaving failed bombs intact.
MODIFY_VARIABLE(PlayerLife::advance_state, INIT, result, bomb)
i32 suppress_cancel(i32 result) {
    return result == 1 ? 0 : result;
}

MOD_RETURN(PlayerLife::advance_state, 20)
bool record_return(PlayerLife& player, bool result) {
    player.error.push_back(result ? '1' : '0');
    return !result;
}

}
