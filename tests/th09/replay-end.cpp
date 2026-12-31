// Exercise desktop/main.cpp with a stream of match events and no game assets.
#include "Host.hpp"
#include "web/cpp/match-scene-fixture.hpp"
#include <cstdlib>
#include <optional>
#include <string>

namespace th09::sdl {
int run_desktop(bool, const std::optional<std::string>&) { std::abort(); }
}

namespace th09::desktop {
namespace {
match_scene_test::Fixture match;
ReplayState state;
std::vector<std::uint8_t> events;
unsigned steps;
const char* failure = "";
}

bool open_replay(const std::vector<std::uint8_t>& bytes) {
    match.rules.mode = GameMode::versus;
    match.wins_required = 2;
    events = bytes;
    state.frames = static_cast<unsigned>(bytes.size());
    state.active = true;
    return true;
}

bool step_replay() {
    if (steps >= events.size()) std::abort();
    const char action = events[steps++];
    if (action != 's') ++state.cursor;
    if (action == 'w' || action == 's' || action == 'e') match.scene.end_round(1);
    if (action == 'e') failure = "failed presentation";
    state.finished = action == 'f';
    state.active = !state.finished;
    state.match_decided = match.scene.decided_winner() >= 0;
    return true;
}

ReplayState replay_state() { return state; }
const char* error() { return failure; }
void shutdown() {}
}
