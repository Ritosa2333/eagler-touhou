// Use the production host and its checkpoint slots. Only the inner runner
// that normally loads the retail scene is replaced by a seeded empty battle.
#include "../../ports/th03/src/Classic.hpp"
#include <th03/core/game.hpp>
#include <th03/eagler_visual.hpp>
#include <emscripten/emscripten.h>
#include <array>
#include <optional>
#include <utility>

namespace {
std::optional<th03::Game> game;
std::array<th03::RollbackSimulationSnapshot, 16> slots;
th03::RollbackSimulationSnapshot saved;
}

extern "C" {
extern int th03_assist_charge;

EMSCRIPTEN_KEEPALIVE int boot() {
    th03::GameInit init{};
    init.random_seed = 34;
    init.game_mode = th03::game_mode::vs_1p_2p;
    init.rank = 2;
    init.paletted_character = {1, 18};
    auto result = th03::Game::create(init);
    if (!result) return 0;
    game.emplace(std::move(*result));
    return 1;
}
EMSCRIPTEN_KEEPALIVE unsigned previous_buttons(unsigned seat) {
    return th03::host::Match().pause.previous.at(seat);
}
EMSCRIPTEN_KEEPALIVE int step_match(std::uint16_t first, std::uint16_t second,
                                    std::uint16_t system, std::uint8_t charge) {
    th03_assist_charge = charge;
    const auto outcome = game->step({first, second, system, charge});
    return outcome.status == th03::StepStatus::running ? 0 : -1;
}
int __wrap_th03_semantic_capture(int slot) {
    const auto snapshot = game->capture_rollback_simulation();
    if (!snapshot || slot < 0 || static_cast<unsigned>(slot) >= slots.size()) return 0;
    slots[slot] = *snapshot;
    return 1;
}
int __wrap_th03_semantic_restore(int slot, const th03::eagler_visual::Checkpoint*) {
    return slot >= 0 && static_cast<unsigned>(slot) < slots.size()
        && game->restore_rollback_simulation(slots[slot]).has_value();
}
EMSCRIPTEN_KEEPALIVE const std::byte* saved_bytes() {
    const auto snapshot = game->capture_rollback_simulation();
    if (!snapshot) return nullptr;
    saved = *snapshot;
    return saved.bytes.data();
}
EMSCRIPTEN_KEEPALIVE unsigned saved_size() { return saved.used_size; }
}
