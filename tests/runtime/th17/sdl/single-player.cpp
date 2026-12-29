#include "cpp/sdl/BrowserRuntime.cpp"

extern "C" {
EMSCRIPTEN_KEEPALIVE const int* th17_probe_practice_state(){using namespace th17::sdl;static std::array<int,8> v{};v.fill(0);if(app)v={app->practice.enabled,app->practice.advanced,app->practice.information,app->practice.menu,int(app->keyboard_state.keys[8]),int(app->keyboard_state.keys[9]),int(app->keyboard_state.keys[123]),int(app->keyboard_state.keys[82])};return v.data();}
EMSCRIPTEN_KEEPALIVE const int* th17_probe_transition_state(){using namespace th17::sdl;static std::array<int,8> v{};v.fill(-1);if(app&&app->scene()){const auto& s=*app->scene();const auto* p=app->run->previous_scene();v={s.battle.stage,s.controller->age.current,s.background_transition_age,p?p->background_transition_age:-1,s.controller->waiting_for_stage_clear(),p?int(p->background_flags):-1,int(s.background_flags),s.battle.hud->notice_age.current};}return v.data();}
EMSCRIPTEN_KEEPALIVE int th17_probe_finish_stage(){using namespace th17::sdl;return !running&&app&&app->scene()&&app->scene()->progression->next_stage();}
EMSCRIPTEN_KEEPALIVE int th17_probe_tick(){return !th17::sdl::running&&th17::sdl::sample_and_tick();}
EMSCRIPTEN_KEEPALIVE const int* th17_probe_pause_state(){using namespace th17::sdl;static std::array<int,7> value{};value.fill(-1);if(app&&app->pause){const auto& p=app->pause->state;value={int(p.screen),p.phase,p.menu.selected,p.menu.count,p.names.selected,p.name_length,p.age.current};}return value.data();}
}
