#pragma once

#include "../../../portable/input/TouchController.hpp"
#include "ApplicationState.hpp"

namespace th13::sdl {

inline touhou::input::TouchState game_touch_state(const ApplicationState* app) {
    touhou::input::TouchState state;
    if (!app || !app->run || (app->pause && app->pause->active())) return state;
    if (app->replay_active) {
        state.context = 3;
        return state;
    }
    const auto& battle = app->run->battle;
    state.context = app->run->dialog_active() ? 2 : 1;
    state.instance = app->progress.stage;
    state.ready = battle.player_phase == StageBattle::PlayerPhase::Active && !battle.player_dead;
    state.retain_motion = battle.player_phase == StageBattle::PlayerPhase::Deathbomb && !battle.player_dead;
    state.x = battle.player_x;
    state.y = battle.player_y;
    state.fast = float(battle.speed_orth) / 128;
    state.slow = float(battle.speed_orth_focus) / 128;
    state.min_x = -184;
    state.max_x = 184;
    state.min_y = 32;
    state.max_y = 432;
    return state;
}

}
