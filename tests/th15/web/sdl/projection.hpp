#pragma once
#include "cpp/sdl/ApplicationState.hpp"

namespace th15::sdl {
inline const i32* project(const ApplicationState& state) {
 static std::array<i32,16> projected{};
 const auto& title=state.title;
 const auto& pause=state.pause;
 const auto& progress=state.progress;
 const auto& run=state.run;
 const auto& ending=state.ending;
 const auto& selection_player=state.selection_player;
 const auto current_destination=state.current_destination;
 const auto frames=state.frames;
 const auto* scene=state.scene();
 projected.fill(0);projected[0]=title?0:ending?2:run?1:-1;projected[1]=current_destination;projected[2]=progress.stage;projected[3]=progress.difficulty;projected[4]=progress.character;projected[5]=progress.stage_frame;projected[6]=i32(progress.scene_flags);projected[7]=i32(frames);
 if(title){projected[8]=i32(title->state.screen);projected[9]=title->state.substate;projected[10]=title->state.menu.cursor;projected[11]=title->state.menu.count;projected[12]=i32(selection_player.mode_flags);}
 else if(scene){projected[8]=scene->battle.score.score;projected[9]=scene->battle.session.extra_lives;projected[10]=scene->battle.session.bombs;projected[11]=scene->battle.session.power;projected[12]=i32(scene->battle.session.mode_flags);projected[13]=scene->battle.session.deaths;projected[14]=pause?i32(pause->state.screen):0;projected[15]=scene->battle.enemy_world.chapter_total;}
 return projected.data();
}
}
