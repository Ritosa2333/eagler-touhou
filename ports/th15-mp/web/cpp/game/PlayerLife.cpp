// Generated from ports/th15/mods by generate.py. Edit the core or rules there.
#include "PlayerLife.hpp"
namespace th15::multiplayer_hooks {
static u32 hit_effect(const PlayerLife& player, EffectManager& effects, i32 script, const Vec3& position) {
    return effects.create(script, position, 0, player.presentation_seat);
}

static u32 miss_effect(const PlayerLife& player, EffectManager& effects, i32 script, const Vec3& position) {
    return effects.tracked(script, position, 0, player.presentation_seat);
}

static bool challenge_miss(PlayerLife& player) {
    auto& session = player.session_state();
    if (!session.challenge) return true;
    if (session.challenge_misses != 0xffffffffu) ++session.challenge_misses;
    return false;
}

}
namespace th15 {
void PlayerLife::invalidate_spell()noexcept{if(!(spell.flags&1))return;if(spell.frame<60){if(session.bomb_state==1)spell.flags|=32;}else{spell.bonus=0;spell.flags&=~34u;}}
bool PlayerLife::hit(){
    if(!(motion.behavior_flags&8)){if(!sound||!sound(2)){error="Player hit sound unavailable";return false;}}
    if(!multiplayer_hooks::hit_effect(*this, effects, 29,motion.position)){error=effects.error;return false;}invalidate_spell();age.set(0);state=4;invulnerability.set(6);
    if(!visuals.pose(0)){error="Player hit animation failed";return false;}return true;
}
bool PlayerLife::commit_death(){
    multiplayer_hooks::miss_effect(*this, effects, 28,motion.position);if(!effects.error.empty()){error=effects.error;return false;}
    if (multiplayer_hooks::challenge_miss(*this)) session.extra_lives=wrapping_add(session.extra_lives,-1);
    if(session.extra_lives>=0&&(!life_hud||!life_hud(session.extra_lives,session.life_pieces))){error="Player life display unavailable";return false;}
    state=2;age.set(0);invulnerability.set(180);if(!visuals.pose(0)){error="Player death animation failed";return false;}
    for(u32 i=0;i<8;i++){motion.options[i].active=0;if(!visuals.option_remove(i)){error="Player death option animation failed";return false;}}motion.option_count=0;invalidate_spell();
    session.enemy_deaths=wrapping_add(session.enemy_deaths,1);session.enemy_chain=0;if(!(session.mode_flags&0x300)&&session.deaths<999999)session.deaths=wrapping_add(session.deaths,1);return true;
}
}
