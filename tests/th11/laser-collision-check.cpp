#include "GameSession.hpp"
#include <cassert>
#include <memory>

namespace {
using namespace th11;

struct Arena {
    GameSession session;
    GameBattle battle{session.resources, session.animations, session.economy,
                      session.spell_records, session.compositor, session.clear_records};

    Arena() {
        // The hit transition creates effects 76/77 and restores player animation 0.
        auto& core = session.resources.core;
        core.bullet.scripts.resize(78);
        core.players[0].scripts.resize(1);
        const std::vector<u8> stop{2, 0, 8, 0, 0, 0, 0, 0};
        core.bullet.scripts[76].bytes = core.bullet.scripts[77].bytes = stop;
        core.players[0].scripts[0].bytes = stop;
        battle.player = make_player(battle, session.economy);
    }

    std::unique_ptr<PlayerFrame> make_player(PlayerFrameWorld& world, GameEconomy& economy) {
        auto& core = session.resources.core;
        auto player = std::make_unique<PlayerFrame>(core.shots[0], core.players[0], core.bullet,
                                                    session.animations, economy, world, 7, 6);
        player->state.hit_half = {1, 1, 0};
        player->state.life_state = 1;
        player->input.hit_sound = false;
        return player;
    }
};

void single(bool arc, bool left) {
    auto arena = std::make_unique<Arena>();
    auto& battle = arena->battle;
    auto& player = *battle.player;
    player.motion.state.position = {left ? -4.f : 9.f, 0, 0};
    assert(battle.warning_collision({}, 0, 2, 12) == (left ? 2 : 1));
    assert(player.state.life_state == 1);
    if (arc)
        assert(battle.callback_collision({}, 0, 2, 12));
    else
        assert(battle.collision({}, 0, 2, 12) == (left ? 2 : 1));
    assert(player.state.life_state == (left == arc ? 4 : 1));
}

#ifdef TH11_MULTIPLAYER
void multiplayer(bool arc, unsigned left) {
    auto arena = std::make_unique<Arena>();
    auto& battle = arena->battle;
    MultiplayerOptions options;
    options.seat_count = 2;
    battle.enable_multiplayer(options);
    battle.pilots[0]->player = battle.player.get();
    auto& second = *battle.pilots[1];
    second.owned_player = arena->make_player(second, second.economy);
    second.player = second.owned_player.get();
    battle.pilots[left]->player->motion.state.position = {-4, 0, 0};
    battle.pilots[1 - left]->player->motion.state.position = {9, 0, 0};

    auto& right = *battle.pilots[1 - left];
    right.ghost = true;
    assert(battle.warning_collision({}, 0, 2, 12) == 0);
    right.ghost = false;
    assert(battle.warning_collision({}, 0, 2, 12) == 1);
    for (unsigned i = 0; i < 2; ++i)
        assert(battle.pilots[i]->player->state.life_state == 1);
    if (arc)
        assert(battle.callback_collision({}, 0, 2, 12));
    else
        assert(battle.collision({}, 0, 2, 12) == 1);
    const unsigned hit = arc ? left : 1 - left;
    assert(battle.pilots[hit]->player->state.life_state == 4);
    assert(battle.pilots[1 - hit]->player->state.life_state == 1);
    assert(battle.mp_graze_mask == (1u << (1 - hit)));
    assert(battle.LaserWorld::player.x == (arc ? -4.f : 9.f));
}
#endif
}

int main() {
    for (bool arc : {false, true}) {
#ifdef TH11_MULTIPLAYER
        multiplayer(arc, 0);
        multiplayer(arc, 1);
#endif
        single(arc, false);
        single(arc, true);
    }
}
