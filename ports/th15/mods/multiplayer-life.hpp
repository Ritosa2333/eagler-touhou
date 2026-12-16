#pragma once
#include "PlayerLife.hpp"
#include "hooks.hpp"

namespace th15::multiplayer_hooks {

REDIRECT(PlayerLife::hit, EffectManager::create)
u32 hit_effect(const PlayerLife& player, EffectManager& effects, i32 script, const Vec3& position) {
    return effects.create(script, position, 0, player.presentation_seat);
}

REDIRECT(PlayerLife::commit_death, EffectManager::tracked)
u32 miss_effect(const PlayerLife& player, EffectManager& effects, i32 script, const Vec3& position) {
    return effects.tracked(script, position, 0, player.presentation_seat);
}

WRAP_WITH_CONDITION(PlayerLife::commit_death, STORE,
                    session.extra_lives = wrapping_add(session.extra_lives, -1))
bool challenge_miss(PlayerLife& player) {
    auto& session = player.session_state();
    if (!session.challenge) return true;
    if (session.challenge_misses != 0xffffffffu) ++session.challenge_misses;
    return false;
}

}
