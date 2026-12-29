#pragma once

#include "../../../ports/th08-mp/web/cpp/game/GameplayScene.hpp"

namespace th08::multiplayer::fixture {
inline bool apply_committed_input(GameplayScene& game,u32 count){
    // Diagnostic-only lethal hit. InputButton::D is otherwise unused by the
    // recovered gameplay path. Because commit_frame_inputs runs after
    // WorldJournal/Audio BeginFrame, this exercises the same rollback/output
    // ownership as a real bullet collision while allowing one endpoint to
    // predict "no hit" until the delayed authoritative frame arrives.
    constexpr u16 fixture_death_button=8192;
    for(u32 seat=0;seat<count;++seat)if(game.committed_buttons[seat]&fixture_death_button){
        game.committed_buttons[seat]&=~fixture_death_button;
        auto& simulation=game.pilot(seat);auto& state=simulation.status();
        if(state.life.state==0){
            auto* created=game.projectile_pool.next_slot;if(!created)return false;
            for(i32 checked=0;checked<1536&&created->state;++checked)
                if((++created)->state==6)created=game.projectile_pool.bullets;
            if(created->state)return false;
            BulletEmission shot;shot.sprite=0;shot.color=0;shot.position=state.motion.movement.position;
            shot.angle=0;shot.speed=0;shot.ending_speed=0;shot.count=1;shot.layers=1;shot.pattern=0;
            game.bullets.emit(shot);if(game.bullets.invalid()||!created->state)return false;
            // The normal BulletSystem update later in this same game frame
            // performs the lethal collision. Keep the projectile stationary
            // and old enough to execute graze/hit checks immediately.
            created->state=1;created->position=state.motion.movement.position;
            created->velocity={};created->active_time.set(20);
        }
    }
    return true;
}
}
