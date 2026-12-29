// The application owns loading, the ending, results, and saving. Only the
// initial score and the two scene boundaries are supplied by this scenario.
#include "sdl/BrowserRuntime.cpp"

namespace th15::sdl {
namespace {
FrameCallback ending_callback;
unsigned clear_frame;
unsigned ending_ticks;
bool reached_title;

i32 advance_ending(void*) {
    if (app->frames == clear_frame && app->scene()) {
        app->progress.stage = 6;
        app->scene()->battle.score.score = 7654321;
        app->pending_destination = 15;
        app->records.name.fill(' ');
        app->records.name[8] = 0;
        if (network.Setup().local_player == 1) {
            auto& character = app->records.characters[app->progress.character];
            for (auto& row : character.modes[1].scores[app->progress.difficulty])
                row.score = 999999999;
        }
    }
    if (app->ending && ++ending_ticks == 300) app->ending->script.finished = true;
    if (app->title) reached_title = true;
    return i32(FrameAction::Continue);
}
}
}

extern "C" {
EMSCRIPTEN_KEEPALIVE int th15_check_clear_at(unsigned frame) {
    using namespace th15::sdl;
    if (!app || !app->scene() || app->frames >= frame) return 0;
    clear_frame = frame;
    ending_ticks = 0;
    reached_title = false;
    ending_callback.enabled = true;
    ending_callback.run = advance_ending;
    return app->scheduler.add(ending_callback,th15::FramePass::Update,-1) >= 0;
}
EMSCRIPTEN_KEEPALIVE const int* th15_check_clear_state() {
    using namespace th15::sdl;
    static std::array<int,8> state{};
    state = {
        app && app->ending ? int(app->ending->script.run.first_seen_flags) : -1,
        int(ending_ticks), reached_title, app ? app->selection_score.score : 0,
        app && app->completed_recording, mp_saved_name != "PLAYER",
        app && app->title ? int(app->title->state.screen) : -1,
        app && app->title ? app->title->state.substate : -1,
    };
    return state.data();
}
}
