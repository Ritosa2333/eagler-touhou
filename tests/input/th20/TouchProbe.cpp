#include "../../../ports/th20/portable/input/TouchController.hpp"
#include "../../../ports/th20/src/runtime_state/state.hpp"
#include "../../../ports/th20/src/gameplay/loading_dependencies.hpp"

// Observe the real sample before the host mirrors menu keys onto user bindings.
// A browser poll can span many frame callbacks, so count pulses until it reads.
namespace th20::source::input {
namespace {
extern int playback_escape_ticks;
bool confirm_pulse = false, escape_pulse = false;
unsigned sample_ticks = 0, confirm_pulses = 0, escape_pulses = 0;
int last_motion = 0;
}
}

namespace touhou::input {
struct ObservedGestures : TouchController {
    TouchSample sample(const TouchState& state, std::uint64_t now, bool slow, bool arrows) {
        using namespace th20::source::input;
        auto result = TouchController::sample(state, now, slow, arrows);
        ++sample_ticks;
        const bool replay = state.context == 3;
        confirm_pulse = !replay && result.keys[90];
        escape_pulse = replay ? playback_escape_ticks > 0 : result.keys[27];
        last_motion = replay ? 0 : result.motion;
        confirm_pulses += confirm_pulse;
        escape_pulses += escape_pulse;
        return result;
    }
};
}

#define TouchController ObservedGestures
#include "../../../ports/th20/web/cpp/sdl/InputHost.cpp"
#undef TouchController

extern "C" {
// Read-only coordinates for browser regression checks. Values are game units,
// independent of the canvas size and of the GPU render-target pixel density.
__attribute__((export_name("sdl_player_state"))) const float* sdl_player_state() {
    static float out[4]{};
    using namespace th20::source;
    out[0]=0;
    if(gameplay::controller){
        auto* p=static_cast<player_entity::Player*>(game_session::context(0).objects_04[0]);
        if(p){out[0]=1;out[1]=float(p->state);out[2]=p->position_614.x;out[3]=p->position_614.y;}
    }
    return out;
}
// Read-only touch diagnostics for the browser regression check. Reading drains
// the one-shot counters, so fields 14/15 count pulses that appeared since the
// previous read:
// [context, dragging, analog_active, analog_x, analog_y, confirm_pulse, escape_pulse, pause_state,
//  enabled, ready, motion, buttons_current, buttons_pressed, window_active,
//  confirm_pulses, escape_pulses, sample_ticks, unlimited_used, movement_mode, unlimited_mode,
//  pause_substate, pause_cursor, replay_mode, replay_frame, replay_stage, replay_cursor,
//  dialogue, replay_selection, replay_applied_current, replay_applied_pressed,
//  replay_applied_released, replay_expected_current, replay_expected_pressed,
//  replay_expected_released, player_x, player_y, player_state, rng0_last].
__attribute__((export_name("sdl_touch_probe"))) const float* sdl_touch_probe() {
    static float out[38]{};
    using namespace th20::source;
    const auto& g = input::gestures;
    out[0] = float(g.current_context());
    out[1] = g.active() ? 1.f : 0.f;
    out[2] = input::analog_active ? 1.f : 0.f;
    out[3] = input::analog_x;
    out[4] = input::analog_y;
    out[5] = input::confirm_pulse ? 1.f : 0.f;
    out[6] = input::escape_pulse ? 1.f : 0.f;
    out[7] = pause::controller() ? float(pause::controller()->state) : -1.f;
    out[8] = g.enabled ? 1.f : 0.f;
    out[9] = input::touch_state().ready ? 1.f : 0.f;
    out[10] = float(input::last_motion);
    const auto* buttons = input::button_slot(0);
    out[11] = buttons ? float(buttons->current) : -1.f;
    out[12] = buttons ? float(buttons->pressed) : -1.f;
    out[13] = float(program_entry::window_state.active);
    out[14] = float(input::confirm_pulses);
    out[15] = float(input::escape_pulses);
    out[16] = float(input::sample_ticks);
    out[17] = platform::unlimited_touch_used() ? 1.f : 0.f;
    out[18] = float(g.mode);
    out[19] = g.unlimited ? 1.f : 0.f;
    const auto* paused = pause::controller();
    const auto* recorder = replay::controller();
    out[20] = paused ? float(paused->substate) : -1.f;
    out[21] = paused ? float(paused->cursor.current) : -1.f;
    out[22] = recorder ? float(recorder->mode) : -1.f;
    out[23] = recorder ? float(recorder->frame) : -1.f;
    out[24] = recorder ? float(recorder->active_stage) : -1.f;
    out[25] = recorder && recorder->active_stage >= 0 && recorder->active_stage < 8
        ? float(recorder->playback[recorder->active_stage].frame) : -1.f;
    out[26] = hud::controller && hud::controller->collecting ? 1.f : 0.f;
    out[27] = float(gameplay::replay_selection);
    const auto& shared = input::shared_state().slots[0];
    out[28] = float(shared.retained_298[1]);
    out[29] = float(shared.retained_298[4]);
    out[30] = float(shared.retained_298[5]);
    out[31] = out[32] = out[33] = -1.f;
    if (recorder && recorder->mode == 1 && recorder->active_stage >= 0 && recorder->active_stage < 8) {
        const auto& cursor = recorder->playback[recorder->active_stage];
        if (cursor.input_cursor && cursor.inputs && cursor.input_cursor > cursor.inputs) {
            const auto& expected = cursor.input_cursor[-1];
            out[31] = float(expected.current);
            out[32] = float(expected.pressed);
            out[33] = float(expected.released);
        }
    }
    out[34] = out[35] = out[36] = -1.f;
    if (gameplay::controller) {
        if (auto* p = static_cast<player_entity::Player*>(game_session::context(0).objects_04[0])) {
            out[34] = p->position_614.x;
            out[35] = p->position_614.y;
            out[36] = float(p->state);
        }
    }
    out[37] = float(state::random_streams[0].last);
    input::confirm_pulses = input::escape_pulses = 0;
    return out;
}
}
